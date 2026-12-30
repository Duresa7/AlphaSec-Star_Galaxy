import { MapConflictError, UnreadableListError } from '@/data/mapConflict';
import { isNoSession } from '@/lib/membersOnly';
import { create } from 'zustand';
import type {
  GalaxyDataStore,
  MapConflict,
  PendingChange,
  Planet,
  PlanetStatsUpdate,
  StarSystem,
  Fleet,
  Spot,
} from '@/types';
import { starSystems, fleets } from '@/data/galaxyData';
import {
  loadCustomSystems as loadFromSupabase,
  loadCustomFleets as loadFleetsFromSupabase,
  loadMapRow,
  insertCustomSystem,
  saveSystem,
  deleteCustomSystem as deleteSystemFromSupabase,
  insertCustomFleet,
  saveFleet,
  deleteCustomFleet as deleteFleetFromSupabase,
  logAction,
  loadSetting,
  updateSetting,
  mayEditMap,
  getAuthenticatedUserId,
} from '@/data/supabaseStorage';
import { TOPDOWN_MARKER_MAX_SIZE, TOPDOWN_MARKER_MIN_SIZE } from '@/config/topDownMarkerConfig';
import {
  MapHistory,
  matches,
  summarize,
  type Target,
  type Value,
  type Draft,
  type Operation,
} from './mapHistory';
import { mergeWork, planetIsGone, withPlanets } from './mapMerge';
import { equalJSON } from '@/utils/equalJSON';
import { shareOut } from '@/utils/factionControl';
import { fitting, recognizeShips, shipTotal, shipTotalAfter } from '@/utils/fleetComposition';
import { clamp } from '@/utils/math';
import { getSolePlanet } from '@/utils/places';
import { logger } from '@/utils/logger';
import { useGalaxySelectionStore } from './galaxySelectionStore';
import { useGalaxyUIStore } from './galaxyUIStore';
import { useFactionStore } from './factionStore';

const DEFAULT_TIMELINE_YEAR = 180;
const LOAD_ERROR = 'Could not load the shared map. Saving is paused.';
export const SESSION_ERROR = 'Your sign-in could not be renewed. Saving is paused.';

/** What to say when the shared map could not be read. */
export const loadProblem = (error: unknown) => (isNoSession(error) ? SESSION_ERROR : LOAD_ERROR);

const cloneSystem = (system: StarSystem): StarSystem => ({
  ...system,
  position: system.position.clone(),
  planets: system.planets.map((planet) => ({ ...planet, position: planet.position.clone() })),
});

const cloneFleet = (fleet: Fleet): Fleet => ({
  ...fleet,
  shipCount: shipTotal(fleet.composition, fleet.shipCount),
  position: fleet.position.clone(),
});

let _systemsSnapshot: StarSystem[] = starSystems;
let _fleetsSnapshot: Fleet[] = fleets;
let _yearSnapshot: number = DEFAULT_TIMELINE_YEAR;

const hasOwn = (obj: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(obj, key);

const clampMarkerSize = (value: number): number =>
  clamp(value, TOPDOWN_MARKER_MIN_SIZE, TOPDOWN_MARKER_MAX_SIZE);

const NULLABLE_PATCH_FIELDS = [
  'hyperlanes',
  'climate',
  'terrain',
  'notable',
  'nativeInhabitants',
  'factionControl',
  'customColor',
  'customType',
  'appearance',
] as const;

const applyPlanetStatsPatch = (planet: Planet, updates: PlanetStatsUpdate): Planet => {
  const next: Planet = { ...planet };

  for (const key of NULLABLE_PATCH_FIELDS) {
    if (hasOwn(updates, key)) {
      (next as unknown as Record<string, unknown>)[key] = updates[key] ?? undefined;
    }
  }
  if (hasOwn(updates, 'description')) next.description = updates.description ?? '';
  if (hasOwn(updates, 'faction') && updates.faction) next.faction = updates.faction;

  return next;
};

const withPlanet = (system: StarSystem, id: string, change: (planet: Planet) => Planet) =>
  withPlanets(
    system,
    system.planets,
    system.planets.map((planet) => (planet.id === id ? change(planet) : planet)),
  );

const auditLog = (
  action: import('@/types').AuditAction,
  entityType: 'system' | 'fleet' | 'user',
  entityId: string,
  entityName: string,
  details?: Record<string, unknown>,
) => {
  logAction(action, entityType, entityId, entityName, details).catch(() => {});
};

const mergeById = <T extends { id: string }>(current: T[], incoming: T[]): T[] => {
  if (incoming.length === 0) return current;

  const overrideMap = new Map(incoming.map((item) => [item.id, item]));
  const merged = current.map((item) => overrideMap.get(item.id) ?? item);
  const existingIds = new Set(current.map((item) => item.id));
  for (const item of incoming) {
    if (existingIds.has(item.id)) continue;
    merged.push(item);
    existingIds.add(item.id);
  }

  return merged;
};

// Each request owns its event buffer. Only the newest request may publish.
let loading: { systems: Set<string>; fleets: Set<string>; year: boolean } | undefined;

function withRealtime<T extends { id: string }>(loaded: T[], snapshot: T[], changed: Set<string>) {
  return mergeById(
    loaded.filter((item) => !changed.has(item.id)),
    snapshot.filter((item) => changed.has(item.id)),
  );
}

const _baseSystemsById = new Map(starSystems.map((s) => [s.id, s]));
const _baseFleetsById = new Map(fleets.map((f) => [f.id, f]));

// PostgREST and Realtime can spell UTC differently. Keep microsecond precision.
function sameVersion(a: Value, b: Value) {
  if (a === b) return true;
  if (typeof a === 'number' || typeof b === 'number') return false;
  if (version(a) || version(b)) return version(a) === version(b);
  return JSON.stringify(a) === JSON.stringify(b);
}

const comparable = (updatedAt: string | undefined) =>
  updatedAt
    ?.replace(/(Z|[+]00(:00)?)$/, '')
    .replace(/(\.\d*?)0+$/, '$1')
    .replace(/\.$/, '');

const version = (item: StarSystem | Fleet | undefined) => comparable(item?.stored?.updatedAt);

const isOlder = (next: string, last: string) => /^\d{4}-/.test(next) && next < last;

const timeline: Target = { kind: 'timeline', id: 'current_year' };
const history = new MapHistory();
const keyOf = ({ kind, id }: Target) => kind + ':' + id;
/** Saves that got no answer. They may have arrived all the same. */
const attempts = new Map<string, { draft: Draft; uid: string }>();
const deletedVersions = new Map<string, string>();
// A create may be echoed and then deleted before its response arrives.
// Absence before and after the request alone cannot distinguish that case.
/** The save under way. Another one, or none, means that this one is no longer wanted. */
let saving: object | null = null;
let writing: { target: Target; deleted: boolean } | undefined;

const changeOf = (draft: Draft) => summarize(draft, attempts.has(keyOf(draft)));
const draftOf = (target: Target) => history.drafts().find((d) => matches(d, target));

function shared({ kind, id }: Target): Value {
  if (kind === 'system') return _systemsSnapshot.find((item) => item.id === id);
  if (kind === 'fleet') return _fleetsSnapshot.find((item) => item.id === id);
  return _yearSnapshot;
}

function replace<T extends { id: string }>(items: T[], id: string, item: T | undefined) {
  return item ? mergeById(items, [item]) : items.filter((row) => row.id !== id);
}

function remember(target: Target, value: Value) {
  const { kind, id } = target;
  if (kind === 'timeline') {
    if (loading) loading.year = true;
    _yearSnapshot = value as number;
    return;
  }
  const previous = shared(target) as StarSystem | Fleet | undefined;
  const stamp = version(previous);
  if (!value && stamp) deletedVersions.set(keyOf(target), stamp);
  if (!value && writing && matches(writing.target, target)) writing.deleted = true;
  if (kind === 'system') {
    loading?.systems.add(id);
    _systemsSnapshot = replace(
      _systemsSnapshot,
      id,
      value ? cloneSystem(value as StarSystem) : _baseSystemsById.get(id),
    );
  } else {
    loading?.fleets.add(id);
    _fleetsSnapshot = replace(
      _fleetsSnapshot,
      id,
      value ? cloneFleet(value as Fleet) : _baseFleetsById.get(id),
    );
  }
}

function clearSelection({ kind, id }: Target) {
  const selection = useGalaxySelectionStore.getState();
  if (kind === 'system' && selection.selectedSystemId === id) selection.setSelectedSystem(null);
  if (kind === 'fleet' && selection.selectedFleetId === id) selection.setSelectedFleet(null);
}

function forget(target: Target) {
  history.forget(target);
  attempts.delete(keyOf(target));
}

function audit(draft: Draft, change: PendingChange) {
  const { kind, id, name, fields } = change;
  if (kind === 'timeline') {
    auditLog('timeline_changed', 'system', id, name, { year: draft.after });
  } else if (change.change === 'created') {
    auditLog(kind === 'system' ? 'system_created' : 'fleet_created', kind, id, name);
  } else if (change.change === 'deleted') {
    auditLog(kind === 'system' ? 'system_deleted' : 'fleet_deleted', kind, id, name);
  } else {
    if (fields.includes('position'))
      auditLog(kind === 'system' ? 'system_moved' : 'fleet_moved', kind, id, name);
    if (fields.includes('markerSize'))
      auditLog(kind === 'system' ? 'system_resized' : 'fleet_resized', kind, id, name);
    const stats = fields.filter((field) => field !== 'position' && field !== 'markerSize');
    if (!stats.length) return;
    if (kind === 'fleet') auditLog('fleet_updated', kind, id, name, { fields: stats });
    else {
      const system = draft.after as StarSystem;
      const planets = new Map<string, Set<string>>();
      for (const step of draft.steps) {
        if (!step.planetId && !step.fields.includes('name')) continue;
        const key = step.planetId ?? id;
        const keys = planets.get(key) ?? new Set<string>();
        step.fields.forEach((field) => keys.add(field));
        planets.set(key, keys);
      }
      for (const [key, keys] of planets) {
        const planet = system.planets.find((p) => p.id === key);
        auditLog('planet_stats_updated', 'system', key, planet?.name ?? name, {
          fields: [...keys],
        });
      }
    }
  }
}

function acknowledge(draft: Draft, value: Value) {
  history.settle(draft);
  attempts.delete(keyOf(draft));
  history.rebase(draft, value);
  audit(draft, summarize(draft)!);
}

// A failed request may have committed. Only a row with exactly the submitted content may be
// acknowledged without an HTTP receipt, because then nobody's work is lost whoever wrote it. One
// that was new must also have been created by this user, as others may have picked the same ID.
function recover(target: Target) {
  const attempt = attempts.get(keyOf(target));
  const remote = shared(target);
  if (!attempt || remote === undefined) return false;
  const { before, after } = attempt.draft;
  if (typeof remote === 'number' || typeof after === 'number') {
    if (remote !== after) return false;
  } else if (
    !after ||
    (!before && remote.stored?.createdBy !== attempt.uid) ||
    !sameContent(after, remote)
  )
    return false;
  acknowledge(attempt.draft, remote);
  return true;
}

function sameContent(sent: StarSystem | Fleet, row: StarSystem | Fleet) {
  if (
    sent.id !== row.id ||
    sent.name !== row.name ||
    !sent.position.equals(row.position) ||
    sent.markerSize !== row.markerSize
  )
    return false;
  if ('planets' in sent && 'planets' in row) {
    return (
      (sent.customColor ?? '#FFFFFF') === (row.customColor ?? '#FFFFFF') &&
      equalJSON(
        sent.planets.map((planet) => ({
          ...planet,
          hyperlanes: planet.hyperlanes?.length ? planet.hyperlanes : undefined,
        })),
        row.planets,
      )
    );
  }
  return (
    'shipCount' in sent &&
    'shipCount' in row &&
    sent.faction === row.faction &&
    sent.modelType === row.modelType &&
    sent.shipCount === row.shipCount &&
    (sent.commander?.trim() || undefined) === row.commander &&
    equalJSON(fitting(sent.composition), fitting(row.composition))
  );
}

/** What stands between unsaved work and the shared version, as both are at this moment. */
function trouble({ before, after, ...target }: Draft): Pick<MapConflict, 'deleted' | 'clashes'> {
  const remote = shared(target);
  const gone =
    remote === undefined ||
    (typeof remote === 'object' &&
      !remote.stored &&
      typeof before === 'object' &&
      Boolean(before.stored));
  return {
    deleted: gone || planetIsGone(before, after, remote),
    clashes: mergeWork(before, after, remote).clashes,
  };
}

function reconcile(draft: Draft, conflicts: MapConflict[]) {
  const { kind, id } = draft;
  const rest = conflicts.filter((c) => !matches(c, draft));
  const remote = shared(draft);
  if (recover(draft)) return rest;
  const change = changeOf(draft);
  if (!change) {
    // Created and removed here, or put back as it was. A save under way still has to be answered.
    if (!(writing && matches(writing.target, draft))) forget(draft);
    return rest;
  }
  if (change.change === 'deleted' && !remote) {
    forget(draft);
    return rest;
  }
  return [
    ...rest,
    {
      kind,
      id,
      name: change.name,
      ...trouble(draft),
      collision: change.change === 'created' && !!remote,
    },
  ];
}

const NOT_SIGNED_IN =
  'Could not confirm that you are signed in. Your changes are still here. Try again in a minute.';
const NO_RIGHTS = 'You can no longer change the map. Your changes are still here, unsaved.';

function issue(change: PendingChange, error: unknown) {
  if (error instanceof UnreadableListError) return error.message;
  if (error instanceof MapConflictError)
    return change.name + ' was not saved, because the shared map had changed. Try again.';
  if (isNoSession(error)) return NOT_SIGNED_IN;
  const message =
    error && typeof error === 'object' && 'message' in error ? String(error.message) : '';
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  if (/faction no longer exists/i.test(message))
    return change.name + ' references a missing faction. Choose another faction and save again.';
  // The database learns about new ships in its own update, which can come after the site's.
  if (/custom_fleets_model_type_check/.test(message))
    return (
      change.name +
      ' has a new lead ship that cannot be saved yet: the shared map is still being updated. Your change stays here, unsaved. To save now, choose another lead ship.'
    );
  if (code)
    return (
      change.name + ' was rejected by the database (' + code + '). Check its details and try again.'
    );
  return 'Could not save ' + change.name + '. Check your connection and try again.';
}

function validateFaction(item: StarSystem | Fleet) {
  const ids =
    'planets' in item
      ? item.planets.flatMap((p) => [p.faction, ...Object.keys(p.factionControl ?? {})])
      : [item.faction];
  if (ids.some((id) => !useFactionStore.getState().getFactionById(id)))
    throw new Error('Faction no longer exists');
}

async function loadYear() {
  const year = await loadSetting('current_year');
  return typeof year === 'number' ? year : null;
}

async function write(draft: Draft, uid: string, previous: Value): Promise<Value> {
  const { id, kind, after, before } = draft;
  if (kind === 'timeline') {
    await updateSetting(id, after as number, previous as number, uid);
    return after;
  }
  if (!after) {
    const updatedAt = (previous as StarSystem | Fleet | undefined)?.stored?.updatedAt;
    if (kind === 'system') await deleteSystemFromSupabase(id, updatedAt);
    else await deleteFleetFromSupabase(id, updatedAt);
    return;
  }
  if (!before) {
    validateFaction(after as StarSystem | Fleet);
    return kind === 'system'
      ? insertCustomSystem(after as StarSystem, uid)
      : insertCustomFleet(after as Fleet, uid);
  }
  return kind === 'system'
    ? saveSystem(after as StarSystem, uid, previous as StarSystem | undefined)
    : saveFleet(after as Fleet, uid, previous as Fleet | undefined);
}

/** Whether the map shows unsaved work, which it does only to someone who can save it. */
let showsUnsaved = true;

export const useGalaxyDataStore = create<GalaxyDataStore>((set, get) => {
  // Project the same journal into the visible map, pending list and legacy
  // dirty flags in one notification. Keep selector references on unrelated events.
  function publish(changed?: Target | Target[], extra: Partial<GalaxyDataStore> = {}) {
    const state = get();
    const asked = extra.conflicts ?? state.conflicts;
    for (const draft of history.drafts()) {
      // Work that came to nothing would go on showing what the shared map was when it began.
      const busy = writing && matches(writing.target, draft);
      if (!busy && !changeOf(draft) && asked.some((c) => matches(c, draft))) forget(draft);
    }
    const drafts = history.drafts();
    for (const key of attempts.keys()) {
      if (!drafts.some((draft) => keyOf(draft) === key)) attempts.delete(key);
    }
    const changes = drafts.map(changeOf).filter((c): c is PendingChange => !!c);
    const pendingChanges =
      JSON.stringify(changes) === JSON.stringify(state.pendingChanges)
        ? state.pendingChanges
        : changes;
    const conflicts = asked.flatMap((c): MapConflict[] => {
      if (c.savedCopy) return [c];
      if (!changes.some((d) => matches(c, d))) return [];
      if (c.unsure) return [c];
      // Work goes on while the choice is open, and that can change what there is to choose.
      const next = { ...c, ...trouble(drafts.find((d) => matches(d, c))!) };
      return [equalJSON(c, next) ? c : next];
    });
    const dirtySystemIds = new Set(changes.filter((c) => c.kind === 'system').map((c) => c.id));
    const dirtyFleetIds = new Set(changes.filter((c) => c.kind === 'fleet').map((c) => c.id));
    const dirtyTimeline = changes.some((c) => c.kind === 'timeline');
    let systems = changed ? state.systems : _systemsSnapshot.map(cloneSystem);
    let fleets = changed ? state.fleets : _fleetsSnapshot.map(cloneFleet);
    let currentYear = changed ? state.currentYear : _yearSnapshot;
    const mine = showsUnsaved ? drafts : [];
    for (const item of changed ? [changed].flat() : mine) {
      const draft = mine.find((d) => matches(d, item));
      const value = draft ? draft.after : shared(item);
      if (item.kind === 'system')
        systems = replace(systems, item.id, value as StarSystem | undefined);
      if (item.kind === 'fleet') fleets = replace(fleets, item.id, value as Fleet | undefined);
      if (item.kind === 'timeline') currentYear = value as number;
      if (!value && item.kind !== 'timeline') clearSelection(item);
    }
    if (!changed) {
      for (const s of state.systems)
        if (!systems.some((item) => item.id === s.id)) clearSelection({ kind: 'system', id: s.id });
      for (const f of state.fleets)
        if (!fleets.some((item) => item.id === f.id)) clearSelection({ kind: 'fleet', id: f.id });
    }
    set({
      ...extra,
      writeError: changes.length
        ? 'writeError' in extra
          ? extra.writeError
          : state.writeError
        : null,
      systems,
      fleets,
      currentYear,
      dirtySystemIds,
      dirtyFleetIds,
      dirtyTimeline,
      conflicts,
      pendingChanges,
      canUndo: history.canUndo,
      hasPendingChanges: changes.length > 0,
    });
  }

  /**
   * `told` means that a live message said so. Those come in order, so whatever they say about the
   * same item next is newer, and nothing older has to be kept from coming back.
   */
  function remoteDelete(target: Target, told: boolean) {
    remote(target, undefined);
    if (told) deletedVersions.delete(keyOf(target));
  }

  /** What others changed and is still to be shown, while several changes are being applied. */
  let together: { targets: Target[]; conflicts: MapConflict[] } | undefined;

  function applyTogether(apply: () => void) {
    if (together) return apply();
    const batch = (together = { targets: [], conflicts: get().conflicts });
    try {
      apply();
    } finally {
      together = undefined;
      if (batch.targets.length) publish(batch.targets, { conflicts: batch.conflicts });
    }
  }

  function remote(target: Target, value: Value) {
    const previous = shared(target);
    if (value && typeof value !== 'number') {
      const next = version(value);
      const last =
        version(previous as StarSystem | Fleet | undefined) ?? deletedVersions.get(keyOf(target));
      if (next && last && ((next === last && !previous) || isOlder(next, last))) return;
    }
    remember(target, value);
    const draft = draftOf(target);
    const missedInsert =
      value === undefined &&
      (attempts.has(keyOf(target)) || (writing && matches(writing.target, target)));
    applyTogether(() => {
      if (!together) return;
      together.targets.push(target);
      if (draft && (missedInsert || !sameVersion(previous, shared(target)))) {
        together.conflicts = reconcile(draft, together.conflicts);
      }
    });
  }

  // What an item is without the drag previews, which exist only in the rendered arrays.
  function settled(target: Target): Value {
    const draft = draftOf(target);
    return draft ? draft.after : shared(target);
  }

  /**
   * `seen` is what this work was begun on, if someone else changed that since. Then it is recorded
   * as if it had been done before they did, and both versions meet as they always do.
   */
  function record(
    target: Target,
    current: Value,
    { apply, ...operation }: Operation,
    contested = false,
    seen?: Value,
  ) {
    const own = draftOf(target);
    const now = settled(target) ?? current;
    const before = own ? now : (seen ?? now);
    const onTop = (value: Value) =>
      own && seen ? mergeWork(seen, apply(seen), value).value : apply(value);
    if (!history.record(target, before, { ...operation, apply: onTop })) {
      // A marker let go right where it was still has to leave its last preview.
      publish(target);
      return;
    }
    const { conflicts } = get();
    const draft = draftOf(target);
    const pending = draft && changeOf(draft);
    if (
      !(contested || seen) ||
      !pending ||
      pending.change === 'created' ||
      conflicts.some((c) => matches(c, target))
    ) {
      publish(target);
      return;
    }
    const { kind, id, name } = pending;
    publish(target, { conflicts: [...conflicts, { kind, id, name, deleted: false }] });
  }

  function moved(target: Target, from: Spot | undefined) {
    const item = settled(target);
    if (!from || !item || typeof item === 'number') return false;
    return item.position.x !== from.x || item.position.z !== from.z;
  }

  function takenBack(step: Target | undefined) {
    if (!step) return;
    const remaining = draftOf(step);
    if (remaining?.before !== undefined && get().conflicts.some((c) => matches(c, step))) {
      const { deleted, clashes } = trouble(remaining);
      if (!deleted && !clashes?.length) history.rebase(step, shared(step));
    }
    publish(step, { writeError: null });
  }

  function editSystem(
    id: string,
    fields: string[],
    apply: (s: StarSystem) => StarSystem,
    repeats?: string,
    planetId?: string,
    contested?: boolean,
    seen?: StarSystem,
  ) {
    const current = get().systems.find((s) => s.id === id);
    if (!current) return;
    record(
      { kind: 'system', id },
      current,
      { fields, repeats, planetId, apply: (value) => apply(value as StarSystem) },
      contested,
      seen,
    );
  }
  function editFleet(
    id: string,
    fields: string[],
    apply: (f: Fleet) => Fleet,
    repeats?: string,
    contested?: boolean,
    seen?: Fleet,
  ) {
    const current = get().fleets.find((f) => f.id === id);
    if (!current) return;
    record(
      { kind: 'fleet', id },
      current,
      { fields, repeats, apply: (value) => apply(value as Fleet) },
      contested,
      seen,
    );
  }
  function add(kind: 'system' | 'fleet', item: StarSystem | Fleet) {
    const target = { kind, id: item.id };
    const items = kind === 'system' ? get().systems : get().fleets;
    if (
      shared(target) ||
      items.some((s) => s.id === item.id) ||
      history.drafts().some((d) => matches(d, target))
    ) {
      set({ writeError: 'That ID is already in use. Place the item again.' });
      return;
    }
    record(target, undefined, { fields: [], apply: () => item });
  }
  function remove(kind: 'system' | 'fleet', id: string, seen?: StarSystem | Fleet) {
    const target = { kind, id };
    const current = (kind === 'system' ? get().systems : get().fleets).find((s) => s.id === id);
    if (!current?.isCustom || (kind === 'system' ? _baseSystemsById : _baseFleetsById).has(id))
      return;
    const conflict = get().conflicts.find((c) => matches(c, target));
    // During a save, something new clashes with its own echo until the answer comes. The deletion
    // then waits like any other change made meanwhile.
    if (!get().isWriting && (conflict?.deleted || conflict?.collision || conflict?.unsure)) {
      get().revertChange(kind, id);
      return;
    }
    const contested = seen !== undefined && !sameContent(seen, current);
    record(target, current, { fields: [], apply: () => undefined }, contested);
  }

  return {
    systems: [...starSystems],
    fleets: [...fleets],
    isLoading: true,
    loadError: null,
    outOfDate: false,
    isWriting: false,
    writeError: null,
    dismissWriteError: () => set({ writeError: null }),
    dirtySystemIds: new Set(),
    dirtyFleetIds: new Set(),
    dirtyTimeline: false,
    pendingChanges: [],
    hasPendingChanges: false,
    canUndo: false,
    conflicts: [],
    currentYear: DEFAULT_TIMELINE_YEAR,
    setCurrentYear: (year, contested) =>
      record(
        timeline,
        get().currentYear,
        { fields: ['currentYear'], repeats: 'currentYear', apply: () => year },
        contested,
      ),

    getFilteredSystems: () => {
      const state = get();
      const { searchQuery, factionFilters } = useGalaxyUIStore.getState();
      const query = searchQuery.toLowerCase().trim();

      return state.systems.filter((system) => {
        if (factionFilters[system.faction] === false) {
          return false;
        }

        if (query) {
          const matchesName = system.name.toLowerCase().includes(query);
          const matchesRegion = system.region.replace('_', ' ').toLowerCase().includes(query);
          const matchesPlanets = system.planets.some((p) => p.name.toLowerCase().includes(query));
          return matchesName || matchesRegion || matchesPlanets;
        }

        return true;
      });
    },
    getFactionStats: () => {
      const state = get();
      const factionIds = useFactionStore.getState().getFactionIds();
      const stats: Record<string, { planets: number; fleets: number; shipUnits: number }> = {};
      for (const id of factionIds) {
        stats[id] = { planets: 0, fleets: 0, shipUnits: 0 };
      }
      for (const system of state.systems) {
        for (const planet of system.planets) {
          if (!stats[planet.faction])
            stats[planet.faction] = { planets: 0, fleets: 0, shipUnits: 0 };
          stats[planet.faction].planets++;
        }
      }
      for (const fleet of state.fleets) {
        if (!Number.isFinite(fleet.shipCount)) continue;
        if (!stats[fleet.faction]) stats[fleet.faction] = { planets: 0, fleets: 0, shipUnits: 0 };
        stats[fleet.faction].fleets++;
        stats[fleet.faction].shipUnits += fleet.shipCount;
      }
      return stats;
    },

    initializeData: async () => {
      const request = { systems: new Set<string>(), fleets: new Set<string>(), year: false };
      loading = request;
      set({ isLoading: true, loadError: null });
      try {
        const [systems, loadedFleets, year] = await Promise.all([
          loadFromSupabase(),
          loadFleetsFromSupabase(),
          loadSetting('current_year'),
          // Shares and markers mean little without them, so the map loads and fails with them.
          useFactionStore.getState().initializeFactions(),
        ]);
        if (loading !== request) return;
        loading = undefined;
        const drafts = history.drafts().map((draft) => ({ draft, previous: shared(draft) }));
        _systemsSnapshot = withRealtime(
          mergeById(starSystems, systems),
          _systemsSnapshot,
          request.systems,
        );
        _fleetsSnapshot = withRealtime(
          mergeById(fleets, loadedFleets.map(cloneFleet)),
          _fleetsSnapshot,
          request.fleets,
        );
        if (!request.year) _yearSnapshot = typeof year === 'number' ? year : DEFAULT_TIMELINE_YEAR;
        let conflicts = get().conflicts;
        for (const { draft, previous } of drafts) {
          if (!sameVersion(previous, shared(draft))) conflicts = reconcile(draft, conflicts);
        }
        publish(undefined, { isLoading: false, conflicts });
      } catch (error) {
        if (loading !== request) return;
        loading = undefined;
        logger.error('Failed to initialize custom data from Supabase:', error);
        set({ isLoading: false, loadError: loadProblem(error) });
      }
    },

    applyTogether,
    applyRemoteSystemUpsert: (system) => remote({ kind: 'system', id: system.id }, system),
    applyRemoteSystemDelete: (id, told = false) => remoteDelete({ kind: 'system', id }, told),
    applyRemoteFleetUpsert: (fleet) => remote({ kind: 'fleet', id: fleet.id }, fleet),
    applyRemoteFleetDelete: (id, told = false) => remoteDelete({ kind: 'fleet', id }, told),
    applyRemoteYear: (year) => remote(timeline, year),
    versions: (kind) => {
      const items: Array<StarSystem | Fleet> =
        kind === 'system' ? _systemsSnapshot : _fleetsSnapshot;
      return new Map(items.flatMap((item) => (item.stored ? [[item.id, version(item)]] : [])));
    },
    holdsVersion: (kind, id, updatedAt) => {
      const target = { kind, id };
      const next = comparable(updatedAt);
      const last =
        version(shared(target) as StarSystem | Fleet | undefined) ??
        deletedVersions.get(keyOf(target));
      return Boolean(next && last && (next === last || isOlder(next, last)));
    },

    addCustomSystem: async (system) =>
      add('system', cloneSystem({ ...system, isCustom: true, stored: undefined })),
    addCustomFleet: async (fleet) =>
      add('fleet', cloneFleet({ ...fleet, isCustom: true, stored: undefined })),
    removeCustomSystem: async (id, seen) => remove('system', id, seen),
    removeCustomFleet: async (id, seen) => remove('fleet', id, seen),

    updatePlanetStats: (id, planetId, updates, contested, seen) => {
      const system = get().systems.find((s) => s.id === id);
      const planet = system?.planets.find((p) => p.id === planetId);
      if (!system || !planet) return;
      const { name: raw, ...stats } = updates;
      const name = system.isCustom && !_baseSystemsById.has(id) ? raw?.trim() : undefined;
      const linked = getSolePlanet(system) !== null;
      const fields = Object.keys(stats);
      if (name) fields.push('name');
      if (!fields.length) return;
      // A choice, or a tag put in or taken out, is a step of its own.
      const single = ['faction', 'hyperlanes', 'notable'];
      editSystem(
        id,
        fields,
        (s) =>
          withPlanet({ ...s, name: name && linked ? name : s.name }, planetId, (p) => ({
            ...applyPlanetStatsPatch(p, stats),
            name: name || p.name,
          })),
        fields.every((field) => single.includes(field)) ? undefined : fields.join(),
        planetId,
        contested,
        seen,
      );
    },
    updatePlanetShare: (id, planetId, faction, share) => {
      const order = useFactionStore.getState().getFactionIds();
      editSystem(
        id,
        ['factionControl', 'faction'],
        (s) => withPlanet(s, planetId, (p) => shareOut(p, faction, share, order)),
        `share ${faction}`,
        planetId,
      );
    },
    renameCustomSystem: (id, raw) => {
      const name = raw.trim();
      const system = get().systems.find((s) => s.id === id);
      if (!name || !system?.isCustom || _baseSystemsById.has(id)) return;
      const sole = getSolePlanet(system);
      if (sole) {
        get().updatePlanetStats(id, sole.id, { name });
      } else editSystem(id, ['name'], (s) => ({ ...s, name }), 'name');
    },
    previewCustomSystemPosition: (id, position) =>
      set((state) => ({
        systems: state.systems.map((s) => (s.id === id ? { ...s, position: position.clone() } : s)),
      })),
    previewCustomFleetPosition: (id, position) =>
      set((state) => ({
        fleets: state.fleets.map((f) => (f.id === id ? { ...f, position: position.clone() } : f)),
      })),
    cancelPositionPreview: (kind, id) => publish({ kind, id }),
    updateCustomSystemPosition: (id, position, from) => {
      const next = position.clone();
      const contested = moved({ kind: 'system', id }, from);
      const apply = (s: StarSystem) => ({ ...s, position: next });
      editSystem(id, ['position'], apply, undefined, undefined, contested);
    },
    updateCustomFleetPosition: (id, position, from) => {
      const next = position.clone();
      const contested = moved({ kind: 'fleet', id }, from);
      editFleet(id, ['position'], (f) => ({ ...f, position: next }), undefined, contested);
    },
    updateCustomSystemMarkerSize: (id, value) =>
      editSystem(
        id,
        ['markerSize'],
        (s) => ({ ...s, markerSize: clampMarkerSize(value) }),
        'markerSize',
      ),
    updateFleetMarkerSize: (id, value) =>
      editFleet(
        id,
        ['markerSize'],
        (f) => ({ ...f, markerSize: clampMarkerSize(value) }),
        'markerSize',
      ),
    updateFleetStats: (id, updates, contested, seen) => {
      const allowed = ['name', 'commander', 'faction', 'modelType', 'composition', 'shipCount'];
      const patch = Object.fromEntries(
        Object.entries(updates).filter(([field]) => allowed.includes(field)),
      );
      const target: Target = { kind: 'fleet', id };
      const began = draftOf(target)?.before ?? shared(target);
      if (updates.composition && typeof began === 'object' && 'shipCount' in began) {
        const ships = recognizeShips(updates.composition, began.composition);
        patch.composition = ships.length ? ships : undefined;
      }
      const fields = Object.keys(patch);
      const typed = fields.length === 1 && ['name', 'commander', 'shipCount'].includes(fields[0]);
      editFleet(
        id,
        fields,
        (fleet) => {
          const next = { ...fleet, ...patch };
          next.shipCount =
            'composition' in patch
              ? shipTotalAfter(fleet.shipCount, fleet.composition, next.composition)
              : shipTotal(next.composition, next.shipCount);
          return next;
        },
        typed ? fields[0] : undefined,
        contested,
        seen,
      );
    },

    undo: () => {
      if (!get().isWriting) takenBack(history.undo());
    },
    canUndoDeletion: (deletion) => !get().isWriting && history.deleted(deletion),
    undoDeletion: (deletion) => {
      if (!get().isWriting) takenBack(history.undoDeletion(deletion));
    },
    revertChange: (kind, id) => {
      if (get().isWriting) return;
      const target = { kind, id };
      forget(target);
      publish(target, {
        writeError: null,
        conflicts: get().conflicts.filter((c) => !matches(c, target)),
      });
    },
    resolveConflict: (conflict, choice) => {
      const state = get();
      if (state.isWriting || !state.conflicts.includes(conflict)) return;
      const { kind, id } = conflict;
      if (choice === 'remote') {
        state.revertChange(kind, id);
        return;
      }
      if (conflict.deleted || conflict.collision) return;
      // A save without an answer was for an older version, so it can no longer arrive. And whoever
      // wants something placed again has been told what that can mean.
      attempts.delete(keyOf(conflict));
      if (!conflict.unsure) history.rebase(conflict, shared(conflict));
      publish(conflict, {
        writeError: null,
        conflicts: state.conflicts.filter((c) => c !== conflict),
      });
    },

    saveAllChanges: async () => {
      const state = get();
      if (state.isWriting || state.isLoading || state.loadError || state.conflicts.length) return;
      const batch = history.checkpoint();
      const run = (saving = {});
      const forgotten = () => saving !== run;
      set({ isWriting: true, writeError: null });
      try {
        const uid = await getAuthenticatedUserId();
        if (!uid) {
          set({ writeError: NOT_SIGNED_IN });
          return;
        }
        const failures = new Map<string, string>();
        let refresh = false;
        for (const submitted of batch) {
          if (forgotten()) return;
          const key = keyOf(submitted);
          const blocked = () =>
            get().loadError || get().conflicts.some((c) => matches(c, submitted));
          if (blocked()) continue;
          const nothing = () => {
            history.forget(submitted, submitted.sequence);
            publish(submitted);
          };
          let change = changeOf(submitted);
          if (!change) {
            nothing();
            continue;
          }
          let inserting = false;
          let sent = submitted;
          try {
            if (attempts.has(key)) {
              const { kind, id } = submitted;
              const now = await (kind === 'timeline' ? loadYear() : loadMapRow(kind, id));
              // A live message can have settled it during this question.
              if (blocked()) continue;
              if (!now && change.change === 'created' && attempts.has(key)) {
                // It never arrived, or it did and someone deleted it since. Only the person can
                // decide to place it again, because that would undo the deletion.
                const { name } = change;
                const conflict = { kind, id, name, deleted: false, unsure: true };
                publish(submitted, { conflicts: [...get().conflicts, conflict] });
                continue;
              }
              if (now && attempts.has(key)) remote(submitted, now);
              if (blocked()) continue;
              attempts.delete(key);
            }
            // A queued delete can be settled remotely, or an earlier create
            // acknowledged while waiting for authentication or another row.
            const draft = history.drafts(submitted.sequence).find((d) => matches(d, submitted));
            if (!draft) continue;
            change = changeOf(draft);
            if (!change) {
              nothing();
              continue;
            }
            const previous = shared(draft);
            sent = draft;
            inserting = change.change === 'created';
            writing = { target: draft, deleted: false };
            const value = await write(draft, uid, previous);
            if (!history.drafts(draft.sequence).some((d) => matches(d, draft))) {
              // Realtime already settled this deletion. Any later actions
              // under the same ID belong to a separate replacement row.
              audit(draft, change);
              continue;
            }
            const latest = shared(draft);
            const superseded =
              (writing.deleted && value !== undefined) ||
              (!sameVersion(previous, latest) && !sameVersion(latest, value));
            let conflicts = get().conflicts.filter((c) => !matches(c, draft));
            if (!superseded) remember(draft, value);
            // A successful receipt always retires the submitted steps, even
            // if the shared map has since moved on. Keep just later work.
            acknowledge(draft, value);
            if (superseded) {
              const remaining = draftOf(draft);
              if (remaining) conflicts = reconcile(remaining, conflicts);
              else if (writing.deleted && value && typeof value === 'object' && !latest) {
                conflicts.push({
                  kind: draft.kind,
                  id: draft.id,
                  name: value.name,
                  deleted: true,
                  savedCopy: value,
                });
              }
            }
            publish(draft, { conflicts });
          } catch (error) {
            logger.error('Map write failed', error);
            if (forgotten()) return;
            const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
            if (error instanceof MapConflictError || code === '42501') {
              // Row security leaves out what may not be written, as if someone had changed it.
              const allowed = await mayEditMap().catch(() => true);
              if (forgotten()) return;
              if (!allowed) {
                set({ writeError: NO_RIGHTS });
                return;
              }
            }
            if (error instanceof MapConflictError) refresh = true;
            if (
              !code &&
              (inserting || !(error instanceof MapConflictError)) &&
              !(error instanceof UnreadableListError) &&
              !(error instanceof Error && /Faction no longer exists/.test(error.message))
            ) {
              attempts.set(key, { draft: sent, uid });
              if (recover(submitted)) {
                publish(submitted, {
                  conflicts: get().conflicts.filter((c) => !matches(c, submitted)),
                });
                continue;
              }
            }
            if (change) failures.set(key, issue(change, error));
          } finally {
            writing = undefined;
          }
        }
        if (forgotten()) return;
        if (refresh) await get().initializeData();
        const errors = get()
          .pendingChanges.map((c) => failures.get(keyOf(c)))
          .filter(Boolean);
        if (errors.length) set({ writeError: errors.join(' ') });
      } catch (error) {
        logger.error('Failed to save changes', error);
        if (forgotten()) return;
        set({ writeError: 'Could not save changes. Check your connection and try again.' });
      } finally {
        set({ isWriting: false });
      }
    },
    showUnsaved: (show) => {
      if (show === showsUnsaved) return;
      showsUnsaved = show;
      publish();
    },
    discardAllChanges: async () => {
      if (!get().isWriting) get().forgetChanges();
    },
    forgetChanges: () => {
      saving = null;
      attempts.clear();
      history.clear();
      publish(undefined, { writeError: null, conflicts: [] });
    },
  };
});

import { MapConflictError, UnreadableListError } from '@/data/mapConflict';
import { isNoSession } from '@/lib/membersOnly';
import { create } from 'zustand';
import type {
  GalaxyDataStore,
  MapConflict,
  PendingChange,
  Planet,
  PlanetStatsUpdate,
  Refused,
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
  type Draft,
  type Lock,
  type Operation,
  type Value,
} from './mapHistory';
import { forgetWaiting, handOver, keyOf, whyLocked, type Target } from './mapLocks';
import { changedParts, mergeWork, planetIsGone, sameWork, withPlanets } from './mapMerge';
import { asStored } from '@/utils/asStored';
import { equalJSON } from '@/utils/equalJSON';
import { shareOut } from '@/utils/factionControl';
import { fitting, recognizeShips, shipTotal, shipTotalAfter } from '@/utils/fleetComposition';
import { clamp } from '@/utils/math';
import { getSolePlanet } from '@/utils/places';
import { logger } from '@/utils/logger';
import { askWithin, withTimeout } from '@/utils/withTimeout';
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
  'major',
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
const deletedVersions = new Map<string, string>();

function holdsVersion(target: Target, current: string | undefined, updatedAt: string | undefined) {
  const next = comparable(updatedAt);
  const last = current ?? deletedVersions.get(keyOf(target));
  return Boolean(next && last && (next === last || isOlder(next, last)));
}

/** After this long without an answer, it is not known whether a save arrived. */
const SAVE_MS = 15_000;
/** One look at the shared map takes no longer, so that the next can begin. */
const CHECK_MS = 10_000;
/** The whole map has a few hundred kilobytes, which take their time on a slow connection. */
const LOAD_MS = 30_000;
/** So many items are sent side by side. One that gets no answer holds up none of the others. */
const LANES = 6;

const draftOf = (target: Target) => history.drafts().find((d) => matches(d, target));

function changeOf(draft: Draft) {
  const change = summarize(draft);
  const lock = history.lock(draft);
  return change && lock ? { ...change, lock: lock.state } : change;
}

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
  // Something new may be echoed and then deleted before the answer about it arrives. Whether it is
  // there before and after alone cannot tell that apart.
  const lock = history.lock(target);
  if (!value && lock) lock.deleted = true;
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

function audit(draft: Lock) {
  const change = summarize(draft);
  if (!change) return;
  // Not whoever saved last here: this one can have been sent by someone else.
  const auditLog = (
    action: import('@/types').AuditAction,
    entityType: 'system' | 'fleet' | 'user',
    entityId: string,
    entityName: string,
    details?: Record<string, unknown>,
  ) => {
    logAction(action, entityType, entityId, entityName, details, draft.author).catch(() => {});
  };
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
      const parts = changedParts(draft.before, system);
      const planets = parts.filter((part) => part.planetId !== undefined);
      // A system that is one planet has its name.
      const renamed = parts.some((part) => !part.planetId && part.fields.includes('name'));
      if (renamed && !planets.some((part) => part.fields.includes('name'))) {
        planets.push({ planetId: id, fields: ['name'] });
      }
      for (const part of planets) {
        const planet = system.planets.find((p) => p.id === part.planetId);
        auditLog('planet_stats_updated', 'system', part.planetId ?? id, planet?.name ?? name, {
          fields: part.fields,
        });
      }
    }
  }
}

/** Who saved last here. */
let author: string | undefined;

/**
 * Whether the shared map has exactly this by now, whoever did that. Then nobody's work is lost.
 * Something new must have been placed by this person, as others may have picked the same ID.
 */
function isShared(before: Value, value: Value, remote: Value) {
  if (typeof value !== 'object' || typeof remote !== 'object') return value === remote;
  if (before === undefined && !isPlacedHere(remote)) return false;
  return sameContent(value, remote);
}

/** Whether the shared version already has everything this work changes, whoever did it. */
const isContained = ({ before, after }: Draft, remote: Value) =>
  isShared(before, mergeWork(before, after, remote).value, remote) &&
  !planetIsGone(before, after, remote);

const isPlacedHere = (remote: Value) =>
  typeof remote === 'object' && author !== undefined && remote.stored?.createdBy === author;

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

/** There is another shared version than the one someone's work was done on. */
function reconcile(target: Target, conflicts: MapConflict[]) {
  const rest = conflicts.filter((c) => !matches(c, target));
  const remote = shared(target);
  const draft = draftOf(target);
  const change = draft && summarize(draft);
  // Created and removed here, put back as it was, or done by someone else as well.
  if (!change || isContained(draft, remote)) {
    history.forget(target);
    return rest;
  }
  const { kind, id, name } = change;
  const placed = change.change === 'created' && isPlacedHere(remote);
  // Placing it arrived after all, long after it was given up on. What is here now is newer.
  if (placed) history.rebase(target, remote);
  const collision = change.change === 'created' && !!remote && !placed;
  return [...rest, { kind, id, name, ...trouble(draftOf(target) ?? draft), collision }];
}

/** Why something is still unsaved after an attempt, by item. */
const failures = new Map<string, string>();

/** Items that can be changed again, before what waited for that has been handed over. */
let opened: Lock[] = [];

/**
 * The only way in which an item can be changed again, whatever ended its save. Others can have
 * changed it since it was sent, so what is still unsaved of it is always compared with that.
 */
function open(lock: Lock, conflicts: MapConflict[]) {
  history.open(lock);
  opened.push(lock);
  return hasMoved(lock) ? reconcile(lock, conflicts) : conflicts;
}

/** The shared version is no longer the one this was sent for, so it can no longer arrive either. */
const hasMoved = (lock: Lock) => lock.deleted || !sameVersion(lock.base, shared(lock));

/** Whether there is something else on the shared map by now than what was sent. */
const isOutrun = (lock: Lock) =>
  hasMoved(lock) &&
  !(lock.made !== undefined && sameVersion(lock.made, shared(lock))) &&
  !isShared(lock.before, lock.after, shared(lock));

/**
 * What became of a save that got no answer, once the shared version is known. Either it is there,
 * or the same work is open again as it was. If it still arrives after that, it does so like a
 * change by anyone else, because the server takes it only for the version it was sent for.
 */
function settle(lock: Lock, conflicts: MapConflict[]) {
  const { kind, id } = lock;
  const isNew = lock.before === undefined;
  if (hasMoved(lock)) {
    const arrived = isNew ? isPlacedHere(shared(lock)) : isContained(lock, shared(lock));
    if (arrived) history.forget(lock);
    // The server refused this one, so someone else did the same.
    if (arrived && !(lock.error instanceof MapConflictError)) audit(lock);
    return open(lock, conflicts);
  }
  failures.set(keyOf(lock), issue(lock, lock.error));
  const next = open(lock, conflicts);
  const change = summarize(lock);
  if (!isNew || !change) return next;
  // Or it did arrive, and someone deleted it since. Only the person can decide to place it again,
  // because that would undo the deletion.
  return [...next, { kind, id, name: change.name, deleted: false, unsure: true }];
}

const NOT_SIGNED_IN =
  'Could not confirm that you are signed in. Your changes are still here. Try again in a minute.';
const NO_RIGHTS = 'You can no longer change the map. Your changes are still here, unsaved.';

class MissingFactionError extends Error {}

const messageOf = (error: unknown) =>
  error && typeof error === 'object' && 'message' in error ? String(error.message) : '';

/** The database takes no changes from a page that was opened before an update. */
export const isOutdatedPage = (error: unknown) => /page is out of date/i.test(messageOf(error));
export const OUTDATED_PAGE =
  'This page is out of date. Reload it to change the map. That loses what is not saved, so note it down first.';

function issue({ before, after }: Draft, error: unknown) {
  const item = after ?? before;
  const name = typeof item === 'object' ? item.name : 'the year';
  if (error instanceof UnreadableListError) return error.message;
  if (error instanceof MapConflictError)
    return name + ' was not saved, because the shared map had changed. Try again.';
  if (isNoSession(error)) return NOT_SIGNED_IN;
  const message = messageOf(error);
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  if (/faction no longer exists/i.test(message))
    return name + ' references a missing faction. Choose another faction and save again.';
  // The database learns about new ships in its own update, which can come after the site's.
  if (/custom_fleets_model_type_check/.test(message))
    return (
      name +
      ' has a new lead ship that cannot be saved yet: the shared map is still being updated. Your change stays here, unsaved. To save now, choose another lead ship.'
    );
  if (isOutdatedPage(error)) return `${name} was not saved. ${OUTDATED_PAGE}`;
  if (code)
    return name + ' was rejected by the database (' + code + '). Check its details and try again.';
  return 'Could not save ' + name + '. Check your connection and try again.';
}

function validateFaction(item: StarSystem | Fleet) {
  const ids =
    'planets' in item
      ? item.planets.flatMap((p) => [p.faction, ...Object.keys(p.factionControl ?? {})])
      : [item.faction];
  if (ids.some((id) => !useFactionStore.getState().getFactionById(id)))
    throw new MissingFactionError('Faction no longer exists');
}

async function loadYear(signal: AbortSignal) {
  const year = await loadSetting('current_year', signal);
  return typeof year === 'number' ? year : null;
}

/** The server takes it only for the version it was sent for. */
async function write(
  { id, kind, after, before, base: previous }: Lock,
  uid: string,
): Promise<Value> {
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

/** One change to an item, as it is recorded. */
interface Work<T> extends Pick<Operation, 'repeats'> {
  apply: (current: T) => Value;
  /** Someone else changed the same thing meanwhile, so it is a question before it is saved. */
  contested?: boolean;
  seen?: T;
  /** It was typed, and its field keeps it for later if it is refused now. */
  typed?: boolean;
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
      if (!changeOf(draft) && asked.some((c) => matches(c, draft))) history.forget(draft);
    }
    const drafts = history.drafts();
    for (const key of failures.keys()) {
      if (!drafts.some((d) => keyOf(d) === key)) failures.delete(key);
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
      isWriting: changes.some((c) => c.lock === 'saving'),
    });
    const ready = opened;
    opened = [];
    ready.forEach((lock) => handOver(lock, isOutrun(lock)));
  }

  /** What went wrong with everything that is still unsaved. */
  function problems() {
    const left = history.drafts().filter((d) => !history.lock(d));
    return [...new Set(left.map((d) => failures.get(keyOf(d))))].filter(Boolean).join(' ') || null;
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
    const lock = history.lock(target);
    applyTogether(() => {
      if (!together) return;
      together.targets.push(target);
      if (lock) {
        // While it is being sent, the answer says what became of it.
        if (lock.state === 'checking' && hasMoved(lock)) {
          together.conflicts = settle(lock, together.conflicts);
        }
      } else if (draftOf(target) && !sameVersion(previous, shared(target))) {
        together.conflicts = reconcile(target, together.conflicts);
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
    { apply, repeats, contested = false, seen, typed }: Work<Value>,
  ): Refused {
    const own = draftOf(target);
    const locked = history.lock(target) && own && changeOf(own);
    if (locked) {
      if (!typed) useGalaxyUIStore.getState().notify(whyLocked(locked));
      // A marker that was being dragged goes back to where it is.
      publish(target);
      return target;
    }
    const now = settled(target) ?? current;
    const before = own ? now : (seen ?? now);
    if (!history.record(target, before, { repeats, apply })) {
      // A marker let go right where it was still has to leave its last preview.
      publish(target);
      return;
    }
    if (own && contested) keepTyped(target, own.before, now, apply);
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

  /**
   * Someone can type what a thing was before their unsaved work, while someone else gives it a third
   * value. Measured from where they `began` that is no change, and the other's would take its place
   * without a word. Then that one thing is measured from what it was `last`.
   */
  function keepTyped(target: Target, began: Value, last: Value, apply: Work<Value>['apply']) {
    const after = settled(target);
    if (after === undefined) return;
    const theirs = shared(target);
    const kept = sameWork(began, after) ? theirs : mergeWork(began, after, theirs).value;
    if (kept !== undefined && sameWork(apply(kept), kept)) return;
    history.restart(target, mergeWork(after, last, began).value, after);
  }

  function moved(target: Target, from: Spot | undefined) {
    const item = settled(target);
    if (!from || !item || typeof item === 'number') return false;
    return item.position.x !== from.x || item.position.z !== from.z;
  }

  function takenBack(step: Target | undefined) {
    if (step) publish(step, { writeError: null });
  }

  /** The outcome of these is known, and it is that nothing was saved. */
  function refused(locks: Lock[], message: string) {
    let { conflicts } = get();
    for (const lock of locks) {
      failures.set(keyOf(lock), message);
      conflicts = open(lock, conflicts);
    }
    publish(locks, { conflicts, writeError: problems() });
  }

  function saved(lock: Lock, value: Value) {
    const { kind, id } = lock;
    lock.made = value;
    history.forget(lock);
    let conflicts = open(lock, get().conflicts);
    const latest = shared(lock);
    const deleted = lock.deleted && value !== undefined;
    // Then the shared map has moved on since.
    if (!deleted && (!hasMoved(lock) || sameVersion(latest, value))) remember(lock, value);
    audit(lock);
    if (deleted && !latest && typeof value === 'object') {
      const { name } = value;
      conflicts = [...conflicts, { kind, id, name, deleted: true, savedCopy: value }];
    }
    publish(lock, { conflicts, writeError: problems() });
  }

  const looking = new Set<Lock>();

  /**
   * Looks what became of a save that got no answer, once at a time. If that gets none either,
   * nothing is known, and it stays locked until the next look.
   */
  async function check(lock: Lock) {
    if (looking.has(lock)) return;
    looking.add(lock);
    const { kind, id } = lock;
    try {
      const now = await askWithin<Value | null>(CHECK_MS, (signal) =>
        kind === 'timeline' ? loadYear(signal) : loadMapRow(kind, id, signal),
      );
      // A live message can have told meanwhile.
      const isKnown = () => history.lock(lock) !== lock;
      if (isKnown()) return;
      const missing = now === null && (kind === 'timeline' || !lock.before);
      if (!missing) remote({ kind, id }, now ?? undefined);
      if (isKnown()) return;
      publish(lock, { conflicts: settle(lock, get().conflicts), writeError: problems() });
    } catch (error) {
      logger.warn('Could not find out whether a change was saved:', error);
    } finally {
      looking.delete(lock);
    }
  }

  async function send(lock: Lock, uid: string) {
    // Whoever sent it can have signed out since.
    const isForgotten = () => history.lock(lock) !== lock;
    if (isForgotten()) return;
    // The server would not take it any more, and it has not been sent yet.
    if (hasMoved(lock)) return refused([lock], '');
    lock.author = uid;
    try {
      const value = await withTimeout(write(lock, uid), SAVE_MS, 'There was no answer in time.');
      if (!isForgotten()) saved(lock, value);
    } catch (error) {
      logger.error('Map write failed', error);
      if (isForgotten()) return;
      const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
      const outrun = error instanceof MapConflictError;
      if (outrun || code === '42501') {
        // Row security leaves out what may not be written, as if someone had changed it.
        const allowed = await withTimeout(mayEditMap(), CHECK_MS, 'No answer').catch(() => true);
        if (isForgotten()) return;
        if (!allowed) return refused([lock], NO_RIGHTS);
      }
      const known =
        code || error instanceof UnreadableListError || error instanceof MissingFactionError;
      if (known && !outrun) return refused([lock], issue(lock, error));
      Object.assign(lock, { state: 'checking', error });
      // What live messages said meanwhile can tell already.
      if (hasMoved(lock)) publish(lock, { conflicts: settle(lock, get().conflicts) });
      else publish(lock);
      // The server knows a newer version, so there is nothing to wait for.
      if (outrun) await check(lock);
    }
  }

  const checkAll = () =>
    Promise.all(history.allLocks.filter(({ state }) => state === 'checking').map(check));

  /** On the map, or in the version that is left for download once someone else deleted it. */
  function findSystem(id: string) {
    const copies = get().conflicts.flatMap(({ savedCopy }) => savedCopy ?? []);
    const isIt = (item: StarSystem | Fleet): item is StarSystem =>
      item.id === id && 'planets' in item;
    return get().systems.find(isIt) ?? copies.find(isIt);
  }
  function findFleet(id: string) {
    const copies = get().conflicts.flatMap(({ savedCopy }) => savedCopy ?? []);
    const isIt = (item: StarSystem | Fleet): item is Fleet =>
      item.id === id && !('planets' in item);
    return get().fleets.find(isIt) ?? copies.find(isIt);
  }

  /** What was typed while it was being saved belongs in that version too. */
  function editCopy(target: Target, apply: Work<Value>['apply']) {
    const { conflicts } = get();
    set({
      conflicts: conflicts.map((c) => {
        const next = c.savedCopy && matches(c, target) ? apply(c.savedCopy) : undefined;
        return typeof next === 'object' ? { ...c, savedCopy: next } : c;
      }),
    });
  }

  function editSystem(id: string, work: Work<StarSystem>): Refused {
    const target: Target = { kind: 'system', id };
    const current = get().systems.find((s) => s.id === id);
    const apply = (value: Value) => work.apply(value as StarSystem);
    if (current) return record(target, current, { ...work, apply });
    editCopy(target, apply);
  }
  function editFleet(id: string, work: Work<Fleet>): Refused {
    const target: Target = { kind: 'fleet', id };
    const current = get().fleets.find((f) => f.id === id);
    const apply = (value: Value) => work.apply(value as Fleet);
    if (current) return record(target, current, { ...work, apply });
    editCopy(target, apply);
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
    const placed = { ...item, position: asStored(item.position) };
    record(target, undefined, { apply: () => placed });
  }
  function remove(kind: 'system' | 'fleet', id: string, seen?: StarSystem | Fleet): Refused {
    const target = { kind, id };
    const current = (kind === 'system' ? get().systems : get().fleets).find((s) => s.id === id);
    if (!current?.isCustom || (kind === 'system' ? _baseSystemsById : _baseFleetsById).has(id))
      return;
    const conflict = get().conflicts.find((c) => matches(c, target));
    if (conflict?.deleted || conflict?.collision || conflict?.unsure) {
      get().revertChange(kind, id);
      return;
    }
    const contested = seen !== undefined && !sameContent(seen, current);
    return record(target, current, { apply: () => undefined, contested });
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
      record(timeline, get().currentYear, {
        repeats: 'year',
        apply: () => year,
        contested,
        typed: contested !== undefined,
      }),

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
      const unknown = history.allLocks.filter(({ state }) => state === 'checking');
      loading = request;
      set({ isLoading: true, loadError: null });
      try {
        // One read that gets no answer would otherwise hold up every save for good.
        const [systems, loadedFleets, year] = await askWithin(LOAD_MS, (signal) =>
          Promise.all([
            loadFromSupabase(signal),
            loadFleetsFromSupabase(signal),
            loadSetting('current_year', signal),
            // Shares and markers mean little without them, so the map loads and fails with them.
            useFactionStore.getState().initializeFactions(signal),
          ]),
        );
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
          const lock = history.lock(draft);
          if (lock) {
            const isKnown = unknown.includes(lock) || (lock.state === 'checking' && hasMoved(lock));
            if (isKnown) conflicts = settle(lock, conflicts);
          } else if (!sameVersion(previous, shared(draft))) conflicts = reconcile(draft, conflicts);
        }
        publish(undefined, { isLoading: false, conflicts, writeError: problems() });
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
      const items = kind === 'system' ? _systemsSnapshot : _fleetsSnapshot;
      const versions = new Map<string, string | undefined>();
      for (const item of items) {
        if (item.stored) versions.set(item.id, version(item));
      }
      return versions;
    },
    holdsVersion: (kind, id, updatedAt) => {
      const target = { kind, id };
      const current = version(shared(target) as StarSystem | Fleet | undefined);
      return holdsVersion(target, current, updatedAt);
    },
    missingVersions: (kind, incoming) => {
      // Live messages can arrive during either read. Index the shared rows anew for each pass.
      const current = get().versions(kind);
      const missing: [string, string][] = [];
      for (const entry of incoming) {
        const [id, updatedAt] = entry;
        if (!holdsVersion({ kind, id }, current.get(id), updatedAt)) missing.push(entry);
      }
      return missing;
    },

    addCustomSystem: async (system) =>
      add('system', cloneSystem({ ...system, isCustom: true, stored: undefined })),
    addCustomFleet: async (fleet) =>
      add('fleet', cloneFleet({ ...fleet, isCustom: true, stored: undefined })),
    removeCustomSystem: (id, seen) => remove('system', id, seen),
    removeCustomFleet: (id, seen) => remove('fleet', id, seen),

    updatePlanetStats: (id, planetId, updates, contested, seen) => {
      const system = findSystem(id);
      const planet = system?.planets.find((p) => p.id === planetId);
      if (!system || !planet) return;
      const patchOf = (p: Planet) => (typeof updates === 'function' ? updates(p) : updates);
      const { name: raw, ...stats } = patchOf(planet);
      const name = system.isCustom && !_baseSystemsById.has(id) ? raw?.trim() : undefined;
      const linked = getSolePlanet(system) !== null;
      const fields = [...Object.keys(stats), ...(name ? ['name'] : [])];
      if (!fields.length) return;
      // A choice, or a tag put in or taken out, is a step of its own.
      const single = ['faction', 'hyperlanes', 'notable', 'major'];
      const alone = fields.every((field) => single.includes(field));
      return editSystem(id, {
        apply: (s) =>
          withPlanet({ ...s, name: name && linked ? name : s.name }, planetId, (p) => ({
            ...applyPlanetStatsPatch(p, patchOf(p)),
            name: name || p.name,
          })),
        repeats: alone ? undefined : [planetId, ...fields].join(),
        contested,
        seen,
        typed: contested !== undefined,
      });
    },
    updatePlanetShare: (id, planetId, faction, share) => {
      const order = useFactionStore.getState().getFactionIds();
      editSystem(id, {
        apply: (s) => withPlanet(s, planetId, (p) => shareOut(p, faction, share, order)),
        repeats: `${planetId} share ${faction}`,
      });
    },
    renameCustomSystem: (id, raw) => {
      const name = raw.trim();
      const system = get().systems.find((s) => s.id === id);
      if (!name || !system?.isCustom || _baseSystemsById.has(id)) return;
      const sole = getSolePlanet(system);
      if (sole) {
        get().updatePlanetStats(id, sole.id, { name });
      } else editSystem(id, { apply: (s) => ({ ...s, name }), repeats: 'name' });
    },
    previewCustomSystemPosition: (id, position) =>
      !history.lock({ kind: 'system', id }) &&
      set((state) => ({
        systems: state.systems.map((s) => (s.id === id ? { ...s, position: position.clone() } : s)),
      })),
    previewCustomFleetPosition: (id, position) =>
      !history.lock({ kind: 'fleet', id }) &&
      set((state) => ({
        fleets: state.fleets.map((f) => (f.id === id ? { ...f, position: position.clone() } : f)),
      })),
    cancelPositionPreview: (kind, id) => publish({ kind, id }),
    updateCustomSystemPosition: (id, position, from) => {
      const next = asStored(position);
      const contested = moved({ kind: 'system', id }, from);
      editSystem(id, { apply: (s) => ({ ...s, position: next }), contested });
    },
    updateCustomFleetPosition: (id, position, from) => {
      const next = asStored(position);
      const contested = moved({ kind: 'fleet', id }, from);
      editFleet(id, { apply: (f) => ({ ...f, position: next }), contested });
    },
    updateCustomSystemMarkerSize: (id, value) =>
      editSystem(id, {
        apply: (s) => ({ ...s, markerSize: clampMarkerSize(value) }),
        repeats: 'markerSize',
      }),
    updateFleetMarkerSize: (id, value) =>
      editFleet(id, {
        apply: (f) => ({ ...f, markerSize: clampMarkerSize(value) }),
        repeats: 'markerSize',
      }),
    updateFleetStats: (id, updates, contested, seen) => {
      const allowed = ['name', 'commander', 'faction', 'modelType', 'composition', 'shipCount'];
      const target: Target = { kind: 'fleet', id };
      const current = findFleet(id);
      if (!current) return;
      const began = draftOf(target)?.before ?? shared(target);
      const patchOf = (fleet: Fleet) => {
        const wanted = typeof updates === 'function' ? updates(fleet) : updates;
        const patch = Object.fromEntries(
          Object.entries(wanted).filter(([field]) => allowed.includes(field)),
        );
        if (wanted.composition && typeof began === 'object' && 'shipCount' in began) {
          const ships = recognizeShips(wanted.composition, began.composition);
          patch.composition = ships.length ? ships : undefined;
        }
        return patch;
      };
      const change = (fleet: Fleet): Fleet => {
        const patch = patchOf(fleet);
        const next = { ...fleet, ...patch };
        const isSaid = 'shipCount' in patch && !next.composition?.length;
        next.shipCount =
          'composition' in patch && !isSaid
            ? shipTotalAfter(fleet.shipCount, fleet.composition, next.composition)
            : shipTotal(next.composition, next.shipCount);
        return next;
      };
      // A whole list from the builder would bring back every ship as it was when that was opened.
      const whole = seen && typeof updates === 'object' && updates.composition;
      const patch = patchOf(current);
      // A total is typed for a fleet without a list, which is no change of its own.
      const fields = Object.keys(patch).filter((key) => key !== 'composition' || patch[key]);
      const single = fields.length === 1 && ['name', 'commander', 'shipCount'].includes(fields[0]);
      return editFleet(id, {
        apply: (fleet) => (whole ? mergeWork(seen, change(seen), fleet).value : change(fleet)),
        repeats: single ? fields[0] : undefined,
        contested,
        seen,
        typed: contested !== undefined,
      });
    },

    undo: () => takenBack(history.undo()),
    canUndoDeletion: (deletion) => history.deleted(deletion),
    undoDeletion: (deletion) => takenBack(history.undoDeletion(deletion)),
    revertChange: (kind, id) => {
      const target = { kind, id };
      history.discard((item) => matches(item, target));
      publish(target, {
        writeError: null,
        conflicts: get().conflicts.filter((c) => !matches(c, target)),
      });
    },
    resolveConflict: (conflict, choice) => {
      const state = get();
      if (!state.conflicts.includes(conflict)) return;
      const { kind, id } = conflict;
      if (choice === 'remote') {
        state.revertChange(kind, id);
        return;
      }
      if (conflict.deleted || conflict.collision) return;
      history.rebase(conflict, shared(conflict));
      publish(conflict, {
        writeError: null,
        conflicts: state.conflicts.filter((c) => c !== conflict),
      });
    },

    saveAllChanges: async () => {
      const { isLoading, loadError, conflicts } = get();
      if (isLoading || loadError || conflicts.length) return;
      // Whoever presses this does not want to wait for the next look either.
      void checkAll();
      const locks = history.drafts().flatMap((draft) => {
        if (history.lock(draft)) return [];
        if (summarize(draft)) return history.close(draft, shared(draft));
        history.forget(draft);
        return [];
      });
      if (!locks.length) return publish([]);
      failures.clear();
      publish(locks, { writeError: null });
      const uid = await getAuthenticatedUserId();
      const waiting = locks.filter((lock) => history.lock(lock) === lock);
      if (!uid) return refused(waiting, NOT_SIGNED_IN);
      author = uid;
      const lane = async () => {
        for (let lock = waiting.shift(); lock; lock = waiting.shift()) await send(lock, uid);
      };
      await Promise.all(Array.from({ length: LANES }, lane));
    },
    showUnsaved: (show) => {
      if (show === showsUnsaved) return;
      showsUnsaved = show;
      publish();
    },
    settleSaves: async () => {
      // Loading the map tells as well.
      if (!get().isLoading) await checkAll();
    },
    discardAllChanges: (staying = []) => {
      const stays = (item: Target) => staying.some((s) => matches(s, item));
      history.discard((item) => !stays(item));
      publish(undefined, { writeError: null, conflicts: get().conflicts.filter(stays) });
    },
    forgetChanges: () => {
      history.clear();
      forgetWaiting();
      publish(undefined, { writeError: null, conflicts: [] });
    },
  };
});

import { create } from 'zustand';
import * as THREE from 'three';
import type {
  FactionConfig,
  Fleet,
  FleetShipEntry,
  Planet,
  PlanetAppearance,
  PlanetType,
  ShipModelType,
  StarSystem,
} from '@/types';
import { TOPDOWN_MARKER_MAX_SIZE, TOPDOWN_MARKER_MIN_SIZE } from '@/config/topDownMarkerConfig';
import { clamp } from '@/utils/math';
import { normalizeFactionControl } from '@/utils/factionControl';
import { buildDataset, type DatasetId } from './sampleData';

/**
 * Everything the prototype knows, held in memory. This file deliberately imports none of the
 * app's stores or its database client, so nothing on the page is able to save anything.
 */

export type Selection =
  | { kind: 'system'; id: string }
  | { kind: 'planet'; id: string; systemId: string }
  | { kind: 'fleet'; id: string };

export type Altitude = 'map' | 'close';

export interface PlanetDraft {
  name: string;
  faction: string;
  type: PlanetType;
  color: string | null;
  appearance: PlanetAppearance;
}

export interface FleetDraft {
  name: string;
  faction: string;
  commander: string;
  modelType: ShipModelType;
  composition: FleetShipEntry[];
}

export type Placement =
  | { kind: 'planet'; draft: PlanetDraft }
  | { kind: 'fleet'; draft: FleetDraft }
  | { kind: 'move'; target: 'system' | 'fleet'; id: string; name: string };

interface Content {
  systems: StarSystem[];
  fleets: Fleet[];
  factions: FactionConfig[];
  year: number;
}

export interface Change {
  id: string;
  kind: 'system' | 'fleet' | 'faction' | 'year';
  name: string;
  summary: string;
}

export interface Toast {
  id: number;
  message: string;
  undo?: boolean;
}

/** Someone else saved something this admin was also changing. `theirs` is null if they deleted it. */
export interface Conflict {
  target: 'system' | 'fleet';
  id: string;
  name: string;
  by: string;
  theirs: StarSystem | Fleet | null;
  detail: string;
}

export type LayerId = 'fleets' | 'labels' | 'traffic';

interface ProtoState extends Content {
  role: 'viewer' | 'admin';
  dataset: DatasetId;
  accountName: string;
  signedOut: boolean;
  saved: Content;
  history: Array<{ content: Content; key: string; at: number }>;
  saveState: 'idle' | 'saving' | 'failed';
  loadState: 'ready' | 'loading' | 'failed';
  conflict: Conflict | null;
  /** Prototype only: makes the next save fail so that state can be seen. */
  failNextSave: boolean;
  justPlaced: boolean;
  selection: Selection | null;
  altitude: Altitude;
  hoveredId: string | null;
  query: string;
  hiddenFactions: Record<string, true>;
  layers: Record<LayerId, boolean>;
  uiHidden: boolean;
  placement: Placement | null;
  toast: Toast | null;
}

const contentOf = (s: Content): Content => ({
  systems: s.systems,
  fleets: s.fleets,
  factions: s.factions,
  year: s.year,
});

const HISTORY_LIMIT = 60;
const COALESCE_MS = 1200;

function initialState(dataset: DatasetId) {
  const { accountName, ...content } = buildDataset(dataset);
  return {
    ...content,
    accountName,
    dataset,
    saved: content,
    history: [],
    saveState: 'idle' as const,
    loadState: 'ready' as const,
    conflict: null,
    failNextSave: false,
    justPlaced: false,
    selection: null,
    altitude: 'map' as const,
    hoveredId: null,
    query: '',
    hiddenFactions: {},
    placement: null,
    toast: null,
  };
}

export const useProto = create<ProtoState>(() => ({
  ...initialState('sample'),
  role: 'admin',
  signedOut: false,
  layers: { fleets: true, labels: true, traffic: true },
  uiHidden: false,
}));

const { setState: set, getState: get } = useProto;

let toastId = 0;
export const notify = (message: string, undo = false) =>
  set({ toast: { id: ++toastId, message, undo } });
export const dismissToast = () => set({ toast: null });

/** One undoable edit. Repeated edits with the same key (typing, dragging) share an undo step. */
function edit(key: string, recipe: (s: ProtoState) => Partial<Content>) {
  const s = get();
  const last = s.history[s.history.length - 1];
  const now = Date.now();
  const merge = last && last.key === key && now - last.at < COALESCE_MS;
  const history = merge
    ? [...s.history.slice(0, -1), { ...last, at: now }]
    : [...s.history.slice(-HISTORY_LIMIT + 1), { content: contentOf(s), key, at: now }];
  set({ ...recipe(s), history });
}

function selectionExists(selection: Selection | null, content: Content): boolean {
  if (!selection) return true;
  if (selection.kind === 'fleet') return content.fleets.some((f) => f.id === selection.id);
  const systemId = selection.kind === 'system' ? selection.id : selection.systemId;
  return content.systems.some((s) => s.id === systemId);
}

function restore(content: Content, history: ProtoState['history']) {
  const keep = selectionExists(get().selection, content);
  set({ ...content, history, ...(keep ? {} : { selection: null, altitude: 'map' as const }) });
}

export function undo() {
  const { history } = get();
  const last = history[history.length - 1];
  if (!last) return;
  restore(last.content, history.slice(0, -1));
  set({ toast: null });
}

export async function saveAll() {
  if (get().saveState === 'saving') return;
  // Only what exists right now is being saved; anything typed meanwhile stays unsaved.
  const sent = contentOf(get());
  set({ saveState: 'saving' });
  await new Promise((resolve) => setTimeout(resolve, 900));
  if (get().failNextSave) {
    set({ saveState: 'failed', failNextSave: false });
    return;
  }
  set({ saveState: 'idle', saved: sent, history: [] });
  notify('Changes saved for this session. They reset when you reload.');
}

export function discardAll() {
  const s = get();
  const history = [...s.history, { content: contentOf(s), key: 'discard', at: 0 }];
  restore(s.saved, history);
  set({ saveState: 'idle' });
  notify('Changes discarded', true);
}

/* ── Things that go wrong, staged for the prototype ──────── */

export const stageSaveFailure = () => {
  if (listChanges(get()).length === 0) setYear(get().year + 1);
  set({ failNextSave: true });
  void saveAll();
};

export function stageConflict(deleted: boolean) {
  const s = get();
  const resolved = resolve(s, s.selection);
  const fleet = resolved?.kind === 'fleet' ? resolved.fleet : null;
  const system = resolved && resolved.kind !== 'fleet' ? resolved.system : null;
  const subject = fleet ?? system ?? s.systems.find((x) => x.isCustom) ?? s.fleets[0];
  if (!subject) return notify('Nothing here to disagree about. Switch the data back to Sample.');
  const base = { id: subject.id, name: subject.name, by: 'Tavi Renn' };
  if ('planets' in subject) {
    const theirs: StarSystem = {
      ...subject,
      planets: subject.planets.map((p, i) =>
        i ? p : { ...p, climate: 'Cooling, first rains', description: 'Rewritten by Tavi Renn.' },
      ),
    };
    set({
      conflict: {
        ...base,
        target: 'system',
        theirs: deleted ? null : theirs,
        detail: 'climate and record',
      },
    });
  } else {
    const theirs: Fleet = { ...subject, commander: 'Commodore Ilyn Marr' };
    set({
      conflict: { ...base, target: 'fleet', theirs: deleted ? null : theirs, detail: 'commander' },
    });
  }
}

/** Mine keeps the edits and saves over theirs later. Theirs replaces what is on screen now. */
export function settleConflict(keep: 'mine' | 'theirs') {
  const { conflict } = get();
  if (!conflict) return;
  const { id, theirs } = conflict;
  const swap = <T extends { id: string }>(items: T[]): T[] =>
    theirs
      ? items.map((t) => (t.id === id ? (theirs as unknown as T) : t))
      : items.filter((t) => t.id !== id);
  const put = (content: Content): Content =>
    conflict.target === 'system'
      ? { ...content, systems: swap(content.systems) }
      : { ...content, fleets: swap(content.fleets) };
  const s = get();
  set({ conflict: null, saved: put(s.saved) });
  if (keep === 'theirs') {
    restore(put(contentOf(s)), []);
    notify(theirs ? `Using ${conflict.by}'s version` : `${conflict.name} is gone`);
  } else notify(theirs ? 'Keeping your version' : `${conflict.name} stays when you save`);
}

export const stageLoadFailure = () =>
  set({ loadState: 'failed', selection: null, altitude: 'map', placement: null });

export async function retryLoad() {
  set({ loadState: 'loading' });
  await new Promise((resolve) => setTimeout(resolve, 1100));
  set({ loadState: 'ready' });
}

export const setDataset = (dataset: DatasetId) => set(initialState(dataset));
export const setRole = (role: 'viewer' | 'admin') => set({ role, placement: null });

/* ── Reading ─────────────────────────────────────────────── */

export const systemOf = (s: Content, selection: Selection | null): StarSystem | undefined =>
  !selection || selection.kind === 'fleet'
    ? undefined
    : s.systems.find(
        (x) => x.id === (selection.kind === 'system' ? selection.id : selection.systemId),
      );

export type Resolved =
  | { kind: 'system'; system: StarSystem }
  | { kind: 'planet'; system: StarSystem; planet: Planet }
  | { kind: 'fleet'; fleet: Fleet };

export function resolve(s: Content, selection: Selection | null): Resolved | null {
  if (!selection) return null;
  if (selection.kind === 'fleet') {
    const fleet = s.fleets.find((f) => f.id === selection.id);
    return fleet ? { kind: 'fleet', fleet } : null;
  }
  const system = systemOf(s, selection);
  if (!system) return null;
  if (selection.kind === 'system') return { kind: 'system', system };
  const planet = system.planets.find((p) => p.id === selection.id);
  return planet ? { kind: 'planet', system, planet } : { kind: 'system', system };
}

const changedFields = (a: object, b: object): string[] => {
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].filter(
    (k) => left[k] !== right[k],
  );
};

const FIELD_WORDS: Record<string, string> = {
  position: 'moved',
  markerSize: 'marker size',
  factionControl: 'faction control',
  nativeInhabitants: 'inhabitants',
  notable: 'points of interest',
  appearance: 'surface',
  customColor: 'colour',
  customType: 'type',
  shipCount: 'ships',
  composition: 'ships',
  modelType: 'ship model',
  label: 'name',
  markerColor: 'marker colour',
  barColor: 'accent colour',
};

const words = (fields: string[]) =>
  [...new Set(fields.map((f) => FIELD_WORDS[f] ?? f))].join(', ') || 'edited';

export function listChanges(s: Content & { saved: Content }): Change[] {
  const changes: Change[] = [];
  const compare = <T extends { id: string }>(
    kind: Change['kind'],
    now: T[],
    before: T[],
    name: (t: T) => string,
    describe: (a: T, b: T) => string,
  ) => {
    if (now === before) return;
    const old = new Map(before.map((t) => [t.id, t]));
    for (const item of now) {
      const prev = old.get(item.id);
      old.delete(item.id);
      if (!prev) changes.push({ id: item.id, kind, name: name(item), summary: 'new' });
      else if (prev !== item) {
        const summary = describe(prev, item);
        if (summary) changes.push({ id: item.id, kind, name: name(item), summary });
      }
    }
    for (const gone of old.values()) {
      changes.push({ id: gone.id, kind, name: name(gone), summary: 'deleted' });
    }
  };
  compare(
    'system',
    s.systems,
    s.saved.systems,
    (x) => x.name,
    (a, b) => {
      const own = changedFields(a, b).filter((f) => f !== 'planets');
      const inner = b.planets.flatMap((p) => {
        const prev = a.planets.find((q) => q.id === p.id);
        return prev && prev !== p ? changedFields(prev, p) : [];
      });
      return words([...own, ...inner]);
    },
  );
  compare(
    'fleet',
    s.fleets,
    s.saved.fleets,
    (x) => x.name,
    (a, b) => words(changedFields(a, b)),
  );
  compare(
    'faction',
    s.factions,
    s.saved.factions,
    (x) => x.label,
    (a, b) => words(changedFields(a, b)),
  );
  if (s.year !== s.saved.year) {
    changes.push({
      id: 'year',
      kind: 'year',
      name: 'Timeline year',
      summary: `${s.saved.year} to ${s.year}`,
    });
  }
  return changes;
}

export function revertChange(change: Change) {
  const back = <T extends { id: string }>(now: T[], before: T[]): T[] => {
    const prev = before.find((t) => t.id === change.id);
    if (!prev) return now.filter((t) => t.id !== change.id);
    return now.some((t) => t.id === change.id)
      ? now.map((t) => (t.id === change.id ? prev : t))
      : [...now, prev];
  };
  edit(`revert:${change.id}`, (s) => {
    if (change.kind === 'year') return { year: s.saved.year };
    if (change.kind === 'system') return { systems: back(s.systems, s.saved.systems) };
    if (change.kind === 'fleet') return { fleets: back(s.fleets, s.saved.fleets) };
    return { factions: back(s.factions, s.saved.factions) };
  });
  const s = get();
  if (!selectionExists(s.selection, s)) set({ selection: null, altitude: 'map' });
}

/* ── Looking around ──────────────────────────────────────── */

export const select = (selection: Selection | null, altitude?: Altitude) =>
  set((s) => ({
    justPlaced: false,
    placement: null,
    selection,
    altitude: selection ? (altitude ?? s.altitude) : 'map',
  }));

/** A marker stands for its system, but most systems hold one planet, so open that directly. */
export function selectionForSystem(system: StarSystem): Selection {
  return system.planets.length === 1
    ? { kind: 'planet', id: system.planets[0].id, systemId: system.id }
    : { kind: 'system', id: system.id };
}

export const setAltitude = (altitude: Altitude) => set({ altitude });
export const setHovered = (hoveredId: string | null) => {
  if (get().hoveredId !== hoveredId) set({ hoveredId });
};
export const setQuery = (query: string) => set({ query });
export const toggleLayer = (layer: LayerId) =>
  set((s) => ({ layers: { ...s.layers, [layer]: !s.layers[layer] } }));
export const toggleFaction = (id: string) =>
  set((s) => {
    const hiddenFactions = { ...s.hiddenFactions };
    if (hiddenFactions[id]) delete hiddenFactions[id];
    else hiddenFactions[id] = true;
    return { hiddenFactions };
  });
export const showOnlyFaction = (id: string) =>
  set((s) => ({
    hiddenFactions: Object.fromEntries(
      s.factions.filter((f) => f.id !== id).map((f) => [f.id, true as const]),
    ),
  }));
export const showAllFactions = () => set({ hiddenFactions: {} });
export const setUiHidden = (uiHidden: boolean) => set({ uiHidden });
export const setSignedOut = (signedOut: boolean) => set({ signedOut });

/* ── Editing ─────────────────────────────────────────────── */

export const setYear = (year: number) =>
  edit('year', () => ({ year: clamp(Math.round(year) || 0, -99999, 99999) }));

export type SystemPatch = Partial<Pick<StarSystem, 'markerSize' | 'description' | 'position'>>;

export const patchSystem = (id: string, patch: SystemPatch) =>
  edit(`system:${id}:${Object.keys(patch)}`, (s) => ({
    systems: s.systems.map((x) => (x.id === id ? { ...x, ...patch } : x)),
  }));

export const patchPlanet = (systemId: string, planetId: string, patch: Partial<Planet>) =>
  edit(`planet:${planetId}:${Object.keys(patch)}`, (s) => ({
    systems: s.systems.map((x) => {
      if (x.id !== systemId) return x;
      const lead = x.planets[0]?.id === planetId;
      return {
        ...x,
        // A custom planet and its system are one thing to the player, so they stay in step.
        ...(lead && x.isCustom && patch.name !== undefined ? { name: patch.name } : {}),
        ...(lead && patch.faction ? { faction: patch.faction } : {}),
        planets: x.planets.map((p) => (p.id === planetId ? { ...p, ...patch } : p)),
      };
    }),
  }));

export const patchFleet = (id: string, patch: Partial<Fleet>) =>
  edit(`fleet:${id}:${Object.keys(patch)}`, (s) => ({
    fleets: s.fleets.map((f) => (f.id === id ? { ...f, ...patch } : f)),
  }));

export function setComposition(fleetId: string, composition: FleetShipEntry[]) {
  const total = composition.reduce((sum, e) => sum + e.quantity, 0);
  patchFleet(fleetId, { composition, shipCount: Math.max(total, 1) });
}

export function setControl(planet: Planet, faction: string, value: number) {
  const next = normalizeFactionControl({
    current: planet.factionControl ?? { [planet.faction]: 100 },
    editedFaction: faction,
    editedValue: value,
    factionOrder: get().factions.map((f) => f.id),
  });
  const factionControl = Object.fromEntries(
    Object.entries(next).filter(([, v]) => (v ?? 0) > 0),
  ) as Record<string, number>;
  const lead = Object.entries(factionControl).reduce(
    (best, entry) => (entry[1] > best[1] ? entry : best),
    [planet.faction, factionControl[planet.faction] ?? 0],
  )[0];
  patchPlanet(planet.systemId, planet.id, { factionControl, faction: lead });
}

export const setMarkerSize = (target: 'system' | 'fleet', id: string, size: number) => {
  const markerSize = clamp(size, TOPDOWN_MARKER_MIN_SIZE, TOPDOWN_MARKER_MAX_SIZE);
  if (target === 'system') patchSystem(id, { markerSize });
  else patchFleet(id, { markerSize });
};

export function moveTo(target: 'system' | 'fleet', id: string, point: { x: number; z: number }) {
  const position = new THREE.Vector3(point.x, 0, point.z);
  if (target === 'system') patchSystem(id, { position });
  else patchFleet(id, { position });
}

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

export function addPlanet(draft: PlanetDraft, point: { x: number; z: number }): Selection {
  const id = `custom-${uid()}`;
  const planetId = `${id}-prime`;
  const name = draft.name.trim() || 'New planet';
  const system: StarSystem = {
    id,
    name,
    position: new THREE.Vector3(point.x, 0, point.z),
    faction: draft.faction,
    starType: 'white',
    importance: 'minor',
    description: '',
    region: 'unknown_regions',
    isCustom: true,
    customColor: draft.color ?? undefined,
    planets: [
      {
        id: planetId,
        systemId: id,
        name,
        type: draft.type,
        position: new THREE.Vector3(),
        radius: 1,
        faction: draft.faction,
        description: '',
        customColor: draft.color ?? undefined,
        appearance: draft.appearance,
      },
    ],
  };
  edit(`add:${id}`, (s) => ({ systems: [...s.systems, system] }));
  return { kind: 'planet', id: planetId, systemId: id };
}

export function addFleet(draft: FleetDraft, point: { x: number; z: number }): Selection {
  const id = `custom-fleet-${uid()}`;
  const total = draft.composition.reduce((sum, e) => sum + e.quantity, 0);
  const next: Fleet = {
    id,
    name: draft.name.trim() || 'New fleet',
    faction: draft.faction,
    commander: draft.commander.trim() || undefined,
    modelType: draft.modelType,
    composition: draft.composition,
    shipCount: Math.max(total, 1),
    position: new THREE.Vector3(point.x, 0, point.z),
    isCustom: true,
  };
  edit(`add:${id}`, (s) => ({ fleets: [...s.fleets, next] }));
  return { kind: 'fleet', id };
}

export function removeSelected(resolved: Resolved) {
  const name = resolved.kind === 'fleet' ? resolved.fleet.name : resolved.system.name;
  edit(`remove:${uid()}`, (s) =>
    resolved.kind === 'fleet'
      ? { fleets: s.fleets.filter((f) => f.id !== resolved.fleet.id) }
      : { systems: s.systems.filter((x) => x.id !== resolved.system.id) },
  );
  set({ selection: null, altitude: 'map' });
  notify(`${name} deleted`, true);
}

/* ── Placing ─────────────────────────────────────────────── */

/** Placing happens on the galaxy map, so starting from a close-up goes back up there first. */
export const startPlacement = (placement: Placement) =>
  set((s) => ({
    placement,
    altitude: 'map',
    query: '',
    hoveredId: null,
    selection: placement.kind === 'move' ? s.selection : null,
  }));
export const setPlacementDraft = (draft: PlanetDraft | FleetDraft) =>
  set((s) =>
    s.placement && s.placement.kind !== 'move'
      ? { placement: { ...s.placement, draft } as Placement }
      : {},
  );
export const cancelPlacement = () => set({ placement: null });

/** Puts whatever is being placed at a point on the map and opens it. */
export function placeAt(point: { x: number; z: number }) {
  const { placement } = get();
  if (!placement) return;
  if (placement.kind === 'move') {
    moveTo(placement.target, placement.id, point);
    set({ placement: null });
    notify(`${placement.name} moved`, true);
    return;
  }
  const selection =
    placement.kind === 'planet'
      ? addPlanet(placement.draft, point)
      : addFleet(placement.draft, point);
  set({ placement: null, justPlaced: true, selection, altitude: 'map' });
  notify(`${placement.draft.name.trim() || 'It'} is on the map`, true);
}

/* ── Factions ────────────────────────────────────────────── */

export function addFaction(label: string, markerColor: string, barColor: string) {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  const faction: FactionConfig = {
    id: `${slug}_${uid().slice(-4)}`,
    label: label.trim(),
    markerColor,
    barColor,
    sortOrder: get().factions.length,
    isBuiltin: false,
  };
  edit(`faction:add:${faction.id}`, (s) => ({ factions: [...s.factions, faction] }));
}

export const patchFaction = (
  id: string,
  patch: Partial<Pick<FactionConfig, 'label' | 'markerColor' | 'barColor'>>,
) =>
  edit(`faction:${id}:${Object.keys(patch)}`, (s) => ({
    factions: s.factions.map((f) => (f.id === id ? { ...f, ...patch } : f)),
  }));

/** Deleting a faction hands its planets and fleets to Neutral, as the live map does. */
export function removeFaction(id: string) {
  const faction = get().factions.find((f) => f.id === id);
  if (!faction || faction.isBuiltin) return;
  const swap = (f: string) => (f === id ? 'neutral' : f);
  edit(`faction:remove:${id}`, (s) => ({
    factions: s.factions.filter((f) => f.id !== id),
    fleets: s.fleets.map((f) => (f.faction === id ? { ...f, faction: 'neutral' } : f)),
    systems: s.systems.map((x) => {
      const touched =
        x.faction === id || x.planets.some((p) => p.faction === id || p.factionControl?.[id]);
      if (!touched) return x;
      return {
        ...x,
        faction: swap(x.faction),
        planets: x.planets.map((p) => {
          if (p.faction !== id && !p.factionControl?.[id]) return p;
          if (!p.factionControl) return { ...p, faction: swap(p.faction) };
          const { [id]: share = 0, ...rest } = p.factionControl;
          return {
            ...p,
            faction: swap(p.faction),
            factionControl: { ...rest, neutral: (rest.neutral ?? 0) + share },
          };
        }),
      };
    }),
  }));
  notify(`${faction.label} deleted`, true);
}

import { MapConflictError } from '@/data/mapConflict';
import { create } from 'zustand';
import type {
  GalaxyDataStore,
  MapConflict,
  InfoPanelData,
  Planet,
  PlanetStatsUpdate,
  FleetStatsUpdate,
  StarSystem,
  Fleet,
} from '@/types';
import { starSystems, fleets } from '@/data/galaxyData';
import {
  loadCustomSystems as loadFromSupabase,
  loadCustomFleets as loadFleetsFromSupabase,
  insertCustomSystem,
  saveSystem,
  deleteCustomSystem as deleteSystemFromSupabase,
  insertCustomFleet,
  saveFleet,
  deleteCustomFleet as deleteFleetFromSupabase,
  logAction,
  loadSetting,
  updateSetting,
  getAuthenticatedUserId,
} from '@/data/supabaseStorage';
import { TOPDOWN_MARKER_MAX_SIZE, TOPDOWN_MARKER_MIN_SIZE } from '@/config/topDownMarkerConfig';
import { clamp } from '@/utils/math';
import { logger } from '@/utils/logger';
import { useGalaxySelectionStore } from './galaxySelectionStore';
import { useGalaxyUIStore } from './galaxyUIStore';
import { useFactionStore } from './factionStore';

const DEFAULT_TIMELINE_YEAR = 180;

const cloneSystem = (system: StarSystem): StarSystem => ({
  ...system,
  position: system.position.clone(),
  planets: system.planets.map((planet) => ({ ...planet, position: planet.position.clone() })),
});

const cloneFleet = (fleet: Fleet): Fleet => ({
  ...fleet,
  position: fleet.position.clone(),
});

const cloneSystems = (systems: StarSystem[]): StarSystem[] => systems.map((s) => cloneSystem(s));

const cloneFleets = (fleetArr: Fleet[]): Fleet[] => fleetArr.map((f) => cloneFleet(f));

let _systemsSnapshot: StarSystem[] = [];
let _fleetsSnapshot: Fleet[] = [];
let _yearSnapshot: number = DEFAULT_TIMELINE_YEAR;

let _systemsArrRef: StarSystem[] = [];
let _systemsMap = new Map<string, StarSystem>();
let _fleetsArrRef: Fleet[] = [];
let _fleetsMap = new Map<string, Fleet>();

function getSystemsMap(systems: StarSystem[]): Map<string, StarSystem> {
  if (systems !== _systemsArrRef) {
    _systemsArrRef = systems;
    _systemsMap = new Map(systems.map((s) => [s.id, s]));
  }
  return _systemsMap;
}

function getFleetsMap(fleets: Fleet[]): Map<string, Fleet> {
  if (fleets !== _fleetsArrRef) {
    _fleetsArrRef = fleets;
    _fleetsMap = new Map(fleets.map((f) => [f.id, f]));
  }
  return _fleetsMap;
}
let _pendingPlanetAudits: Map<
  string,
  { systemId: string; planetName: string; fields: Set<string> }
> = new Map();

const shouldClearPanelForSystem = (panel: InfoPanelData | null, systemId: string): boolean => {
  if (!panel) return false;
  if (panel.type === 'system') return panel.data.id === systemId;
  if (panel.type === 'planet') return panel.data.systemId === systemId;
  return false;
};

const shouldClearPanelForFleet = (panel: InfoPanelData | null, fleetId: string): boolean => {
  return panel?.type === 'fleet' && panel.data.id === fleetId;
};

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

/**
 * A remote delete removes the `custom_*` override row, not the entity itself.
 * Entities that also exist in the bundled galaxy data revert to their base
 * definition; purely custom ones disappear.
 */
const applyRemoteDeletion = <T extends { id: string }>(
  items: T[],
  id: string,
  base: T | undefined,
  clone: (item: T) => T,
): T[] =>
  base
    ? items.map((item) => (item.id === id ? clone(base) : item))
    : items.filter((item) => item.id !== id);

// PostgREST and Realtime can spell UTC differently. Keep microsecond precision.
function sameVersion(a: StarSystem | Fleet | undefined, b: StarSystem | Fleet | undefined) {
  if (a === b) return true;
  const version = (item: typeof a) => item?.stored?.updatedAt?.replace(/(Z|[+]00(:00)?)$/, '');
  if (version(a) || version(b)) return version(a) === version(b);
  return JSON.stringify(a) === JSON.stringify(b);
}

function withoutConflict(conflicts: MapConflict[], kind: MapConflict['kind'], id: string) {
  return conflicts.filter((c) => c.kind !== kind || c.id !== id);
}

function detectConflicts(
  state: GalaxyDataStore,
  previousSystems: StarSystem[],
  previousFleets: Fleet[],
  previousYear: number,
) {
  let conflicts = state.conflicts;
  function flag(kind: MapConflict['kind'], id: string, name: string, deleted: boolean) {
    conflicts = [...withoutConflict(conflicts, kind, id), { kind, id, name, deleted }];
  }
  for (const id of state.dirtySystemIds) {
    const before = previousSystems.find((s) => s.id === id);
    const remote = _systemsSnapshot.find((s) => s.id === id);
    if (!sameVersion(before, remote))
      flag('system', id, before?.name ?? id, !remote || (!!before?.stored && !remote.stored));
  }
  for (const id of state.dirtyFleetIds) {
    const before = previousFleets.find((f) => f.id === id);
    const remote = _fleetsSnapshot.find((f) => f.id === id);
    if (!sameVersion(before, remote)) flag('fleet', id, before?.name ?? id, !remote);
  }
  if (state.dirtyTimeline && previousYear !== _yearSnapshot)
    flag('timeline', 'current_year', 'Timeline', false);
  return conflicts;
}

function forgetAudits(id: string) {
  for (const [key, audit] of _pendingPlanetAudits)
    if (audit.systemId === id) _pendingPlanetAudits.delete(key);
}

function pending(dirtySystemIds: Set<string>, dirtyFleetIds: Set<string>, dirtyTimeline: boolean) {
  return {
    dirtySystemIds,
    dirtyFleetIds,
    dirtyTimeline,
    hasPendingChanges: !!(dirtySystemIds.size || dirtyFleetIds.size || dirtyTimeline),
  };
}

async function runWrite(action: string, write: (uid: string) => Promise<void>) {
  const { getState, setState } = useGalaxyDataStore;
  const state = getState();
  if (state.isWriting || state.loadError || state.isLoading) return;
  setState({ isWriting: true, writeError: null });
  try {
    const uid = await getAuthenticatedUserId();
    if (!uid) {
      setState({ writeError: `Could not ${action}. Sign in and try again.` });
      return;
    }
    await write(uid);
  } catch (error) {
    logger.error(`Failed to ${action}`, error);
    if (error instanceof MapConflictError) {
      setState({ writeError: error.message });
      await getState().initializeData();
    } else setState({ writeError: `Could not ${action}. Check your connection and try again.` });
  } finally {
    setState({ isWriting: false });
  }
}

export const useGalaxyDataStore = create<GalaxyDataStore>((set, get) => ({
  systems: [...starSystems],
  fleets: [...fleets],
  isLoading: true,
  loadError: null,
  isWriting: false,
  writeError: null,
  dismissWriteError: () => set({ writeError: null }),
  currentYear: DEFAULT_TIMELINE_YEAR,
  setCurrentYear: (year: number) =>
    set({ currentYear: year, dirtyTimeline: true, hasPendingChanges: true }),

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
        if (!stats[planet.faction]) stats[planet.faction] = { planets: 0, fleets: 0, shipUnits: 0 };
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
      const [customSystems, customFleets, yearSetting] = await Promise.all([
        loadFromSupabase(),
        loadFleetsFromSupabase(),
        loadSetting('current_year'),
      ]);

      if (loading !== request) return;
      loading = undefined;
      const state = get();
      const previous = [_systemsSnapshot, _fleetsSnapshot, _yearSnapshot] as const;
      _systemsSnapshot = withRealtime(
        mergeById(starSystems, customSystems),
        _systemsSnapshot,
        request.systems,
      );
      _fleetsSnapshot = withRealtime(
        mergeById(fleets, customFleets),
        _fleetsSnapshot,
        request.fleets,
      );
      if (!request.year)
        _yearSnapshot = typeof yearSetting === 'number' ? yearSetting : DEFAULT_TIMELINE_YEAR;
      set({
        conflicts: detectConflicts(state, ...previous),
        systems: mergeById(
          cloneSystems(_systemsSnapshot),
          state.systems.filter((s) => state.dirtySystemIds.has(s.id)),
        ),
        fleets: mergeById(
          cloneFleets(_fleetsSnapshot),
          state.fleets.filter((f) => state.dirtyFleetIds.has(f.id)),
        ),
        currentYear: state.dirtyTimeline ? state.currentYear : _yearSnapshot,
        isLoading: false,
      });
    } catch (err) {
      if (loading !== request) return;
      loading = undefined;
      logger.error('Failed to initialize custom data from Supabase:', err);
      set({ isLoading: false, loadError: 'Could not load the shared map. Saving is paused.' });
    }
  },

  applyRemoteSystemUpsert: (system) => {
    loading?.systems.add(system.id);
    const previous = _systemsSnapshot;
    _systemsSnapshot = mergeById(previous, [cloneSystem(system)]);
    set((state) => ({
      conflicts: detectConflicts(state, previous, _fleetsSnapshot, _yearSnapshot),
      systems: state.dirtySystemIds.has(system.id)
        ? state.systems
        : mergeById(state.systems, [system]),
    }));
  },

  applyRemoteSystemDelete: (id) => {
    loading?.systems.add(id);
    const base = _baseSystemsById.get(id);
    const previous = _systemsSnapshot;
    _systemsSnapshot = applyRemoteDeletion(previous, id, base, cloneSystem);
    if (get().dirtySystemIds.has(id)) {
      set({ conflicts: detectConflicts(get(), previous, _fleetsSnapshot, _yearSnapshot) });
      return;
    }
    set((state) => ({ systems: applyRemoteDeletion(state.systems, id, base, cloneSystem) }));
    if (base) return;
    const selStore = useGalaxySelectionStore.getState();
    if (selStore.selectedSystemId === id) selStore.setSelectedSystem(null);
    if (shouldClearPanelForSystem(selStore.infoPanelData, id)) selStore.setInfoPanelData(null);
  },

  applyRemoteFleetUpsert: (fleet) => {
    loading?.fleets.add(fleet.id);
    const previous = _fleetsSnapshot;
    _fleetsSnapshot = mergeById(previous, [cloneFleet(fleet)]);
    set((state) => ({
      conflicts: detectConflicts(state, _systemsSnapshot, previous, _yearSnapshot),
      fleets: state.dirtyFleetIds.has(fleet.id) ? state.fleets : mergeById(state.fleets, [fleet]),
    }));
  },

  applyRemoteFleetDelete: (id) => {
    loading?.fleets.add(id);
    const base = _baseFleetsById.get(id);
    const previous = _fleetsSnapshot;
    _fleetsSnapshot = applyRemoteDeletion(previous, id, base, cloneFleet);
    if (get().dirtyFleetIds.has(id)) {
      set({ conflicts: detectConflicts(get(), _systemsSnapshot, previous, _yearSnapshot) });
      return;
    }
    set((state) => ({ fleets: applyRemoteDeletion(state.fleets, id, base, cloneFleet) }));
    if (base) return;
    const selStore = useGalaxySelectionStore.getState();
    if (selStore.selectedFleetId === id) selStore.setSelectedFleet(null);
    if (shouldClearPanelForFleet(selStore.infoPanelData, id)) selStore.setInfoPanelData(null);
  },

  applyRemoteYear: (year) => {
    if (loading) loading.year = true;
    const previous = _yearSnapshot;
    _yearSnapshot = year;
    set((state) => ({
      conflicts: detectConflicts(state, _systemsSnapshot, _fleetsSnapshot, previous),
      currentYear: state.dirtyTimeline ? state.currentYear : year,
    }));
  },

  updatePlanetStats: (systemId, planetId, updates) => {
    const state = get();
    const sysMap = getSystemsMap(state.systems);
    const resolvedSystem = sysMap.get(systemId);
    if (!resolvedSystem) return;

    const currentPlanet = resolvedSystem.planets.find((p) => p.id === planetId);
    if (!currentPlanet) return;

    set((currentState) => ({
      systems: currentState.systems.map((s) => {
        const isTargetSystem = s.id === resolvedSystem.id;
        if (!isTargetSystem) return s;
        return {
          ...s,
          planets: s.planets.map((p) =>
            p.id === planetId ? applyPlanetStatsPatch(p, updates) : p,
          ),
        };
      }),
      dirtySystemIds: new Set(currentState.dirtySystemIds).add(resolvedSystem.id),
      hasPendingChanges: true,
    }));

    const existing = _pendingPlanetAudits.get(planetId);
    const changedFields = Object.keys(updates);
    if (existing) {
      changedFields.forEach((f) => existing.fields.add(f));
    } else {
      _pendingPlanetAudits.set(planetId, {
        systemId: resolvedSystem.id,
        planetName: currentPlanet.name,
        fields: new Set(changedFields),
      });
    }
  },

  addCustomSystem: (system) =>
    runWrite('create system', async (uid) => {
      const placement = useGalaxyUIStore.getState();
      const saved = await insertCustomSystem(system, uid);
      if (!_systemsSnapshot.some((entry) => entry.id === saved.id))
        get().applyRemoteSystemUpsert(saved);
      if (placement.pendingCustomPlanet === useGalaxyUIStore.getState().pendingCustomPlanet)
        placement.setPlacementMode(false);
      auditLog('system_created', 'system', system.id, system.name);
    }),

  removeCustomSystem: (id) => {
    const expected = _systemsSnapshot.find((entry) => entry.id === id);
    return runWrite('delete system', async () => {
      const existing = getSystemsMap(get().systems).get(id);
      if (!existing?.isCustom || _baseSystemsById.has(id)) return;
      if (get().conflicts.some((c) => c.kind === 'system' && c.id === id))
        throw new MapConflictError();
      await deleteSystemFromSupabase(id, expected?.stored?.updatedAt);
      const state = get();
      const dirty = new Set(state.dirtySystemIds);
      dirty.delete(id);
      forgetAudits(id);
      set({
        ...pending(dirty, state.dirtyFleetIds, state.dirtyTimeline),
        conflicts: withoutConflict(state.conflicts, 'system', id),
      });
      get().applyRemoteSystemDelete(id);
      auditLog('system_deleted', 'system', id, existing.name);
    });
  },

  previewCustomSystemPosition: (id, position) => {
    if (!getSystemsMap(get().systems).has(id)) return;

    set((state) => ({
      systems: state.systems.map((s) => (s.id === id ? { ...s, position: position.clone() } : s)),
    }));
  },

  updateCustomSystemPosition: (id, position) => {
    if (!getSystemsMap(get().systems).has(id)) return;

    set((state) => ({
      systems: state.systems.map((s) =>
        s.id === id
          ? { ...s, position: position.clone(), planets: s.planets.map((p) => ({ ...p })) }
          : s,
      ),
      dirtySystemIds: new Set(state.dirtySystemIds).add(id),
      hasPendingChanges: true,
    }));
  },

  updateCustomSystemMarkerSize: (id, markerSize) => {
    if (!getSystemsMap(get().systems).has(id)) return;

    const size = clampMarkerSize(markerSize);
    set((state) => ({
      systems: state.systems.map((s) => (s.id === id ? { ...s, markerSize: size } : s)),
      dirtySystemIds: new Set(state.dirtySystemIds).add(id),
      hasPendingChanges: true,
    }));
  },

  addCustomFleet: (fleet) =>
    runWrite('create fleet', async (uid) => {
      const placement = useGalaxyUIStore.getState();
      const saved = await insertCustomFleet(fleet, uid);
      if (!_fleetsSnapshot.some((entry) => entry.id === saved.id))
        get().applyRemoteFleetUpsert(saved);
      if (placement.pendingCustomFleet === useGalaxyUIStore.getState().pendingCustomFleet)
        placement.setFleetPlacementMode(false);
      auditLog('fleet_created', 'fleet', fleet.id, fleet.name);
    }),

  removeCustomFleet: (id) => {
    const expected = _fleetsSnapshot.find((entry) => entry.id === id);
    return runWrite('delete fleet', async () => {
      const existing = getFleetsMap(get().fleets).get(id);
      if (!existing?.isCustom || _baseFleetsById.has(id)) return;
      if (get().conflicts.some((c) => c.kind === 'fleet' && c.id === id))
        throw new MapConflictError();
      await deleteFleetFromSupabase(id, expected?.stored?.updatedAt);
      const state = get();
      const dirty = new Set(state.dirtyFleetIds);
      dirty.delete(id);
      set({
        ...pending(state.dirtySystemIds, dirty, state.dirtyTimeline),
        conflicts: withoutConflict(state.conflicts, 'fleet', id),
      });
      get().applyRemoteFleetDelete(id);
      auditLog('fleet_deleted', 'fleet', id, existing.name);
    });
  },

  previewCustomFleetPosition: (id, position) => {
    if (!getFleetsMap(get().fleets).has(id)) return;

    set((state) => ({
      fleets: state.fleets.map((f) => (f.id === id ? { ...f, position: position.clone() } : f)),
    }));
  },

  updateCustomFleetPosition: (id, position) => {
    if (!getFleetsMap(get().fleets).has(id)) return;

    set((state) => ({
      fleets: state.fleets.map((f) => (f.id === id ? { ...f, position: position.clone() } : f)),
      dirtyFleetIds: new Set(state.dirtyFleetIds).add(id),
      hasPendingChanges: true,
    }));
  },

  updateFleetMarkerSize: (id, markerSize) => {
    if (!getFleetsMap(get().fleets).has(id)) return;

    const size = clampMarkerSize(markerSize);
    set((state) => ({
      fleets: state.fleets.map((f) => (f.id === id ? { ...f, markerSize: size } : f)),
      dirtyFleetIds: new Set(state.dirtyFleetIds).add(id),
      hasPendingChanges: true,
    }));
  },

  updateFleetStats: (id: string, updates: FleetStatsUpdate) => {
    const existing = getFleetsMap(get().fleets).get(id);
    if (!existing) return;

    set((state) => ({
      fleets: state.fleets.map((f) => (f.id === id ? { ...f, ...updates } : f)),
      dirtyFleetIds: new Set(state.dirtyFleetIds).add(id),
      hasPendingChanges: true,
    }));

    auditLog('fleet_updated', 'fleet', id, updates.name ?? existing.name, {
      fields: Object.keys(updates),
    });
  },

  dirtySystemIds: new Set<string>(),
  dirtyFleetIds: new Set<string>(),
  dirtyTimeline: false,
  hasPendingChanges: false,

  pendingChanges: [],
  canUndo: false,
  undo: () => {},
  revertChange: () => {},
  renameCustomSystem: () => {},

  conflicts: [],
  resolveConflict: (conflict, choice) => {
    const state = get();
    if (state.isWriting || !state.conflicts.includes(conflict)) return;
    const { kind, id } = conflict;
    const conflicts = withoutConflict(state.conflicts, kind, id);
    if (choice === 'local') {
      if (!conflict.deleted) set({ conflicts, writeError: null });
      return;
    }
    const systems = new Set(state.dirtySystemIds);
    const fleets = new Set(state.dirtyFleetIds);
    if (kind === 'system') {
      systems.delete(id);
      forgetAudits(id);
    }
    if (kind === 'fleet') fleets.delete(id);
    set({
      ...pending(systems, fleets, kind !== 'timeline' && state.dirtyTimeline),
      conflicts,
      writeError: null,
    });
    if (kind === 'system') {
      const remote = _systemsSnapshot.find((s) => s.id === id);
      if (remote) get().applyRemoteSystemUpsert(cloneSystem(remote));
      else get().applyRemoteSystemDelete(id);
    } else if (kind === 'fleet') {
      const remote = _fleetsSnapshot.find((f) => f.id === id);
      if (remote) get().applyRemoteFleetUpsert(cloneFleet(remote));
      else get().applyRemoteFleetDelete(id);
    } else set({ currentYear: _yearSnapshot });
  },

  saveAllChanges: async () => {
    const state = get();
    if (state.isWriting || state.isLoading || state.loadError || state.conflicts.length) return;
    const systems = _systemsSnapshot;
    const fleets = _fleetsSnapshot;
    const year = _yearSnapshot;
    const audits = _pendingPlanetAudits;
    _pendingPlanetAudits = new Map();
    await runWrite('save changes', async (uid) => {
      let failed = false;
      let refresh = false;
      async function attempt(kind: MapConflict['kind'], id: string, write: () => Promise<void>) {
        // A realtime change may arrive while signing in or writing an earlier row.
        if (get().conflicts.some((c) => c.kind === kind && c.id === id)) return;
        try {
          await write();
        } catch (error) {
          logger.error('Map write failed', error);
          failed = true;
          if (error instanceof MapConflictError) refresh = true;
        }
      }
      for (const system of state.systems.filter((s) => state.dirtySystemIds.has(s.id))) {
        await attempt('system', system.id, async () => {
          const id = system.id;
          const previous = systems.find((s) => s.id === id);
          const saved = await saveSystem(system, uid, previous);
          const entries = [...audits].filter(([, audit]) => audit.systemId === id);
          if (!entries.length) auditLog('system_moved', 'system', id, system.name);
          for (const [key, audit] of entries) {
            auditLog('planet_stats_updated', 'system', key, audit.planetName, {
              fields: [...audit.fields],
            });
            audits.delete(key);
          }
          const remote = _systemsSnapshot.find((s) => s.id === id);
          // An echo of this write can arrive before its HTTP response.
          if (!sameVersion(remote, previous) && !sameVersion(remote, saved)) return;
          loading?.systems.add(id);
          _systemsSnapshot = mergeById(_systemsSnapshot, [cloneSystem(saved)]);
          const latest = get();
          const dirty = new Set(latest.dirtySystemIds);
          if (getSystemsMap(latest.systems).get(id) === system) dirty.delete(id);
          set({
            ...pending(dirty, latest.dirtyFleetIds, latest.dirtyTimeline),
            conflicts: withoutConflict(latest.conflicts, 'system', id),
            systems: dirty.has(id) ? latest.systems : mergeById(latest.systems, [saved]),
          });
        });
      }
      for (const fleet of state.fleets.filter((f) => state.dirtyFleetIds.has(f.id))) {
        await attempt('fleet', fleet.id, async () => {
          const id = fleet.id;
          const previous = fleets.find((f) => f.id === id);
          const saved = await saveFleet(fleet, uid, previous);
          auditLog('fleet_moved', 'fleet', id, fleet.name);
          const remote = _fleetsSnapshot.find((f) => f.id === id);
          if (!sameVersion(remote, previous) && !sameVersion(remote, saved)) return;
          loading?.fleets.add(id);
          _fleetsSnapshot = mergeById(_fleetsSnapshot, [cloneFleet(saved)]);
          const latest = get();
          const dirty = new Set(latest.dirtyFleetIds);
          if (getFleetsMap(latest.fleets).get(id) === fleet) dirty.delete(id);
          set({
            ...pending(latest.dirtySystemIds, dirty, latest.dirtyTimeline),
            conflicts: withoutConflict(latest.conflicts, 'fleet', id),
            fleets: dirty.has(id) ? latest.fleets : mergeById(latest.fleets, [saved]),
          });
        });
      }
      if (state.dirtyTimeline)
        await attempt('timeline', 'current_year', async () => {
          await updateSetting('current_year', state.currentYear, year, uid);
          auditLog('timeline_changed', 'system', 'current_year', 'Timeline', {
            year: state.currentYear,
          });
          if (_yearSnapshot !== year && _yearSnapshot !== state.currentYear) return;
          if (loading) loading.year = true;
          _yearSnapshot = state.currentYear;
          const latest = get();
          set({
            ...pending(
              latest.dirtySystemIds,
              latest.dirtyFleetIds,
              latest.currentYear !== state.currentYear,
            ),
            conflicts: withoutConflict(latest.conflicts, 'timeline', 'current_year'),
          });
        });
      if (refresh) throw new MapConflictError();
      if (failed)
        set({
          writeError: 'Some changes could not be saved. They remain pending. Try saving again.',
        });
    });
    for (const [key, audit] of audits) {
      const pending = _pendingPlanetAudits.get(key);
      if (!pending) _pendingPlanetAudits.set(key, audit);
      else audit.fields.forEach((field) => pending.fields.add(field));
    }
  },

  discardAllChanges: async () => {
    if (get().isWriting) return;
    for (const conflict of get().conflicts) get().resolveConflict(conflict, 'remote');
    _pendingPlanetAudits.clear();
    set({
      conflicts: [],
      writeError: null,
      systems: cloneSystems(_systemsSnapshot),
      fleets: cloneFleets(_fleetsSnapshot),
      currentYear: _yearSnapshot,
      dirtySystemIds: new Set<string>(),
      dirtyFleetIds: new Set<string>(),
      dirtyTimeline: false,
      hasPendingChanges: false,
    });
  },
}));

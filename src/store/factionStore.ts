import { useGalaxyDataStore } from './galaxyDataStore';
import { useGalaxyUIStore } from './galaxyUIStore';
import { create } from 'zustand';
import type { FactionConfig } from '@/types';
import {
  loadFactions,
  updateFactionInDb,
  upsertFaction,
  deleteFactionFromDb,
  logAction,
  getAuthenticatedUserId,
  IconsNotStoredError,
} from '@/data/supabaseStorage';
import { logger } from '@/utils/logger';
import { withTimeout } from '@/utils/withTimeout';

const DEFAULT_FACTIONS: FactionConfig[] = [
  {
    id: 'galactic_republic',
    label: 'Galactic Republic',
    markerColor: '#FFD700',
    barColor: '#C8AA6E',
    sortOrder: 0,
    isBuiltin: true,
  },
  {
    id: 'sith_empire',
    label: 'Sith Empire',
    markerColor: '#DC143C',
    barColor: '#DC143C',
    sortOrder: 1,
    isBuiltin: true,
  },
  {
    id: 'hutt_cartel',
    label: 'Hutt Cartel',
    markerColor: '#8B9A46',
    barColor: '#8B9A46',
    sortOrder: 2,
    isBuiltin: true,
  },
  {
    id: 'neutral',
    label: 'Neutral',
    markerColor: '#808080',
    barColor: '#808080',
    sortOrder: 3,
    isBuiltin: true,
  },
  {
    id: 'contested',
    label: 'Contested',
    markerColor: '#FF8C00',
    barColor: '#FF8C00',
    sortOrder: 4,
    isBuiltin: true,
  },
];

/** After this long an answer is not coming, though what was sent may still have arrived. */
const ANSWER_MS = 15_000;
const answered = <T>(request: Promise<T>) =>
  withTimeout(request, ANSWER_MS, 'The shared map did not answer in time.');

const FALLBACK_LABEL = 'Unknown';
const FALLBACK_COLOR = '#808080';

interface FactionStore {
  factions: FactionConfig[];
  _map: Map<string, FactionConfig>;
  /** Rejects when the factions could not be loaded, and keeps the ones it had. */
  initializeFactions: () => Promise<void>;
  getFactionLabel: (id: string) => string;
  getFactionMarkerColor: (id: string) => string;
  getFactionBarColor: (id: string) => string;
  getFactionIds: () => string[];
  getFactionById: (id: string) => FactionConfig | undefined;
  /** Resolves to false, with nothing changed, when the faction could not be shared. */
  createFaction: (config: Omit<FactionConfig, 'sortOrder' | 'isBuiltin'>) => Promise<boolean>;
  updateFaction: (id: string, updates: FactionUpdate) => Promise<boolean>;
  /** False while the database has no place for icons. Found out by loading, or by trying. */
  iconsStored: boolean;
  removalError: string | null;
  removingFaction: boolean;
  removeFaction: (id: string) => Promise<boolean>;
}

function buildMap(factions: FactionConfig[]): Map<string, FactionConfig> {
  return new Map(factions.map((f) => [f.id, f]));
}

/** An icon that was refused is worth its own message: trying again does not help. */
function noteFailure(error: unknown) {
  if (error instanceof IconsNotStoredError) useFactionStore.setState({ iconsStored: false });
  logger.error('[factionStore] Failed to share faction:', error);
}

/**
 * Factions are shared straight away, not with the rest of the map's unsaved changes. This resolves
 * to true when there is one with that ID already, which then stays as it is.
 */
async function add(faction: FactionConfig): Promise<boolean> {
  const uid = await getAuthenticatedUserId();
  if (!uid) throw new Error('Could not confirm who is signed in.');
  return answered(upsertFaction(faction, uid));
}

type FactionUpdate = Partial<Pick<FactionConfig, 'label' | 'markerColor' | 'barColor' | 'icon'>>;

const holds = (faction: FactionConfig, parts: FactionUpdate) =>
  Object.entries(parts).every(
    ([key, value]) => (faction[key as keyof FactionUpdate] ?? null) === (value ?? null),
  );

/** Shares only the fields that were changed, and never over a newer version of them. */
async function shareUpdate(before: FactionConfig, updates: FactionUpdate): Promise<boolean> {
  try {
    if (!(await getAuthenticatedUserId())) return false;
    const seen = Object.fromEntries(
      Object.keys(updates).map((key) => [key, before[key as keyof FactionUpdate] ?? null]),
    );
    if (await answered(updateFactionInDb(before.id, updates, seen))) return true;
    // A builtin can be missing from an older database. Anything else was changed or deleted.
    const stored = await answered(loadFactions());
    if (before.isBuiltin && !stored.some((f) => f.id === before.id)) {
      return !(await add({ ...before, ...updates }));
    }
    await useFactionStore.getState().initializeFactions();
    // An earlier attempt may have been stored without its answer getting back.
    const now = useFactionStore.getState().getFactionById(before.id);
    return now !== undefined && holds(now, updates);
  } catch (error) {
    noteFailure(error);
    return false;
  }
}

/** New factions as they were first sent. The answer can get lost after one was stored. */
const firstSent = new Map<string, FactionConfig>();

/**
 * Shares a new faction. If an earlier attempt did arrive, only what was changed here since is
 * shared, because someone else may have changed the rest.
 */
async function shareNew(faction: FactionConfig): Promise<boolean> {
  const { id, label, markerColor, barColor, icon = null } = faction;
  const earlier = firstSent.get(id);
  if (!earlier) firstSent.set(id, faction);
  try {
    if (await add(faction)) {
      if (!earlier) return false;
      const updates = Object.fromEntries(
        Object.entries({ label, markerColor, barColor, icon }).filter(
          ([key, value]) => (earlier[key as keyof FactionUpdate] ?? null) !== value,
        ),
      );
      if (Object.keys(updates).length && !(await shareUpdate(earlier, updates))) return false;
      await answered(useFactionStore.getState().initializeFactions());
    }
    firstSent.delete(id);
    return true;
  } catch (error) {
    noteFailure(error);
    return false;
  }
}

let factionLoad = 0;
export const useFactionStore = create<FactionStore>((set, get) => ({
  factions: DEFAULT_FACTIONS,
  _map: buildMap(DEFAULT_FACTIONS),

  initializeFactions: async () => {
    const request = ++factionLoad;
    const loaded = await loadFactions();
    if (request !== factionLoad) return;
    // Merge: DB rows override defaults for matching IDs, append custom factions
    const dbMap = new Map(loaded.map((f) => [f.id, f]));
    const merged = DEFAULT_FACTIONS.map((d) => dbMap.get(d.id) ?? d);
    for (const f of loaded) {
      if (!merged.find((m) => m.id === f.id)) merged.push(f);
    }
    set({ factions: merged, _map: buildMap(merged) });
    if (loaded.length) set({ iconsStored: loaded.some((f) => f.icon !== undefined) });
    useGalaxyUIStore.getState().syncFactionFilters(merged.map((f) => f.id));
  },

  getFactionLabel: (id: string) => get()._map.get(id)?.label ?? FALLBACK_LABEL,
  getFactionMarkerColor: (id: string) => get()._map.get(id)?.markerColor ?? FALLBACK_COLOR,
  getFactionBarColor: (id: string) => get()._map.get(id)?.barColor ?? FALLBACK_COLOR,
  getFactionIds: () => get().factions.map((f) => f.id),
  getFactionById: (id: string) => get()._map.get(id),

  createFaction: async (config) => {
    const faction: FactionConfig = {
      ...config,
      sortOrder: get().factions.length,
      isBuiltin: false,
    };
    const drop = () => get().factions.filter((f) => f.id !== faction.id);
    const next = [...drop(), faction];
    set({ factions: next, _map: buildMap(next) });
    let shared = await shareNew(faction);
    if (!shared) {
      set({ factions: drop(), _map: buildMap(drop()) });
      // It may have been stored without the answer getting back.
      shared = await answered(get().initializeFactions()).then(
        () => {
          const now = get()._map.get(faction.id);
          const { label, markerColor, barColor, icon } = faction;
          return now !== undefined && holds(now, { label, markerColor, barColor, icon });
        },
        () => false,
      );
    }
    if (shared) {
      logAction('faction_created', 'faction', faction.id, faction.label).catch(() => {});
    }
    return shared;
  },

  updateFaction: async (id, updates) => {
    const before = get()._map.get(id);
    if (!before) return false;
    const faction = { ...before, ...updates };
    const swap = (value: FactionConfig) => {
      const next = get().factions.map((f) => (f.id === id ? value : f));
      set({ factions: next, _map: buildMap(next) });
    };
    swap(faction);
    if (await shareUpdate(before, updates)) {
      logAction('faction_updated', 'faction', id, faction.label, {
        fields: Object.keys(updates),
      }).catch(() => {});
      return true;
    }
    // Someone else's change may have arrived in the meantime. Keep that one.
    if (get()._map.get(id) === faction) swap(before);
    return false;
  },

  iconsStored: true,
  removalError: null,
  removingFaction: false,
  removeFaction: async (id) => {
    const faction = get()._map.get(id);
    if (!faction || faction.isBuiltin || get().removingFaction) return false;
    const map = useGalaxyDataStore.getState();
    if (map.isLoading || map.isWriting || map.loadError) {
      set({ removalError: 'Wait for the shared map to finish loading or saving.' });
      return false;
    }
    if (
      map.systems.some(
        (s) =>
          map.dirtySystemIds.has(s.id) &&
          s.planets.some((p) => p.faction === id || p.factionControl?.[id] !== undefined),
      ) ||
      map.fleets.some((f) => map.dirtyFleetIds.has(f.id) && f.faction === id)
    ) {
      set({ removalError: 'Save or discard pending assignments to this faction first.' });
      return false;
    }
    set({ removingFaction: true, removalError: null });
    try {
      const { systems, fleets } = await answered(deleteFactionFromDb(id));
      ++factionLoad;
      // Realtime may already have delivered this transaction or a later edit.
      map.applyTogether(() => {
        for (const system of systems) {
          const before = map.systems.find((s) => s.id === system.id);
          const current = useGalaxyDataStore.getState().systems.find((s) => s.id === system.id);
          if (current?.stored === before?.stored) map.applyRemoteSystemUpsert(system);
        }
        for (const fleet of fleets) {
          const before = map.fleets.find((f) => f.id === fleet.id);
          const current = useGalaxyDataStore.getState().fleets.find((f) => f.id === fleet.id);
          if (current?.stored === before?.stored) map.applyRemoteFleetUpsert(fleet);
        }
      });
      const next = get().factions.filter((f) => f.id !== id);
      set({ factions: next, _map: buildMap(next) });
      logAction('faction_deleted', 'faction', id, faction.label).catch(() => {});
      return true;
    } catch (error) {
      logger.error('Failed to remove faction', error);
      set({ removalError: 'Could not confirm faction removal. Refresh the map and try again.' });
      return false;
    } finally {
      set({ removingFaction: false });
    }
  },
}));

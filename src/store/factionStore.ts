import { isOutdatedPage, OUTDATED_PAGE, useGalaxyDataStore } from './galaxyDataStore';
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
/** How long to wait before looking again what became of it. */
const LOOK_AGAIN_MS = 5_000;
const answered = <T>(request: Promise<T>) =>
  withTimeout(request, ANSWER_MS, 'The shared map did not answer in time.');

const FALLBACK_LABEL = 'Unknown';
const FALLBACK_COLOR = '#808080';

interface FactionStore {
  factions: FactionConfig[];
  _map: Map<string, FactionConfig>;
  /** Rejects when the factions could not be loaded, and keeps the ones it had. */
  initializeFactions: (signal?: AbortSignal, limitMs?: number) => Promise<void>;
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
  /** Why the last change was not shared, if there is more to say than to try again. */
  failure: string | null;
  /** Factions whose last change got no answer. It is not known yet whether that arrived. */
  checking: string[];
  removeFaction: (id: string) => Promise<boolean>;
}

function buildMap(factions: FactionConfig[]): Map<string, FactionConfig> {
  return new Map(factions.map((f) => [f.id, f]));
}

/** An icon that was refused is worth its own message: trying again does not help. */
function noteFailure(error: unknown) {
  if (error instanceof IconsNotStoredError) useFactionStore.setState({ iconsStored: false });
  if (isOutdatedPage(error)) useFactionStore.setState({ failure: OUTDATED_PAGE });
  logger.error('[factionStore] Failed to share faction:', error);
}

/** Whether the answer was that nothing changed. Without one, it can have arrived all the same. */
const wasRefused = (error: unknown) =>
  error instanceof IconsNotStoredError ||
  (typeof error === 'object' && error !== null && 'code' in error && Boolean(error.code));

/**
 * What is shared of a faction by now. This looks again and again until there is an answer, and
 * whoever changed the faction waits for that, so that nobody changes it again before it is known.
 */
async function findOut(id: string) {
  const { checking } = useFactionStore.getState();
  useFactionStore.setState({ checking: [...checking, id] });
  while (useFactionStore.getState().checking.includes(id)) {
    try {
      const request = ++factionLoad;
      const loaded = await answered(loadFactions());
      if (request === factionLoad) show(loaded);
      useFactionStore.setState((s) => ({ checking: s.checking.filter((other) => other !== id) }));
      return loaded.find((f) => f.id === id);
    } catch {
      await new Promise((again) => setTimeout(again, LOOK_AGAIN_MS));
    }
  }
  throw new Error('Whoever changed it has left.');
}

const underWay = new Set<string>();

/** From the moment a faction is sent until its outcome is known, nothing else is done with it. */
async function alone(id: string, share: () => Promise<boolean>) {
  if (underWay.has(id)) return false;
  underWay.add(id);
  useFactionStore.setState({ failure: null });
  try {
    return await share();
  } catch (error) {
    logger.warn('[factionStore] Gave up on a faction:', error);
    return false;
  } finally {
    underWay.delete(id);
  }
}

type FactionUpdate = Partial<Pick<FactionConfig, 'label' | 'markerColor' | 'barColor' | 'icon'>>;

const holds = (faction: FactionConfig, parts: FactionUpdate) =>
  Object.entries(parts).every(
    ([key, value]) => (faction[key as keyof FactionUpdate] ?? null) === (value ?? null),
  );

/** Shares only the fields that were changed, and never over a newer version of them. */
async function shareUpdate(before: FactionConfig, updates: FactionUpdate): Promise<boolean> {
  const seen = Object.fromEntries(
    Object.keys(updates).map((key) => [key, before[key as keyof FactionUpdate] ?? null]),
  );
  try {
    if (!(await getAuthenticatedUserId())) return false;
    if (await answered(updateFactionInDb(before.id, updates, seen))) return true;
  } catch (error) {
    noteFailure(error);
    if (wasRefused(error)) return false;
  }
  const now = await findOut(before.id);
  // A builtin can be missing from an older database. Anything else was changed or deleted.
  if (!now && before.isBuiltin) return shareNew({ ...before, ...updates });
  return now !== undefined && holds(now, updates);
}

/** New factions as they were first sent. The answer can get lost after one was stored. */
const firstSent = new Map<string, FactionConfig>();

/**
 * Shares a new faction straight away, not with the rest of the map's unsaved changes. If an earlier
 * attempt did arrive, only what was changed here since is shared, because someone else may have
 * changed the rest.
 */
async function shareNew(faction: FactionConfig): Promise<boolean> {
  const { id, label, markerColor, barColor, icon = null } = faction;
  const earlier = firstSent.get(id);
  try {
    const uid = await getAuthenticatedUserId();
    if (!uid) return false;
    if (!earlier) firstSent.set(id, faction);
    const isTaken = await answered(upsertFaction(faction, uid));
    if (isTaken && !earlier) return false;
    if (!isTaken) {
      firstSent.delete(id);
      return true;
    }
  } catch (error) {
    noteFailure(error);
    if (wasRefused(error)) return false;
  }
  if (!(await findOut(id))) return false;
  const first = earlier ?? faction;
  const updates = Object.fromEntries(
    Object.entries({ label, markerColor, barColor, icon }).filter(
      ([key, value]) => (first[key as keyof FactionUpdate] ?? null) !== value,
    ),
  );
  if (Object.keys(updates).length && !(await shareUpdate(first, updates))) return false;
  firstSent.delete(id);
  return true;
}

let factionLoad = 0;

function show(loaded: FactionConfig[]) {
  // Merge: DB rows override defaults for matching IDs, append custom factions
  const dbMap = new Map(loaded.map((f) => [f.id, f]));
  const merged = DEFAULT_FACTIONS.map((d) => dbMap.get(d.id) ?? d);
  for (const f of loaded) {
    if (!merged.find((m) => m.id === f.id)) merged.push(f);
  }
  useFactionStore.setState({ factions: merged, _map: buildMap(merged) });
  if (loaded.length) {
    useFactionStore.setState({ iconsStored: loaded.some((f) => f.icon !== undefined) });
  }
  useGalaxyUIStore.getState().syncFactionFilters(merged.map((f) => f.id));
}

export const useFactionStore = create<FactionStore>((set, get) => ({
  factions: DEFAULT_FACTIONS,
  _map: buildMap(DEFAULT_FACTIONS),

  initializeFactions: async (signal, limitMs) => {
    const request = ++factionLoad;
    const loaded = await loadFactions(signal, limitMs);
    if (request === factionLoad) show(loaded);
  },

  getFactionLabel: (id: string) => get()._map.get(id)?.label ?? FALLBACK_LABEL,
  getFactionMarkerColor: (id: string) => get()._map.get(id)?.markerColor ?? FALLBACK_COLOR,
  getFactionBarColor: (id: string) => get()._map.get(id)?.barColor ?? FALLBACK_COLOR,
  getFactionIds: () => get().factions.map((f) => f.id),
  getFactionById: (id: string) => get()._map.get(id),

  createFaction: (config) =>
    alone(config.id, async () => {
      const faction: FactionConfig = {
        ...config,
        sortOrder: get().factions.length,
        isBuiltin: false,
      };
      const others = () => get().factions.filter((f) => f.id !== faction.id);
      const next = [...others(), faction];
      set({ factions: next, _map: buildMap(next) });
      if (await shareNew(faction)) {
        logAction('faction_created', 'faction', faction.id, faction.label).catch(() => {});
        return true;
      }
      if (get()._map.get(faction.id) === faction) {
        set({ factions: others(), _map: buildMap(others()) });
      }
      return false;
    }),

  updateFaction: (id, updates) =>
    alone(id, async () => {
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
    }),

  iconsStored: true,
  failure: null,
  checking: [],
  removeFaction: (id) =>
    alone(id, async () => {
      const faction = get()._map.get(id);
      if (!faction || faction.isBuiltin) return false;
      const map = useGalaxyDataStore.getState();
      if (map.isLoading || map.isWriting || map.loadError) {
        set({ failure: 'Wait for the shared map to finish loading or saving.' });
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
        set({ failure: 'Save or discard pending assignments to this faction first.' });
        return false;
      }
      const isGone = () => {
        const next = get().factions.filter((f) => f.id !== id);
        set({ factions: next, _map: buildMap(next) });
        logAction('faction_deleted', 'faction', id, faction.label).catch(() => {});
        return true;
      };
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
        return isGone();
      } catch (error) {
        noteFailure(error);
        if (wasRefused(error) || (await findOut(id))) return false;
        // It did arrive. Which planets and fleets it changed is only in the answer that got lost.
        await map.initializeData();
        return isGone();
      }
    }),
}));

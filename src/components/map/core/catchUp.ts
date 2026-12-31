import {
  IDS_AT_ONCE,
  loadCustomFleets,
  loadCustomSystems,
  loadMapRows,
  loadVersions,
} from '@/data/supabaseStorage';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import type { MarkerKind } from './refetch';

/**
 * Brings the planets or fleets up to date after a time without live messages. It asks for the
 * versions of all of them and then only for the rows that are new, which is a small part of a full
 * load. What it finds goes the way of a live message, so unsaved work is treated the same.
 */
export async function catchUpWith(
  kind: MarkerKind,
  {
    signal,
    deleted,
    onDelete,
  }: {
    signal: AbortSignal;
    /** Whether a live message said meanwhile that this one is gone. */
    deleted: (id: string) => boolean;
    onDelete: (id: string) => void;
  },
) {
  const store = useGalaxyDataStore.getState();
  const before = store.versions(kind);
  const now = await loadVersions(kind);
  const changed = [...now].filter(([id, version]) => !store.holdsVersion(kind, id, version));
  let rows;
  if (changed.length === now.size && changed.length > IDS_AT_ONCE) {
    // Paging saves round trips when every row is needed. Ignore additions since the version list.
    const all =
      kind === 'system' ? await loadCustomSystems(signal) : await loadCustomFleets(signal);
    rows = all.filter((row) => now.has(row.id));
  } else {
    rows = await loadMapRows(
      kind,
      changed.map(([id]) => id),
    );
  }
  if (signal.aborted) return;
  store.applyTogether(() => {
    for (const item of rows) {
      if (deleted(item.id)) continue;
      if ('planets' in item) store.applyRemoteSystemUpsert(item);
      else store.applyRemoteFleetUpsert(item);
    }
    const known = store.versions(kind);
    for (const [id, version] of before) {
      // With another version by now, it was made again after the list was read.
      if (!now.has(id) && known.get(id) === version) onDelete(id);
    }
  });
  // A row can be left out because it was deleted since, but also because this account may not see
  // it for a moment. Either way the next try can tell.
  if ([...now].some(([id, version]) => !deleted(id) && !store.holdsVersion(kind, id, version))) {
    throw new Error(`Not every ${kind} that changed has come.`);
  }
}

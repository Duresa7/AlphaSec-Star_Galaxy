import { loadMapRow, loadMapRows } from '@/data/supabaseStorage';
import type { Fleet, StarSystem } from '@/types';
import { logger } from '@/utils/logger';

export type MarkerKind = 'system' | 'fleet';

const RETRY_MS = [1000, 4000, 10_000];

/** Rows being read now. Forgetting an entry drops whatever its read brings back. */
const reads = new Map<string, { again: boolean }>();
const keyOf = (kind: MarkerKind, id: string) => `${kind}:${id}`;

// Keep each request independent and its URL short, even for a large turn of live messages.
const BATCH_SIZE = 50;
type Batch = {
  waiting: Map<string, () => boolean>;
  rows: Promise<Map<string, StarSystem | Fleet>>;
};
const pending = new Map<MarkerKind, Batch>();

async function readTogether(kind: MarkerKind, id: string, dropped: () => boolean) {
  // Longer IDs or ones needing quoting in an IN filter can still use the original equality query.
  if (!/^[\w-]{1,36}$/.test(id)) return loadMapRow(kind, id);

  let batch = pending.get(kind);
  if (!batch || batch.waiting.size === BATCH_SIZE) {
    const waiting = new Map<string, () => boolean>();
    // Let the rest of this turn join without waiting for another timer.
    const rows = Promise.resolve().then(async () => {
      if (pending.get(kind)?.waiting === waiting) pending.delete(kind);
      const ids = [...waiting].filter(([, cancelled]) => !cancelled()).map(([id]) => id);
      const items = ids.length > 1 ? await loadMapRows(kind, ids) : [];
      return new Map(items.map((item) => [item.id, item]));
    });
    batch = { waiting, rows };
    pending.set(kind, batch);
  }
  batch.waiting.set(id, dropped);
  const rows = await batch.rows;
  if (dropped()) return null;
  // For a singleton or a missing result, only the single-row reader verifies access before
  // treating an empty answer as a deletion.
  return rows.get(id) ?? loadMapRow(kind, id);
}

/**
 * Reads one row of the shared map. Asking again during a read makes for one more read after it,
 * however often that happens, because the first may have missed the later changes.
 */
export async function refetch(
  kind: MarkerKind,
  id: string,
  {
    onRow,
    onFailure,
  }: {
    /** Null when the row is no longer there. */
    onRow: (item: StarSystem | Fleet | null) => void;
    onFailure: (error: unknown) => void;
  },
) {
  const key = keyOf(kind, id);
  const running = reads.get(key);
  if (running) {
    running.again = true;
    return;
  }
  const read = { again: true };
  reads.set(key, read);
  const dropped = () => reads.get(key) !== read;
  let failures = 0;
  while (read.again) {
    read.again = false;
    try {
      const item = await readTogether(kind, id, dropped);
      if (dropped()) return;
      failures = 0;
      onRow(item);
    } catch (error) {
      if (dropped()) return;
      if (failures === RETRY_MS.length) {
        reads.delete(key);
        onFailure(error);
        return;
      }
      logger.warn(`Could not read ${key}, trying again.`, error);
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS[failures++]));
      if (dropped()) return;
      read.again = true;
    }
  }
  reads.delete(key);
}

/** Drops the read of one row, or of all of them. */
export function stopFetching(kind?: MarkerKind, id?: string) {
  if (kind && id) reads.delete(keyOf(kind, id));
  else reads.clear();
}

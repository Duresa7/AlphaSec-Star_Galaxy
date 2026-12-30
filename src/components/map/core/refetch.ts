import { loadMapRow } from '@/data/supabaseStorage';
import type { Fleet, StarSystem } from '@/types';
import { logger } from '@/utils/logger';

export type MarkerKind = 'system' | 'fleet';

const RETRY_MS = [1000, 4000, 10_000];

/** Rows being read now. Forgetting an entry drops whatever its read brings back. */
const reads = new Map<string, { again: boolean }>();
const keyOf = (kind: MarkerKind, id: string) => `${kind}:${id}`;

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
      const item = await loadMapRow(kind, id);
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

import { loadMapRow, loadMapRows, tryMapRows } from '@/data/supabaseStorage';
import type { Fleet, StarSystem } from '@/types';
import { withTimeout } from '@/utils/withTimeout';
import type { MarkerKind } from './refetch';

type Item = StarSystem | Fleet;

/** The address of a request can hold only so many IDs. */
const ROWS_AT_ONCE = 50;
/** As long as a lost request waits before it is sent again. What answers later still counts. */
const LATE_MS = 1000;
/** Long enough for the client to send a lost request three more times. */
const SILENT_MS = 20_000;

interface Row {
  id: string;
  /** Whether it is still wanted and nothing has brought it yet. */
  isOpen: () => boolean;
  take: (item: Item | null | Promise<Item | null>) => void;
  fail: (error: unknown) => void;
}

/** What was asked for in this turn and has not been sent yet. */
const gathering = new Map<MarkerKind, Row[]>();

/**
 * Reads one row, in one request with the others that are asked for in the same turn. Null when it
 * is no longer there, which only a read of that row alone decides, because that checks the rights.
 */
export function readTogether(kind: MarkerKind, id: string, isDropped: () => boolean) {
  // A longer ID, or one that needs quoting in a list, is read by itself.
  if (!/^[\w-]{1,36}$/.test(id)) return loadMapRow(kind, id);
  return new Promise<Item | null>((resolve, reject) => {
    let isSettled = false;
    const row: Row = {
      id,
      isOpen: () => !isSettled && !isDropped(),
      take: (item) => {
        isSettled = true;
        resolve(item);
      },
      fail: (error) => {
        isSettled = true;
        reject(error);
      },
    };
    const others = gathering.get(kind);
    if (others && others.length < ROWS_AT_ONCE) return void others.push(row);
    const rows = [row];
    gathering.set(kind, rows);
    queueMicrotask(() => {
      if (gathering.get(kind) === rows) gathering.delete(kind);
      void readRows(
        kind,
        rows.filter(({ isOpen }) => isOpen()),
      );
    });
  });
}

/**
 * One request for all of them. When it fails or is late, smaller ones follow at once, so that
 * neither a lost request nor one bad row holds up the rest.
 */
async function readRows(kind: MarkerKind, rows: Row[]) {
  const readAlone = ({ id, take, fail }: Row) => loadMapRow(kind, id).then(take, fail);
  if (rows.length < 2) return rows.forEach(readAlone);

  const open = () => rows.filter(({ isOpen }) => isOpen());
  const deliver = (asked: Row[], items: Item[]) => {
    const found = new Map(items.map((item) => [item.id, item]));
    for (const { id, isOpen, take } of asked) {
      if (isOpen()) take(found.get(id) ?? loadMapRow(kind, id));
    }
  };
  const finished = new AbortController();
  const answersInTime = (asked: Row[]) => {
    const ids = asked.map(({ id }) => id);
    const answer = tryMapRows(kind, ids, finished.signal).then((items) => deliver(asked, items));
    return withTimeout(answer, LATE_MS, 'late').then(
      () => true,
      () => false,
    );
  };

  if (await answersInTime(rows)) return;
  const size = Math.round(Math.sqrt(rows.length));
  const parts = chunks(open(), size);
  const answered = await Promise.all(parts.map(answersInTime));
  const left = open();
  if (answered.includes(true)) await Promise.all(left.map(readAlone));
  else if (left.length) {
    // The server is in trouble or far away, so it is asked only once more, with all the patience.
    const ids = left.map(({ id }) => id);
    const answer = loadMapRows(kind, ids).then(
      (items) => deliver(left, items),
      (error) => left.forEach(({ fail }) => fail(error)),
    );
    // Not even that may leave all of them out of date when it never gets an answer.
    await withTimeout(answer, SILENT_MS, 'silent').catch(() => Promise.all(open().map(readAlone)));
  }
  // Nobody waits any more for what is still under way.
  finished.abort();
}

const chunks = <T>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );

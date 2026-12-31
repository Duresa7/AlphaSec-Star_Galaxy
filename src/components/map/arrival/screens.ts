import { PICTURES, type Picture } from './pictures';

/** What people can see while the map loads. A plain one is for coming back from another page. */
export type Screen =
  | { kind: 'hyperspace' }
  | { kind: 'holotable' }
  | { kind: 'ships'; picture: Picture }
  | { kind: 'plain' };

type Festive = Exclude<Screen['kind'], 'plain'>;
const FESTIVE: Festive[] = ['hyperspace', 'holotable', 'ships'];
const LAST_KEY = 'map_loading_last';

interface Last {
  kind?: string;
  picture?: string;
}

function readLast(): Last {
  try {
    const last: unknown = JSON.parse(window.localStorage.getItem(LAST_KEY) ?? 'null');
    return last && typeof last === 'object' ? last : {};
  } catch {
    return {};
  }
}

function writeLast(last: Last) {
  try {
    window.localStorage.setItem(LAST_KEY, JSON.stringify(last));
  } catch {
    // Private windows can refuse storage. Then the same one may come twice.
  }
}

const oneOf = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];

/** Some things are drawn by a worker, and move too much for anyone who asked for less of that. */
export const canDraw = () =>
  typeof Worker !== 'undefined' &&
  typeof HTMLCanvasElement.prototype.transferControlToOffscreen === 'function' &&
  !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function shipsScreen(): Screen {
  const last = readLast();
  const picture = oneOf(PICTURES.filter(({ name }) => name !== last.picture));
  writeLast({ kind: 'ships', picture: picture.name });
  return { kind: 'ships', picture };
}

let ready: Screen | undefined;

function choose(): Screen {
  const last = readLast();
  const kind = canDraw() ? oneOf(FESTIVE.filter((k) => k !== last.kind)) : 'ships';
  if (kind === 'ships') return shipsScreen();
  writeLast({ ...last, kind });
  return { kind };
}

/** Any of them, but never the same one twice in a row. */
export function nextScreen(festive: boolean): Screen {
  if (!festive) return { kind: 'plain' };
  const next = ready ?? choose();
  ready = undefined;
  return next;
}

/** Chooses ahead, while someone reaches for the link to the map, so that its pictures are there. */
export function prepareScreen() {
  ready ??= choose();
  if (ready.kind !== 'ships') return;
  for (const src of Object.values(ready.picture.layers)) new Image().src = src;
}

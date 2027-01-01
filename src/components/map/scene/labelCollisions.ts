import type { ScreenSpot } from './markers';

export type Box = [x: number, y: number, w: number, h: number];

/** Room for most names, so that one seldom reaches past the cell after its first. */
const CELL_WIDTH = 160;
const CELL_HEIGHT = 48;
/** Free space around a name. */
const GAP = 3;

/**
 * Finds what is near a box without going through everything on the screen.
 *
 * A cell also holds what is in the next column and row. A box that reaches no further needs only
 * the cell it starts in, where each item is once and in the order it was added. That order matters:
 * radii added up in another one can differ in the last digit and move a name to another side. A
 * larger box goes through everything.
 */
function grid<T>(width: number, height: number) {
  const lastColumn = Math.ceil(width / CELL_WIDTH);
  const lastRow = Math.ceil(height / CELL_HEIGHT);
  // What is off the screen counts as being in the outermost cells, as it can still reach in.
  const column = (x: number) => Math.max(0, Math.min(lastColumn, Math.floor(x / CELL_WIDTH)));
  const row = (y: number) => Math.max(0, Math.min(lastRow, Math.floor(y / CELL_HEIGHT)));
  const rows = Array.from({ length: lastRow + 1 }, () =>
    Array.from({ length: lastColumn + 1 }, (): T[] => []),
  );
  const all: T[] = [];
  return {
    add(item: T, left: number, top: number, right: number, bottom: number) {
      all.push(item);
      const [endColumn, endRow] = [column(right), row(bottom)];
      for (let r = Math.max(0, row(top) - 1); r <= endRow; r++) {
        for (let c = Math.max(0, column(left) - 1); c <= endColumn; c++) rows[r][c].push(item);
      }
    },
    near(left: number, top: number, right: number, bottom: number) {
      const [c, r] = [column(left), row(top)];
      return column(right) <= c + 1 && row(bottom) <= r + 1 ? rows[r][c] : all;
    },
  };
}

/** What names must keep clear of. Good for one sort, as markers move between two of them. */
export function labelCollisions(
  spots: ReadonlyMap<string, ScreenSpot>,
  width: number,
  height: number,
) {
  const markers = grid<[string, ScreenSpot]>(width, height);
  const taken = grid<Box>(width, height);
  for (const entry of spots) {
    const { x, y, r } = entry[1];
    markers.add(entry, x - r, y - r, x + r, y + r);
  }

  return {
    take(box: Box) {
      const [x, y, w, h] = box;
      taken.add(box, x, y, x + w + GAP, y + h + GAP);
    },
    /** Whether a name here would touch one that has its place. One that stays put may be closer. */
    clashes(x: number, y: number, w: number, h: number, keeping: boolean) {
      const pad = keeping ? -2 : GAP;
      return taken
        .near(x, y, x + w + GAP, y + h + GAP)
        .some(
          ([tx, ty, tw, th]) =>
            x < tx + tw + pad && x + w + pad > tx && y < ty + th + pad && y + h + pad > ty,
        );
    },
    /** How much of other markers a name here would hide, as the sum of their radii. */
    hiddenRadius(id: string, x: number, y: number, w: number, h: number, keeping: boolean) {
      const slack = keeping ? 5 : 0;
      let hides = 0;
      for (const [other, o] of markers.near(x, y, x + w, y + h)) {
        const covered =
          other !== id &&
          o.x + o.r - slack > x &&
          o.x - o.r + slack < x + w &&
          o.y + o.r - slack > y &&
          o.y - o.r + slack < y + h;
        if (covered) hides += o.r;
      }
      return hides;
    },
  };
}

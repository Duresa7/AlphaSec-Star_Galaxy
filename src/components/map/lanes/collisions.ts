/** How close to a name on the map the name of a lane may come, in pixels. */
const CLEAR = 9;
/** Close by a planet has a ring around it, this much wider than the planet itself. */
const RINGED = 1.5;
const CELL = 32;

type Blocks = (x: number, y: number) => boolean;

/** Built for one placement. Each letter only checks things that reach its cell. */
export function laneNameGrid(
  width: number,
  height: number,
  boxes: Iterable<{ x: number; y: number; w: number; h: number }>,
  spots: Iterable<{ x: number; y: number; r: number }>,
) {
  const columns = Math.ceil(width / CELL);
  const rows = Math.ceil(height / CELL);
  const cells: Blocks[][] = [];
  const cell = (px: number) => Math.floor(px / CELL);
  function cover(left: number, top: number, right: number, bottom: number, blocks: Blocks) {
    const lastX = Math.min(columns - 1, cell(right));
    const lastY = Math.min(rows - 1, cell(bottom));
    for (let j = Math.max(0, cell(top)); j <= lastY; j++) {
      for (let i = Math.max(0, cell(left)); i <= lastX; i++) {
        (cells[j * columns + i] ??= []).push(blocks);
      }
    }
  }
  function circle(x: number, y: number, r: number) {
    cover(x - r, y - r, x + r, y + r, (px, py) => Math.hypot(x - px, y - py) < r);
  }

  for (const { x, y, w, h } of boxes) {
    const half = w / 2 + CLEAR;
    const top = y - CLEAR;
    const bottom = y + h + CLEAR;
    cover(
      x - half,
      top,
      x + half,
      bottom,
      (px, py) => Math.abs(px - x) < half && py > top && py < bottom,
    );
  }
  for (const { x, y, r } of spots) {
    if (x > -r && x < width + r && y > -r && y < height + r) circle(x, y, r * RINGED + CLEAR);
  }

  return {
    free({ x, y }: { x: number; y: number }) {
      return (
        x > 0 &&
        x < width &&
        y > 0 &&
        y < height &&
        !cells[cell(y) * columns + cell(x)]?.some((blocks) => blocks(x, y))
      );
    },
    take({ x, y }: { x: number; y: number }) {
      circle(x, y, CLEAR * 2);
    },
  };
}

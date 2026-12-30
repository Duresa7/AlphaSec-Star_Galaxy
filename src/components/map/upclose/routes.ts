import type { Spot } from './targets';

export interface Point {
  x: number;
  y: number;
}

/** Where a line leaves a panel, and whether it does so to the left or upwards. */
export interface Exit extends Point {
  up: boolean;
}

export interface Route {
  /** Which of the ways it is, to tell whether the next look finds the same one. */
  way: string;
  points: Point[];
  cost: number;
}

/** Between a ship and its brackets. */
export const AROUND = 8;
const STUB = 26;
/** How far a line that goes round everything stays away from it. */
const CLEAR = 26;
/** Running over another ship is worth this many times the length as a detour. */
const CROSSING = 14;
const OVER_ITSELF = 5;
const DETOUR = 45;
/** How far along its panel a line may go before it sets off, to slip between two ships. */
const ASIDE = [40, 80, 130, 190, 260];
/** What is drawn of a ship is smaller than the box around it. */
const SLIM = 0.05;

/** How much of a line from `a` to `b` lies over a box. */
export function overlap(a: Point, b: Point, box: Spot, slim = SLIM) {
  const [w, h] = [(box.right - box.left) * slim, (box.bottom - box.top) * slim];
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  let [enter, leave] = [0, 1];
  for (const [from, by, least, most] of [
    [a.x, dx, box.left + w, box.right - w],
    [a.y, dy, box.top + h, box.bottom - h],
  ]) {
    if (by === 0) {
      if (from <= least || from >= most) return 0;
      continue;
    }
    const [first, second] = [(least - from) / by, (most - from) / by].sort((p, q) => p - q);
    enter = Math.max(enter, first);
    leave = Math.min(leave, second);
  }
  return Math.max(0, leave - enter) * Math.hypot(dx, dy);
}

/** Places on the brackets around a ship where a line can end. */
function endings({ left, right, top, bottom, flat }: Spot): Array<[string, Point]> {
  if (flat) return [['on', { x: left, y: top }]];
  const [l, r, t, b] = [left - AROUND, right + AROUND, top - AROUND, bottom + AROUND];
  const [x, y] = [(l + r) / 2, (t + b) / 2];
  return [
    ['top', { x: x + (r - x) * 0.4, y: t }],
    ['right', { x: r, y }],
    ['corner', { x: r, y: t }],
    ['low', { x: r, y: b }],
    ['bottom', { x, y: b }],
    ['left', { x: l, y: b }],
    ['back', { x: l, y: t }],
  ];
}

/**
 * The best way from a panel to what it speaks of. Straight there where that is free. Where it would
 * run over another ship, around them all. Null when none of it can be seen.
 */
export function routeTo(
  key: string,
  spots: Spot[],
  exit: Exit,
  { width, height }: { width: number; height: number },
  /** The way it goes now. It keeps to that until another one is clearly better. */
  now: string | null,
): Route | null {
  const all = spots.filter((s) => Number.isFinite(s.left) && s.right > 0 && s.left < width);
  const kind = all.filter((s) => s.key === key && s.top < height);
  const first = kind.filter((s) => s.first);
  const goals = first.length ? first : kind;
  if (!goals.length) return null;
  const solid = all.filter((s) => !s.flat);
  const stub = exit.up ? { x: exit.x, y: exit.y - STUB } : { x: exit.x - STUB, y: exit.y };
  const lanes: Array<[string, Point | null]> = [['straight', null]];
  if (solid.length) {
    const [least, most] = [Math.min, Math.max];
    for (const by of ASIDE.flatMap((n) => [-n, n])) {
      const corner = exit.up ? { x: stub.x + by, y: stub.y } : { x: stub.x, y: stub.y + by };
      lanes.push([`aside ${by}`, corner]);
    }
    if (exit.up) {
      lanes.push(['left', { x: least(...solid.map((s) => s.left)) - CLEAR, y: stub.y }]);
      lanes.push(['right', { x: most(...solid.map((s) => s.right)) + CLEAR, y: stub.y }]);
    } else {
      lanes.push(['over', { x: stub.x, y: least(...solid.map((s) => s.top)) - CLEAR }]);
      lanes.push(['under', { x: stub.x, y: most(...solid.map((s) => s.bottom)) + CLEAR }]);
    }
  }
  let best: Route | null = null;
  let kept: Route | null = null;
  goals.forEach((goal, i) => {
    for (const [lane, corner] of lanes) {
      if (corner && (corner.x < 4 || corner.x > width - 4 || corner.y < 4 || corner.y > height)) {
        continue;
      }
      for (const [side, end] of endings(goal)) {
        if (end.x < 4 || end.x > width - 4 || end.y < 4 || end.y > height - 4) continue;
        // Once round the others it comes in slanting, or squarely from the side it is on.
        const square = corner && (exit.up ? { x: corner.x, y: end.y } : { x: end.x, y: corner.y });
        for (const turns of corner && square ? [[corner], [corner, square]] : [[]]) {
          const way = `${i} ${lane} ${side} ${turns.length}`;
          const points = [exit, stub, ...turns, end];
          let cost = turns.length * DETOUR;
          // Not worth finishing once it is longer than the best, unless it is the way it goes now.
          for (let p = 1; p < points.length; p++) {
            if (best && cost > best.cost && way !== now) break;
            const [a, b] = [points[p - 1], points[p]];
            cost += Math.hypot(b.x - a.x, b.y - a.y);
            for (const box of solid) {
              const own = box === goal;
              cost += overlap(a, b, box, own ? 0 : SLIM) * (own ? OVER_ITSELF : CROSSING);
            }
          }
          const route = { way, points, cost };
          if (!best || cost < best.cost) best = route;
          if (route.way === now) kept = route;
        }
      }
    }
  });
  const [found, same] = [best as Route | null, kept as Route | null];
  return found && same && same.cost < found.cost * 1.2 + 30 ? same : found;
}

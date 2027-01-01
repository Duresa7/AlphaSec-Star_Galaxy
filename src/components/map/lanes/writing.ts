import type { LanePoint, Way } from './chart';

/** Where the name of a lane goes, and the line it is written along. */

/** A name is never written along a sharper bend than this, in radians. */
const SHARPEST = 0.95;
/** How far each spot of a lane is evened out with its neighbours, in map units. */
const EVENED = 5;

export interface SoftPoint extends LanePoint {
  /** How far the line for writing is from the lane itself here, in map units. */
  strays: number;
}

export interface SoftWay extends Way {
  points: SoftPoint[];
}

/** The same way without its sharp turns, for writing along. */
export function soften({ points, total }: Way): SoftWay {
  const count = Math.max(4, Math.round(total));
  let k = 0;
  const even = Array.from({ length: count + 1 }, (_, i) => {
    const along = (i / count) * total;
    while (k < points.length - 2 && points[k + 1].along < along) k++;
    const [a, b] = [points[k], points[k + 1]];
    const f = (along - a.along) / (b.along - a.along || 1);
    return { along, x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f };
  });
  let way = even;
  for (let round = 0; round < 2; round++) {
    way = way.map((p, i) => {
      const reach = Math.min(EVENED, i, count - i);
      const near = way.slice(i - reach, i + reach + 1);
      const middle = (axis: 'x' | 'z') => near.reduce((sum, q) => sum + q[axis], 0) / near.length;
      return { ...p, x: middle('x'), z: middle('z') };
    });
  }
  return {
    total,
    points: way.map((p, i) => {
      const [a, b] = [way[Math.max(0, i - 1)], way[Math.min(count, i + 1)]];
      const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const strays = Math.hypot(p.x - even[i].x, p.z - even[i].z);
      return { ...p, strays, tx: (b.x - a.x) / length, tz: (b.z - a.z) / length };
    }),
  };
}

/** The spot this far along. The points of a soft way are evenly spaced. */
function spotAt({ points, total }: SoftWay, along: number): SoftPoint {
  const place = Math.min(1, Math.max(0, along / total)) * (points.length - 1);
  const i = Math.min(points.length - 2, Math.floor(place));
  const [a, b, f] = [points[i], points[i + 1], place - i];
  const mix = (from: number, to: number) => from + (to - from) * f;
  return {
    along,
    x: mix(a.x, b.x),
    z: mix(a.z, b.z),
    tx: mix(a.tx, b.tx),
    tz: mix(a.tz, b.tz),
    strays: mix(a.strays, b.strays),
  };
}

/** How many places along a lane are tried for its name. */
const TRIED = 24;

export interface Stretch {
  /** How far along the lane its middle is. */
  at: number;
  points: SoftPoint[];
}

type Sample = Stretch & { bend: number };

// Ways never change once made, so these follow from the size alone. Which of them are free does
// not, and is asked every time. Only the latest size is kept, as a zoom goes through many.
const samples = new WeakMap<SoftWay, { length: number; steps: number; choices: Sample[] }>();

/**
 * A stretch of the lane to write its name on: where it already is if that is still free, and
 * otherwise the straightest one that is.
 */
export function findStretch(
  way: SoftWay,
  length: number,
  free: (points: SoftPoint[]) => boolean,
  now: number | null,
  /** Into how many steps it is divided to see whether it is free. */
  steps = 8,
): Stretch | null {
  const half = length / 2;
  const room = way.total - length;
  if (room < 0) return null;
  const at = (middle: number): Sample => {
    const points = Array.from({ length: steps + 1 }, (_, i) =>
      spotAt(way, middle - half + (length * i) / steps),
    );
    const center = spotAt(way, middle);
    const bend = Math.max(
      ...points.map((p) =>
        Math.acos(Math.max(-1, Math.min(1, p.tx * center.tx + p.tz * center.tz))),
      ),
    );
    return { at: middle, points, bend };
  };
  const fits = (s: Sample) => s.bend <= SHARPEST && free(s.points);
  if (now !== null && now >= half && now <= way.total - half) {
    const same = at(now);
    if (fits(same)) return same;
  }
  let cached = samples.get(way);
  if (!cached || cached.length !== length || cached.steps !== steps) {
    const choices = Array.from({ length: TRIED + 1 }, (_, i) => at(half + (room * i) / TRIED));
    cached = { length, steps, choices };
    samples.set(way, cached);
  }
  let best: Sample | null = null;
  for (const next of cached.choices) {
    if ((!best || next.bend < best.bend) && fits(next)) best = next;
  }
  return best;
}

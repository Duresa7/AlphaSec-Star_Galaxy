import { isGreat } from '@/config/majorPlaces';
import type { Marker } from './markers';

/** How far apart lesser names have to be with the whole galaxy in view, in pixels. */
const APART = 125;
/** A place with nothing around it needs only this share of that. */
const ALONE = 0.5;
/** Shares of the way out to the whole galaxy between which lesser names come and go. */
const [ALL_NAMED, FEWEST] = [0.42, 0.92];
/** What has a name keeps it a little longer, so that names do not flicker. */
const KEEPS = 0.9;

/** 0 where every place may have its name, 1 with the whole galaxy in view. */
export const farOut = (height: number, whole: number) =>
  Math.min(1, Math.max(0, (height / whole - ALL_NAMED) / (FEWEST - ALL_NAMED)));

export interface Ranking {
  /** Who is named first where there is no room for all. */
  ordered: Marker[];
  /** How much room each has to itself, in map units. Endless for a major place. */
  room: Map<string, number>;
}

interface Point {
  marker: Marker;
  rank: number;
}

type Tree = { first: number } & (
  { points: Point[] } | { axis: 'x' | 'z'; split: number; left: Tree; right: Tree }
);

const byX = (a: Point, b: Point) => a.marker.x - b.marker.x;
const byZ = (a: Point, b: Point) => a.marker.z - b.marker.z;

/** A balanced k-d tree. Split the longer side, even for a line of markers. */
function indexPlaces(points: Point[]): Tree {
  if (points.length <= 8) return { first: 0, points };
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const { marker } of points) {
    const { x, z } = marker;
    // A non-finite coordinate defeats spatial pruning. Keep the original full scan.
    if (!Number.isFinite(x) || !Number.isFinite(z)) return { first: 0, points };
    minX = Math.min(minX, x);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxZ = Math.max(maxZ, z);
  }
  const axis = maxX - minX >= maxZ - minZ ? 'x' : 'z';
  points.sort(axis === 'x' ? byX : byZ);
  const mid = Math.floor(points.length / 2);
  return {
    first: 0,
    axis,
    split: points[mid].marker[axis],
    left: indexPlaces(points.slice(0, mid)),
    right: indexPlaces(points.slice(mid)),
  };
}

/** After sorting, each branch knows the earliest name it contains. */
function setFirst(tree: Tree): number {
  tree.first =
    'points' in tree
      ? tree.points.reduce((first, p) => Math.min(first, p.rank), Infinity)
      : Math.min(setFirst(tree.left), setFirst(tree.right));
  return tree.first;
}

function nearest(of: Marker, tree: Tree, before = Infinity, best = Infinity): number {
  if (tree.first >= before) return best;
  if ('points' in tree) {
    for (const { marker, rank } of tree.points) {
      if (rank < before && marker !== of) {
        best = Math.min(best, Math.hypot(marker.x - of.x, marker.z - of.z));
      }
    }
    return best;
  }
  // Nothing across the split can be closer than the split itself.
  const delta = of[tree.axis] - tree.split;
  best = nearest(of, delta < 0 ? tree.left : tree.right, before, best);
  if (Math.abs(delta) >= best) return best;
  return nearest(of, delta < 0 ? tree.right : tree.left, before, best);
}

/** Major places first, then the ones that stand alone, which nobody could mistake. */
export function rankNames(markers: Marker[]): Ranking {
  // Everyone is eligible for the first pass. Assign ranks only after isolation is known.
  const points = markers.map((marker) => ({ marker, rank: 0 }));
  const tree = indexPlaces([...points]);
  const alone = new Map(markers.map((m) => [m.id, nearest(m, tree)]));
  const order = (a: Marker, b: Marker) =>
    b.standing - a.standing ||
    Number(b.kind === 'system') - Number(a.kind === 'system') ||
    b.weight - a.weight ||
    alone.get(b.id)! - alone.get(a.id)! ||
    a.id.localeCompare(b.id);
  points.sort((a, b) => order(a.marker, b.marker));
  const ordered = points.map((point, i) => {
    point.rank = i;
    return point.marker;
  });
  setFirst(tree);
  const room = new Map(
    ordered.map((m, i) => {
      if (m.standing) return [m.id, Infinity];
      const fromBetter = nearest(m, tree, i);
      const own = m.kind === 'system' ? alone.get(m.id)! / ALONE : 0;
      return [m.id, Math.max(fromBetter, own)];
    }),
  );
  return { ordered, room };
}

/** Whether a place is named this far out. `unit` is how much of the map one pixel covers. */
export const hasRoom = (room: number, far: number, unit: number, named: boolean) =>
  room / unit >= APART * far * (named ? KEEPS : 1);

/** Named even where that hides part of another marker. */
export const comesFirst = (marker: Marker) => isGreat(marker.standing);

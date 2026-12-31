import * as THREE from 'three';
import type { StarSystem } from '@/types';
import { markerFaction } from '../scene/markers';

/** Turns the hyperlanes written on planets into lines on the map. */

export interface Stop {
  id: string;
  name: string;
  x: number;
  z: number;
}

/** A spot on a lane: how far along it is, and which way the lane runs there. */
export interface LanePoint {
  x: number;
  z: number;
  along: number;
  tx: number;
  tz: number;
}

export interface Way {
  points: LanePoint[];
  total: number;
}

export interface Lane extends Way {
  name: string;
  stops: Stop[];
  /** 2 for a main road, 1 for a side road, 0 for a track between two planets. */
  rank: 0 | 1 | 2;
}

/** Words that people wrote where a lane belongs. */
const NOT_A_LANE =
  /^(n\/?a|classified|none|unknown|savannahs|dense forests|great canyons|swamps)$/i;

/** The same lane, written in several ways. */
const SAME = new Map([
  ['manda merchant route', 'Manda Merchant Run'],
  ['coruscant dantooine hyperlane', 'Coruscant-Dantooine Hyperlane'],
  ['nace bhelfia', 'Nache Bhelfia'],
  ['pabel sleheyron', 'Pabol Sleheyron'],
  ['vaagari corridor', 'Vagaari Corridor'],
  ['mandalorian route', 'Mandalorian Road'],
  ["nanth'ri route", "Nanth'ri Trade Route"],
  ['spurs of celanon', 'Celanon Spur'],
  ['great kashyyyk branch', 'Kashyyyk Branch'],
]);

/** The name of a lane as everyone should read it, or null for what is no lane. */
export function laneName(written: string): string | null {
  const name = written
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/\.\s*$/, '')
    .trim();
  if (!name || NOT_A_LANE.test(name)) return null;
  const known = name.toLowerCase().replace(/[–-]/g, ' ');
  return SAME.get(known) ?? name;
}

const between = (a: Stop, b: Stop) => Math.hypot(a.x - b.x, a.z - b.z);
const lengthOf = (path: Stop[]) =>
  path.slice(1).reduce((sum, stop, i) => sum + between(path[i], stop), 0);

/** Takes the crossings out of a path, by turning a part of it around for as long as that helps. */
function straighten(path: Stop[]) {
  for (let better = true; better;) {
    better = false;
    for (let i = 0; i < path.length - 1; i++) {
      for (let j = i + 1; j < path.length; j++) {
        const [before, after] = [path[i - 1], path[j + 1]];
        const now = (before ? between(before, path[i]) : 0) + (after ? between(path[j], after) : 0);
        const then =
          (before ? between(before, path[j]) : 0) + (after ? between(path[i], after) : 0);
        if (then >= now - 1e-6) continue;
        path.splice(i, j - i + 1, ...path.slice(i, j + 1).reverse());
        better = true;
      }
    }
  }
  return path;
}

/** The shortest way found past all stops, from one end of the lane to the other. */
export function inOrder(stops: Stop[]): Stop[] {
  let best = stops;
  let least = Infinity;
  for (const first of stops) {
    const left = stops.filter((stop) => stop !== first);
    const path = [first];
    while (left.length) {
      const at = path[path.length - 1];
      let near = 0;
      for (let i = 1; i < left.length; i++) {
        if (between(left[i], at) < between(left[near], at)) near = i;
      }
      path.push(...left.splice(near, 1));
    }
    const length = lengthOf(straighten(path));
    if (length < least - 1e-6) [best, least] = [path, length];
  }
  return best;
}

/** How far out of its way a lane may go for one planet. */
const DETOUR = 45;
/** With fewer stops than this there is no telling which of them is the odd one. */
const FEW = 5;

/** Leaves out a planet that takes the lane far out of its way, most likely a slip of the pen. */
function withoutDetours(stops: Stop[]): Stop[] {
  let path = inOrder(stops);
  while (path.length >= FEW) {
    let worst: Stop | null = null;
    let most = DETOUR;
    path.forEach((stop, i) => {
      const [a, b] = [path[i - 1], path[i + 1]];
      const extra =
        a && b
          ? between(a, stop) + between(stop, b) - between(a, b)
          : between(a ?? b, stop) - DETOUR;
      if (extra > most) [worst, most] = [stop, extra];
    });
    if (!worst) break;
    path = inOrder(path.filter((stop) => stop !== worst));
  }
  return path;
}

/** Fills in which way the lane runs at each point. */
function directed(points: Array<{ x: number; z: number; along: number }>): LanePoint[] {
  return points.map((p, i) => {
    const [a, b] = [points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]];
    const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { ...p, tx: (b.x - a.x) / length, tz: (b.z - a.z) / length };
  });
}

const STEPS = 18;

/** A smooth line through all stops. */
function trace(stops: Stop[]): Way {
  const curve = new THREE.CatmullRomCurve3(
    stops.map((stop) => new THREE.Vector3(stop.x, 0, stop.z)),
    false,
    'centripetal',
  );
  const count = (stops.length - 1) * STEPS;
  let along = 0;
  let before: THREE.Vector3 | null = null;
  const points = Array.from({ length: count + 1 }, (_, i) => {
    const p = curve.getPoint(i / count);
    if (before) along += p.distanceTo(before);
    before = p;
    return { x: p.x, z: p.z, along };
  });
  return { points: directed(points), total: along };
}

const rankOf = (stops: number) => (stops >= 8 ? 2 : stops >= 3 ? 1 : 0);

/** What each lane was drawn from the last time. Moving one planet leaves most lanes as they are. */
const drawn = new Map<string, { from: string; lane: Lane }>();

/** Every lane that passes at least two planets, the smallest first. */
export function chartLanes(systems: StarSystem[]): Lane[] {
  const byLane = new Map<string, Map<string, Stop>>();
  for (const { id, name, position, planets } of systems) {
    for (const written of planets.flatMap((planet) => planet.hyperlanes ?? [])) {
      const lane = laneName(written);
      if (!lane) continue;
      if (!byLane.has(lane)) byLane.set(lane, new Map());
      byLane.get(lane)!.set(id, { id, name, x: position.x, z: position.z });
    }
  }
  const lanes: Lane[] = [];
  for (const [name, found] of byLane) {
    // Two planets in one spot have no way between them.
    const spots = new Map([...found.values()].map((stop) => [`${stop.x} ${stop.z}`, stop]));
    if (spots.size < 2) continue;
    const stops = [...spots.values()];
    const from = JSON.stringify(stops);
    let last = drawn.get(name);
    if (last?.from !== from) {
      const path = withoutDetours(stops);
      last = { from, lane: { name, stops: path, rank: rankOf(path.length), ...trace(path) } };
      drawn.set(name, last);
    }
    lanes.push(last.lane);
  }
  for (const name of drawn.keys()) if (!byLane.has(name)) drawn.delete(name);
  return lanes.sort((a, b) => a.stops.length - b.stops.length || a.name.localeCompare(b.name));
}

/** Who holds the planets along a lane, whoever holds the most first. */
export function holdersOf(lane: Lane, systems: StarSystem[]): Array<[faction: string, n: number]> {
  const on = new Set(lane.stops.map((stop) => stop.id));
  const held = new Map<string, number>();
  for (const system of systems) {
    if (!on.has(system.id)) continue;
    const faction = markerFaction(system);
    held.set(faction, (held.get(faction) ?? 0) + 1);
  }
  return [...held].sort((a, b) => b[1] - a[1]);
}

/** The lane nearest to a spot, if one passes within `reach` of it. */
export function laneAt(lanes: Lane[], at: { x: number; z: number }, reach: number): Lane | null {
  let best: Lane | null = null;
  let near = reach;
  for (const lane of lanes) {
    for (const p of lane.points) {
      const away = Math.hypot(p.x - at.x, p.z - at.z);
      if (away < near) [best, near] = [lane, away];
    }
  }
  return best;
}

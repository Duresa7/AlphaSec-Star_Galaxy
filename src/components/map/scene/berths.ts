import { BAND } from './markerShapes';
import { closeness, sizeAt } from './markerPictures';
import type { Marker } from './markers';

/*
 * A fleet at a planet is stored in the middle of it or right beside it. Close by, where both are
 * drawn as what they are, the fleet lies next to the planet, on the side it is on. Where it really
 * is does not change.
 */

/** Farther than this from where it is, nobody would look for a fleet. */
const FARTHEST = 3.2;
/** Neighbours farther apart than this never touch. */
const NEAR = 9;
/** Rounds of stepping aside, for a fleet among several planets. */
const ROUNDS = 4;
const PER_SECOND = 9;

export interface Aside {
  x: number;
  z: number;
}
const NOWHERE: Aside = { x: 0, z: 0 };
const asides = new Map<string, Aside>();

/** How far from its place a marker is drawn. */
export const asideOf = (id: string) => asides.get(id) ?? NOWHERE;

interface Berth {
  fleet: Marker;
  /** What it may not lie on. Fleets make room for the ones before them. */
  around: Marker[];
}

const cellOf = (position: number) => Math.floor(position / NEAR);

function nearbyCells(position: number) {
  const cell = cellOf(position);
  // Beyond safe integers, adjacent coordinates are already farther apart than NEAR.
  return Number.isSafeInteger(cell) ? [cell - 1, cell, cell + 1] : [cell];
}

export function findBerths(markers: Marker[]): Berth[] {
  const fleets = markers.filter((m) => m.kind === 'fleet');
  if (!fleets.length) return [];

  // Fleets in the same cell share a list of candidates. Only build lists where fleets are.
  const grid = new Map<number, Map<number, Marker[]>>();
  const candidates = fleets.map((fleet) => {
    const x = cellOf(fleet.x);
    const z = cellOf(fleet.z);
    let column = grid.get(x);
    if (!column) grid.set(x, (column = new Map()));
    let cell = column.get(z);
    if (!cell) column.set(z, (cell = []));
    return cell;
  });

  function addNeighbour(marker: Marker) {
    const rows = nearbyCells(marker.z);
    for (const x of nearbyCells(marker.x)) {
      const column = grid.get(x);
      if (!column) continue;
      for (const z of rows) column.get(z)?.push(marker);
    }
  }

  // Placement depends on visiting planets first, then earlier fleets in input order.
  for (const marker of markers) {
    if (marker.kind === 'system') addNeighbour(marker);
  }
  return fleets.map((fleet, i) => {
    const around = candidates[i].filter((m) => Math.hypot(m.x - fleet.x, m.z - fleet.z) < NEAR);
    addNeighbour(fleet);
    return { fleet, around };
  });
}

/** Where a fleet ends up when nothing lies on anything else. */
export function placeAside(
  { fleet, around }: Berth,
  height: number,
  shrunk: (marker: Marker) => number,
  spotOf: (id: string) => Aside = asideOf,
): Aside {
  const near = closeness(height);
  if (!near || !around.length) return NOWHERE;
  const radius = (m: Marker) => sizeAt(m.kind, m.size, height) * shrunk(m) * (1 + BAND);
  const own = radius(fleet);
  let { x, z } = fleet;
  for (let round = 0; round < ROUNDS; round++) {
    let moved = false;
    for (const other of around) {
      const aside = spotOf(other.id);
      const [dx, dz] = [x - other.x - aside.x, z - other.z - aside.z];
      const apart = Math.hypot(dx, dz);
      const room = own + radius(other);
      if (apart >= room - 1e-3) continue;
      // Right on top of each other, it goes below, where the name of a planet leaves the most room.
      const [ux, uz] = apart > 1e-3 ? [dx / apart, dz / apart] : [0, 1];
      x += ux * (room - apart);
      z += uz * (room - apart);
      moved = true;
    }
    if (!moved) break;
  }
  const [dx, dz] = [x - fleet.x, z - fleet.z];
  const far = Math.hypot(dx, dz);
  const share = far > FARTHEST ? (near * FARTHEST) / far : near;
  return { x: dx * share, z: dz * share };
}

/** Moves every fleet towards its berth. One that is being carried stays under the pointer. */
export function stepAsides(
  berths: Berth[],
  height: number,
  shrunk: (marker: Marker) => number,
  { dt, carried, still }: { dt: number; carried: string | null; still: boolean },
) {
  const share = still ? 1 : 1 - Math.exp(-dt * PER_SECOND);
  for (const berth of berths) {
    const { id } = berth.fleet;
    const goal = id === carried ? NOWHERE : placeAside(berth, height, shrunk);
    const now = asides.get(id) ?? NOWHERE;
    asides.set(id, { x: now.x + (goal.x - now.x) * share, z: now.z + (goal.z - now.z) * share });
  }
}

/** Up close there is nothing to make room for. Whoever comes back starts from the real place. */
export const forgetAsides = () => asides.clear();

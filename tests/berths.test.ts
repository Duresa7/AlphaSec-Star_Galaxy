import { describe, expect, it, vi } from 'vitest';
import { findBerths } from '../src/components/map/scene/berths';
import type { Marker } from '../src/components/map/scene/markers';

vi.mock('../src/components/map/scene/markerPictures', () => ({}));
vi.mock('../src/components/map/scene/markerShapes', () => ({}));

const system = (x: number, z: number) => ({ kind: 'system', x, z }) as Marker;
const fleet = (x: number, z: number) => ({ kind: 'fleet', x, z }) as Marker;

function checkAgainstScan(markers: Marker[]) {
  const systems = markers.filter((m) => m.kind === 'system');
  const fleets = markers.filter((m) => m.kind === 'fleet');
  const berths = findBerths(markers);
  expect(berths).toHaveLength(fleets.length);
  fleets.forEach((fleet, i) => {
    const expected = [...systems, ...fleets.slice(0, i)].filter(
      (m) => Math.hypot(m.x - fleet.x, m.z - fleet.z) < 9,
    );
    const { fleet: actual, around } = berths[i];
    expect(actual).toBe(fleet);
    expect(around).toHaveLength(expected.length);
    expect(around.every((marker, j) => marker === expected[j])).toBe(true);
  });
}

describe('fleet neighbours', () => {
  it('handles empty maps, systems alone and fleets alone', () => {
    checkAgainstScan([]);
    checkAgainstScan([system(1, 2)]);
    checkAgainstScan([fleet(0, 0), fleet(1, 1), fleet(30, 10)]);
  });

  it('keeps systems first and earlier fleets in order across cells and ties', () => {
    const repeated = fleet(0, 0);
    checkAgainstScan([
      repeated,
      system(1, -1),
      fleet(-1, 1),
      system(-1, -1),
      system(0, 0),
      fleet(0, 0),
      system(1, 1),
      repeated,
      fleet(-1, -1),
    ]);
  });

  it('uses the strict hypot boundary, including rounding on the circle', () => {
    checkAgainstScan([
      system(-9, 0),
      system(0, 9),
      system(9 - 2e-15, 0),
      system(0, -9 - 2e-15),
      system(0.05, Math.sqrt(81 - 0.05 ** 2)),
      fleet(0, 0),
      fleet(0, -9),
    ]);
  });

  it('handles coordinates where adding one to a cell index loses precision', () => {
    for (const x of [Number.MAX_VALUE, -Number.MAX_VALUE, 2 ** 55, -(2 ** 55), Infinity, NaN]) {
      checkAgainstScan([system(x, x), fleet(x, x), system(x - 4, x), fleet(x, x + 4)]);
    }
  });

  it('matches the scan on seeded scattered and clustered maps', () => {
    let seed = 73;
    const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
    for (const spread of [600, 21, 1]) {
      checkAgainstScan(
        Array.from({ length: 400 }, (_, i) => {
          const make = random() < 0.4 ? fleet : system;
          const centre = ((i % 3) - 1) * 90;
          return make(centre + (random() - 0.5) * spread, centre + (random() - 0.5) * spread);
        }),
      );
    }
  });
});

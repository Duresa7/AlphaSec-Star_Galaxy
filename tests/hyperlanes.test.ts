import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: null, supabaseConfigured: false }));

import {
  chartLanes,
  holdersOf,
  inOrder,
  laneAt,
  laneName,
  type Stop,
} from '../src/components/map/lanes/chart';
import { findStretch, soften } from '../src/components/map/lanes/writing';
import type { StarSystem } from '../src/types';

const planet = (id: string, x: number, z: number, hyperlanes: string[], faction = 'neutral') =>
  ({
    id,
    name: id,
    faction,
    position: { x, y: 0, z },
    planets: [{ id: `${id}-prime`, name: id, faction, hyperlanes }],
  }) as unknown as StarSystem;
const stop = (id: string, x: number, z: number): Stop => ({ id, name: id, x, z });
const ids = (stops: Stop[]) => stops.map((s) => s.id).join('');

describe('the name of a hyperlane', () => {
  it('is one name however it was written', () => {
    expect(laneName('  Spurs of  Celanon. ')).toBe('Celanon Spur');
    expect(laneName('Nanth’ri Route')).toBe("Nanth'ri Trade Route");
    expect(laneName('Coruscant–Dantooine Hyperlane')).toBe('Coruscant-Dantooine Hyperlane');
    expect(laneName('Hydian Way')).toBe('Hydian Way');
  });

  it('is missing where people wrote that there is none', () => {
    for (const words of ['N/A', 'none', ' Unknown ', 'Classified', '', '.']) {
      expect(laneName(words)).toBeNull();
    }
  });

  it('can be a word that every object knows', () => {
    expect(laneName('constructor')).toBe('constructor');
  });
});

describe('the hyperlanes on the map', () => {
  it('pass the planets one after the other, in whatever order those come', () => {
    const line = [0, 1, 2, 3, 4, 5].map((i) => stop(String(i), i * 10, i % 2));
    for (const order of ['304152', '543210', '251403']) {
      const path = ids(inOrder([...order].map((i) => line[Number(i)])));
      expect(['012345', '543210']).toContain(path);
    }
  });

  it('need two planets, and only those of the planets that name them', () => {
    const lanes = chartLanes([
      planet('a', 0, 0, ['Hydian Way', 'Lonely Run']),
      planet('b', 10, 0, ['hydian way', 'Hydian Way', 'N/A']),
      planet('c', 20, 0, []),
    ]);
    expect(lanes.map((lane) => [lane.name, ids(lane.stops)])).toEqual([['Hydian Way', 'ab']]);
  });

  it('survive two planets in one spot', () => {
    expect(chartLanes([planet('a', 5, 5, ['Run']), planet('b', 5, 5, ['Run'])])).toEqual([]);
    const [lane] = chartLanes([
      planet('a', 5, 5, ['Run']),
      planet('b', 5, 5, ['Run']),
      planet('c', 9, 5, ['Run']),
    ]);
    expect(lane.points.every((p) => [p.x, p.z, p.tx, p.tz].every(Number.isFinite))).toBe(true);
  });

  it('leave out a planet far off their way', () => {
    const near = [0, 1, 2, 3, 4].map((i) => planet(String(i), i * 12, 0, ['Trade Route']));
    const [lane] = chartLanes([...near, planet('x', 24, 160, ['Trade Route'])]);
    expect(
      lane.stops
        .map((s) => s.id)
        .sort()
        .join(''),
    ).toBe('01234');
  });

  it('keep a lane as it was when another planet moves', () => {
    const one = [planet('a', 0, 0, ['One']), planet('b', 9, 0, ['One'])];
    const two = (x: number) => [planet('c', 0, 9, ['Two']), planet('d', x, 9, ['Two'])];
    const lane = (name: string, systems: StarSystem[]) =>
      chartLanes(systems).find((l) => l.name === name);
    const before = lane('One', [...one, ...two(5)]);
    expect(lane('One', [...one, ...two(6)])).toBe(before);
    expect(lane('Two', [...one, ...two(7)])!.total).toBeCloseTo(7);
  });

  it('are found close to the pointer and nowhere else', () => {
    const lanes = chartLanes([planet('a', 0, 0, ['Near']), planet('b', 40, 0, ['Near'])]);
    expect(laneAt(lanes, { x: 20, z: 1 }, 2)?.name).toBe('Near');
    expect(laneAt(lanes, { x: 20, z: 5 }, 2)).toBeNull();
  });

  it('say who holds their planets, the largest share first', () => {
    const systems = [
      planet('a', 0, 0, ['Way'], 'sith'),
      planet('b', 9, 0, ['Way'], 'republic'),
      planet('c', 18, 0, ['Way'], 'republic'),
      planet('d', 27, 0, [], 'sith'),
    ];
    const [lane] = chartLanes(systems);
    expect(holdersOf(lane, systems)).toEqual([
      ['republic', 2],
      ['sith', 1],
    ]);
  });
});

describe('the place of a lane’s name', () => {
  const straight = () =>
    soften(chartLanes([planet('a', 0, 0, ['Way']), planet('b', 100, 0, ['Way'])])[0]);

  it('stays where it is for as long as that is free', () => {
    expect(findStretch(straight(), 20, () => true, 60)?.at).toBe(60);
  });

  it('moves to a free stretch, and is missing without one', () => {
    const right = findStretch(straight(), 20, (on) => on.every((p) => p.x > 50), 30);
    expect(right!.at).toBeGreaterThanOrEqual(60);
    expect(findStretch(straight(), 20, () => false, 30)).toBeNull();
    expect(findStretch(straight(), 200, () => true, null)).toBeNull();
  });

  it('is looked at from end to end, also where the lane is short', () => {
    const seen: number[] = [];
    findStretch(straight(), 0.5, (on) => seen.push(...on.map((p) => p.x)) > 0, 50, 4);
    expect(seen.map((x) => x.toFixed(3))).toEqual([
      '49.750',
      '49.875',
      '50.000',
      '50.125',
      '50.250',
    ]);
  });

  it('knows how far it leaves the lane in a sharp corner', () => {
    const corner = chartLanes([
      planet('a', 0, 0, ['Bend']),
      planet('b', 30, 30, ['Bend']),
      planet('c', 60, 0, ['Bend']),
    ])[0];
    expect(Math.max(...soften(corner).points.map((p) => p.strays))).toBeGreaterThan(0.5);
    expect(Math.max(...straight().points.map((p) => p.strays))).toBeLessThan(0.01);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: null, supabaseConfigured: false }));

import { homePose, mapView } from '../src/components/map/scene/mapView';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';
import type { Fleet, StarSystem } from '../src/types';

const at = (x: number, z: number) => ({ position: { x, y: 0, z } });
const show = (places: Array<[number, number]>, fleets: Array<[number, number]> = []) =>
  useGalaxyDataStore.setState({
    systems: places.map(([x, z]) => at(x, z)) as StarSystem[],
    fleets: fleets.map(([x, z]) => at(x, z)) as Fleet[],
  });
const galaxy = Array.from({ length: 100 }, (_, i): [number, number] => [
  ((i * 37) % 100) * 2.4 - 120,
  ((i * 53) % 100) * 2 - 100,
]);

describe('the opening view', () => {
  beforeEach(() => void Object.assign(mapView, { width: 1440, height: 900 }));

  it('stays on the galaxy when a fleet is parked far away in deep space', () => {
    show(galaxy);
    const without = homePose();
    show(galaxy, [[1166, 40]]);
    expect(homePose()).toEqual(without);
  });

  it('still shows places at the edge of the galaxy', () => {
    show(galaxy);
    const { distance } = homePose();
    show(galaxy, [[260, 0]]);
    expect(homePose().target.x).toBeCloseTo((-120 + 260) / 2);
    expect(homePose().distance).toBeGreaterThan(distance);
  });

  it('shows all of a map with only a few places', () => {
    show([
      [-90, 0],
      [90, 20],
    ]);
    expect(homePose().target).toMatchObject({ x: 0, z: 10 });
  });
});

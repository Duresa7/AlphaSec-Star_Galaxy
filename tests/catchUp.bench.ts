// flock "$HOME/.cache/10wh-galaxy.lock" npx vitest bench --run tests/catchUp.bench.ts
import { Vector3 } from 'three';
import { bench, vi } from 'vitest';
import { catchUpWith } from '@/components/map/core/catchUp';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import type { StarSystem } from '@/types';

let systems: StarSystem[];
let versions: Map<string, string>;
let changed: StarSystem;
vi.mock('@/data/galaxyData', () => ({ starSystems: [], fleets: [] }));
vi.mock('@/data/supabaseStorage', () => ({
  IDS_AT_ONCE: 50,
  loadCustomSystems: async () => systems,
  loadCustomFleets: async () => [],
  loadFactions: async () => [],
  loadSetting: async () => null,
  loadVersions: async () => versions,
  loadMapRows: async () => [changed],
}));

const options = {
  signal: new AbortController().signal,
  deleted: () => false,
  onDelete: () => {},
};
const initial = '2026-01-01T00:00:00.000000Z';

for (const count of [100, 5000, 10000, 20000]) {
  for (const change of count === 20000 ? [false] : [false, true]) {
    let revision = 0;
    bench(
      `${count} systems, ${change ? 'one changed' : 'unchanged'}`,
      async () => {
        if (change) {
          const updatedAt = new Date(Date.parse(initial) + ++revision).toISOString();
          changed = { ...systems[count - 1], stored: { updatedAt, planets: [] } };
          versions.set(changed.id, updatedAt);
        }
        await catchUpWith('system', options);
      },
      {
        async setup() {
          systems = Array.from({ length: count }, (_, i): StarSystem => ({
            id: `s-${i}`,
            name: `s-${i}`,
            position: new Vector3(),
            faction: 'neutral',
            planets: [],
            starType: 'white',
            importance: 'minor',
            description: '',
            region: 'unknown_regions',
            stored: { updatedAt: initial, planets: [] },
          }));
          versions = new Map(systems.map(({ id }) => [id, initial]));
          await useGalaxyDataStore.getState().initializeData();
          if (useGalaxyDataStore.getState().loadError) throw new Error('Fixture failed to load');
        },
        warmupIterations: 2,
        iterations: 9,
        time: 100,
      },
    );
  }
}

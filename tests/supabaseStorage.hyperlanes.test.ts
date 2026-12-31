import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StarSystem } from '../src/types';

const mocks = await vi.hoisted(async () => {
  const { answers } = await import('./support/answers');
  const state = { selectData: [] as unknown[] };
  return {
    state,
    from: vi.fn(() => ({
      select: vi.fn(() => answers(state.selectData)),
      insert: vi.fn((row: object) => ({
        select: () => ({ maybeSingle: async () => ({ data: row, error: null }) }),
      })),
    })),
    authGetUser: vi.fn(async () => ({ data: { user: { id: 'user-1' } }, error: null })),
  };
});

vi.mock('@/lib/supabase', () => ({
  supabaseConfigured: true,
  supabase: {
    from: mocks.from,
    auth: {
      getUser: mocks.authGetUser,
    },
  },
}));

import { insertCustomSystem, loadCustomSystems } from '../src/data/supabaseStorage';

const buildSystem = (id: string, hyperlanes?: string[]): StarSystem => ({
  id,
  name: id,
  position: new THREE.Vector3(10, 0, 5),
  faction: 'neutral',
  starType: 'white',
  importance: 'minor',
  description: `${id} description`,
  region: 'unknown_regions',
  isCustom: true,
  planets: [
    {
      id: `${id}-prime`,
      name: `${id} Prime`,
      type: 'terrestrial',
      position: new THREE.Vector3(0, 0, 0),
      radius: 1,
      faction: 'neutral',
      description: `${id} Prime description`,
      systemId: id,
      hyperlanes,
    },
  ],
});

describe('supabaseStorage hyperlane system mapping', () => {
  beforeEach(() => {
    mocks.from.mockClear();
    mocks.state.selectData = [];
  });

  const getLatestFromCall = () => {
    const latest = mocks.from.mock.results[mocks.from.mock.results.length - 1];
    return latest?.value as { insert: ReturnType<typeof vi.fn> };
  };

  it('keeps bundled metadata on saved overrides and custom status on other ids', async () => {
    const row = { name: 'Edited', position_x: 7, planets: [{ description: 'Saved text' }] };
    mocks.state.selectData = [
      { ...row, id: 'coruscant' },
      { ...row, id: 'player-world' },
    ];
    const [override, custom] = await loadCustomSystems();
    expect(override).toMatchObject({
      region: 'core_worlds',
      importance: 'capital',
      starType: 'yellow',
      isCustom: false,
      position: { x: 7 },
      planets: [{ description: 'Saved text' }],
    });
    expect(custom.isCustom).toBe(true);
  });

  it('maps saved hyperlane arrays when loading custom systems', async () => {
    mocks.state.selectData = [
      {
        id: 'system-1',
        name: 'System One',
        position_x: 10,
        position_y: 0,
        position_z: 5,
        custom_color: null,
        marker_size: null,
        planets: [
          {
            id: 'system-1-prime',
            name: 'System One Prime',
            type: 'terrestrial',
            radius: 1,
            faction: 'neutral',
            description: 'System One Prime description',
            hyperlanes: ['Hydian Way', 'Perlemian Trade Route'],
          },
        ],
        created_by: null,
      },
    ];

    const systems = await loadCustomSystems();

    expect(systems).toHaveLength(1);
    expect(systems[0].planets[0].hyperlanes).toEqual(['Hydian Way', 'Perlemian Trade Route']);
    expect((systems[0].planets[0] as { population?: unknown }).population).toBeUndefined();
  });

  it('saves whether an admin made it a major place, and nothing if nobody did', async () => {
    for (const major of [true, false, undefined]) {
      const system = buildSystem('system-1');
      system.planets[0].major = major;
      await insertCustomSystem(system, 'user-1');
      const [row] = getLatestFromCall().insert.mock.calls[0];
      expect('major' in row.planets[0]).toBe(major !== undefined);
      expect(row.planets[0].major).toBe(major);
    }
  });

  it('persists hyperlanes and omits legacy population keys on system insert', async () => {
    await insertCustomSystem(
      buildSystem('system-1', ['Hydian Way', 'Perlemian Trade Route']),
      'user-1',
    );
    expect(mocks.from).toHaveBeenCalledWith('custom_systems');
    const [row] = getLatestFromCall().insert.mock.calls[0];
    expect(row.planets[0].hyperlanes).toEqual(['Hydian Way', 'Perlemian Trade Route']);
    expect('population' in row.planets[0]).toBe(false);
    await insertCustomSystem(buildSystem('system-2'), 'user-1');
    const [second] = getLatestFromCall().insert.mock.calls[0];
    expect('hyperlanes' in second.planets[0]).toBe(false);
  });
});

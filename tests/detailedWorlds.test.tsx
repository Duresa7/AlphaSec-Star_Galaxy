import { readFileSync, existsSync } from 'node:fs';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanetAppearance, PlanetDraft, StarSystem } from '../src/types';

const mocks = await vi.hoisted(async () => {
  const { answers } = await import('./support/answers');
  const state = { rows: [] as unknown[], patches: [] as Array<{ planets?: unknown[] }> };
  const written = (patch: object) => ({
    select: () => ({
      eq: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: { ...row(), ...patch }, error: null }) }),
      }),
    }),
  });
  const row = () => state.rows[0] as object;
  return {
    state,
    from: () => ({
      select: () => answers(state.rows),
      insert: (added: object) => ({
        select: () => ({ maybeSingle: async () => ({ data: added, error: null }) }),
      }),
      update: (patch: object) => {
        state.patches.push(patch);
        return written(patch);
      },
    }),
  };
});
vi.mock('@/lib/supabase', () => ({
  supabaseConfigured: true,
  supabase: {
    from: mocks.from,
    auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) },
  },
}));

import { WorldControls, WorldStart } from '../src/components/map/builders/planet/WorldChoices';
import { Bake, isDetailed, pictureKey, type Detailed } from '../src/components/three/worlds/bake';
import { presetOf } from '../src/components/map/core/edits';
import { PLANET_PRESETS } from '../src/config/planetPresets';
import {
  mostOf,
  readWorld,
  surprise,
  WORLD_KINDS,
  WORLD_LIMITS,
  WORLD_PRESETS,
  WORLD_SETTINGS,
  WORLD_WORDS,
} from '../src/config/worlds';
import { overStored } from '../src/data/overStored';
import { loadCustomSystems, saveSystem } from '../src/data/supabaseStorage';

const rowWith = (appearance: unknown) => ({
  id: 'far-away',
  name: 'Far Away',
  position_x: 1,
  position_y: 0,
  position_z: 2,
  custom_color: null,
  marker_size: 1,
  created_by: null,
  updated_at: '2026-12-30T00:00:00Z',
  planets: [
    {
      id: 'p',
      name: 'Far Away',
      type: 'ice',
      radius: 1,
      faction: 'neutral',
      description: 'x',
      appearance,
    },
  ],
});
const load = async (appearance: unknown): Promise<StarSystem> => {
  mocks.state.rows = [rowWith(appearance)];
  return (await loadCustomSystems())[0];
};
const read = async (appearance: unknown) => (await load(appearance)).planets[0].appearance;
/** Edits the look of the loaded planet, saves it, and gives what was sent for it. */
async function saved(system: StarSystem, change: (look: PlanetAppearance) => PlanetAppearance) {
  const [planet] = system.planets;
  const next = { ...system, planets: [{ ...planet, appearance: change(planet.appearance!) }] };
  await saveSystem(next, 'u', system);
  const sent = lastPatch()?.planets?.[0] as { appearance?: Record<string, unknown> };
  return sent?.appearance;
}
const lastPatch = () => mocks.state.patches[mocks.state.patches.length - 1];
const [desert] = WORLD_PRESETS;

beforeEach(() => {
  mocks.state.patches = [];
});
afterEach(cleanup);

describe('planets from before', () => {
  it('are read exactly as they are stored, without anything new', async () => {
    for (const { appearance } of PLANET_PRESETS) {
      const back = await read(appearance);
      expect(JSON.stringify(back)).toBe(JSON.stringify({ ...appearance }));
      expect(back && 'world' in back).toBe(false);
      expect(isDetailed(back!)).toBe(false);
    }
  });

  it('get nothing new when something else about them is saved', async () => {
    const system = await load(PLANET_PRESETS[3].appearance);
    await saveSystem({ ...system, name: 'Another name' }, 'u', system);
    expect(lastPatch()).toEqual({ name: 'Another name' });
  });

  it('still show which simple template they come from', () => {
    for (const { id, appearance } of PLANET_PRESETS) expect(presetOf(appearance)).toBe(id);
    for (const { appearance } of WORLD_PRESETS) expect(presetOf(appearance)).toBeNull();
  });
});

describe('a detailed world in the database', () => {
  it('comes back as it was saved', async () => {
    for (const { appearance } of WORLD_PRESETS) expect(await read(appearance)).toEqual(appearance);
  });

  it('keeps every number within its limits', () => {
    const wild = Object.fromEntries(WORLD_SETTINGS.map((key) => [key, 1e40]));
    const low = Object.fromEntries(WORLD_SETTINGS.map((key) => [key, -5]));
    expect(readWorld({ kind: 'ice', ...wild })).toEqual({ kind: 'ice', ...WORLD_LIMITS });
    for (const key of WORLD_SETTINGS) expect(readWorld({ kind: 'ice', ...low })?.[key]).toBe(0);
    expect(readWorld({ kind: 'ice', moons: 1.6 })?.moons).toBe(2);
  });

  it('fills in what is missing or no number', () => {
    const world = readWorld({ kind: 'lava', mountains: 'high', canyons: NaN, storms: null });
    expect(world?.kind).toBe('lava');
    for (const key of WORLD_SETTINGS) expect(Number.isFinite(world?.[key])).toBe(true);
    expect(world?.mountains).toBe(0);
  });

  it('is left out when it is no world or of an unknown kind, and the planet stays', async () => {
    for (const world of [null, 'ice', [], 7, {}, { kind: 'candy' }, { kind: 'toString' }]) {
      const look = await read({ ...desert.appearance, world });
      expect(look?.colorLow).toBe(desert.appearance.colorLow);
      expect(look && 'world' in look).toBe(false);
    }
  });
});

describe('fields of a newer version', () => {
  const newer = {
    ...desert.appearance,
    aurora: { strength: 0.4 },
    world: { ...desert.appearance.world, geysers: 0.7 },
  };

  it('survive an edit of the look', async () => {
    const sent = await saved(await load(newer), (look) => ({
      ...look,
      clouds: 0.9,
      world: { ...look.world!, canyons: 0.1 },
    }));
    expect(sent).toEqual({ ...newer, clouds: 0.9, world: { ...newer.world, canyons: 0.1 } });
  });

  it('survive when the whole kind of world is unknown', async () => {
    const candy = { ...newer, world: { kind: 'candy', sugar: 1 } };
    const sent = await saved(await load(candy), (look) => ({ ...look, clouds: 0.9 }));
    expect(sent).toEqual({ ...candy, clouds: 0.9 });
  });

  it('go when someone picks a simple planet instead of the world they belong to', async () => {
    const sent = await saved(await load(newer), () => ({ ...PLANET_PRESETS[0].appearance }));
    expect(sent).toEqual({ ...PLANET_PRESETS[0].appearance, aurora: { strength: 0.4 } });
  });

  it('are not mixed into something that was no list of fields', () => {
    expect(overStored(null, undefined, { a: 1 })).toEqual({ a: 1 });
    expect(overStored('text', undefined, { a: 1 })).toEqual({ a: 1 });
    expect(overStored({ a: 1, b: 2 }, { a: 1 }, undefined)).toBeUndefined();
  });
});

describe('a surprise', () => {
  it('is always a world that would be stored as it is', async () => {
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const { appearance } = surprise();
      seen.add(appearance.world.kind);
      expect(await read(appearance)).toEqual(appearance);
    }
    expect(seen.size).toBe(WORLD_KINDS.length);
  });
});

describe('the pictures of a world', () => {
  it('are made anew for whatever is in them, and for nothing else', () => {
    const look: Detailed = desert.appearance;
    const key = pictureKey(look);
    expect(pictureKey({ ...look, atmosphere: 0.1, nightLights: 1, rings: 1 })).toBe(key);
    expect(pictureKey({ ...look, world: { ...look.world, haze: 1, moons: 3 } })).toBe(key);
    expect(pictureKey({ ...look, colorLow: '#000000' })).not.toBe(key);
    expect(pictureKey({ ...look, world: { ...look.world, canyons: 0 } })).not.toBe(key);
  });

  it('are there for every tile in the builder', () => {
    for (const { id } of WORLD_PRESETS) {
      const file = `public/models/planets/worlds/v1/${id}.webp`;
      expect(existsSync(file), file).toBe(true);
      expect(readFileSync(file).length).toBeLessThan(20_000);
    }
  });
});

describe('the controls', () => {
  const draft = (appearance: PlanetAppearance): PlanetDraft => ({
    name: 'x',
    faction: 'neutral',
    type: 'desert',
    color: null,
    appearance,
  });
  const labels = () =>
    screen.getAllByRole('slider').map((el) => (el as HTMLInputElement).labels![0].textContent);

  it('only show what does something for the chosen world', () => {
    for (const { appearance } of WORLD_PRESETS) {
      const { unmount } = render(<WorldControls look={appearance} onChange={() => {}} />);
      const words = WORLD_WORDS[appearance.world.kind];
      const shown = labels();
      for (const name of Object.values(words.land)) expect(shown).toContain(name);
      expect(shown.includes('Storms')).toBe(Boolean(words.storms));
      expect(shown.includes('Lightning')).toBe(
        Boolean(words.storms) && appearance.world.storms > 0,
      );
      expect(new Set(shown).size).toBe(shown.length);
      unmount();
    }
  });

  it('change one setting and leave the others', () => {
    const onChange = vi.fn();
    render(<WorldControls look={desert.appearance} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Canyons'), { target: { value: '0.2' } });
    expect(onChange).toHaveBeenLastCalledWith({
      world: { ...desert.appearance.world, canyons: 0.2 },
    });
    fireEvent.change(screen.getByLabelText('Clouds', { selector: 'input[type=range]' }), {
      target: { value: '0.5' },
    });
    expect(onChange).toHaveBeenLastCalledWith({ clouds: 0.5 });
    fireEvent.click(screen.getByRole('button', { name: 'Two' }));
    expect(onChange).toHaveBeenLastCalledWith({ world: { ...desert.appearance.world, moons: 2 } });
  });

  it('never let a slider go further than what is stored', () => {
    for (const { land, fine } of Object.values(WORLD_WORDS)) {
      for (const key of [...Object.keys(land), ...Object.keys(fine)]) {
        expect(mostOf(key as 'clouds')).toBeLessThanOrEqual(1);
      }
    }
  });

  it('pick a world but keep the seed, and go back to where it began', () => {
    const onChange = vi.fn();
    const before = draft({ ...PLANET_PRESETS[0].appearance, seed: 42 });
    const { rerender } = render(<WorldStart draft={before} onChange={onChange} />);
    const back = screen.getByRole<HTMLButtonElement>('button', { name: 'Back to the start' });
    expect(back.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'City world' }));
    const picked = onChange.mock.lastCall![0] as Partial<PlanetDraft>;
    expect(picked.type).toBe('city');
    expect(picked.appearance).toMatchObject({ seed: 42, world: { kind: 'city' } });

    rerender(<WorldStart draft={{ ...before, ...picked }} onChange={onChange} />);
    expect(back.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Surprise me' }));
    const found = onChange.mock.lastCall![0] as Partial<PlanetDraft>;
    rerender(<WorldStart draft={{ ...before, ...found }} onChange={onChange} />);
    expect(back.disabled).toBe(false);
    fireEvent.click(back);
    expect(onChange).toHaveBeenLastCalledWith(picked);
  });
});

describe('the pictures of a world', () => {
  const [first, second] = WORLD_PRESETS.map(({ appearance }) => appearance as Detailed);
  function workshop() {
    const drawn: unknown[] = [];
    const tool = { uniforms: new Proxy({}, { get: () => ({ value: { copy() {}, set() {} } }) }) };
    let at: object | null = null;
    return {
      drawn,
      table: { texture: null },
      isTaken: () => at !== null,
      tools: () => ({ land: tool, copy: tool, color: tool, cloud: tool }),
      takeTable: (who: object) => (at ??= who) === who,
      leaveTable: (who: object) => void (at = at === who ? null : at),
      draw: () => void drawn.push(at),
    };
  }
  const start = (shop: ReturnType<typeof workshop>) =>
    new Bake(shop as unknown as ConstructorParameters<typeof Bake>[0], first, 96, 1);

  it('are only finished once every piece has been drawn', () => {
    const shop = workshop();
    const bake = start(shop);
    let rounds = 0;
    while (!bake.work(bake.piecesFor(30_000))) rounds += 1;
    // The land, its height, its colours, its slopes and its clouds, on all six faces.
    expect(shop.drawn).toHaveLength(30);
    expect(rounds).toBeGreaterThan(2);
    expect(shop.isTaken()).toBe(false);
  });

  it('always move on, however little there is to spare', () => {
    const bake = start(workshop());
    expect(bake.piecesFor(0)).toBe(1);
  });

  it('start over for the next planet, and let others work when they are put down', () => {
    const shop = workshop();
    const bake = start(shop);
    bake.work(7);
    expect(shop.isTaken()).toBe(true);
    bake.rest();
    expect(shop.isTaken()).toBe(false);
    bake.begin(second);
    expect(bake.done).toBe(false);
    bake.work(30);
    expect(bake.done).toBe(true);
    expect(shop.drawn).toHaveLength(37);
  });
});

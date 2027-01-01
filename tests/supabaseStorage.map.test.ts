import { describe, it, expect, vi } from 'vitest';
import { MapConflictError } from '@/data/mapConflict';
import { answers } from './support/answers';
import type { DbFleet, DbSystem } from '@/data/supabaseStorage';
import type { Planet } from '@/types';
import { loadCustomSystems, loadCustomFleets, loadSetting } from '@/data/supabaseStorage';

const from = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ supabaseConfigured: true, supabase: { from } }));

it.each([loadCustomSystems, loadCustomFleets])(
  'rejects failed map reads instead of returning an empty list (%s)',
  async (load) => {
    from.mockReturnValue({ select: () => answers([], new Error('offline')) });
    await expect(load()).rejects.toThrow('offline');
  },
);

it('treats an unreadable setting as unset, so the map still opens', async () => {
  // PostgREST: single() reports zero rows as an error, maybeSingle() does not.
  const settings = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: null, error: new Error('PGRST116') }),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
  };
  from.mockReturnValue(settings);
  await expect(loadSetting('current_year')).resolves.toBeNull();

  settings.maybeSingle.mockResolvedValue({ data: null, error: new Error('offline') });
  await expect(loadSetting('current_year')).rejects.toThrow('offline');
});

it('does not upsert a stored override if the version no longer matches', async () => {
  const { saveSystem } = await import('@/data/supabaseStorage');
  const table = {
    select: vi.fn().mockReturnValue(answers([{ id: 'coruscant', updated_at: 'v1', planets: [] }])),
    upsert: vi.fn().mockResolvedValue({ error: null }),
    update: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
  };
  from.mockReturnValue(table);
  const [original] = await loadCustomSystems();
  table.select.mockReturnThis();
  await expect(saveSystem({ ...original, markerSize: 3 }, 'uid', original)).rejects.toThrow();
  expect(table.upsert).not.toHaveBeenCalled();
  expect(table.update).toHaveBeenCalledWith({ marker_size: 3 });
  expect(table.eq).toHaveBeenCalledWith('updated_at', 'v1');
});

it('checks unchanged edits without an empty update and preserves legacy planet JSON on edits', async () => {
  const { saveSystem } = await import('@/data/supabaseStorage');
  const raw = {
    id: 'world',
    updated_at: 'v1',
    name: 'World',
    position_x: 1,
    position_y: 2,
    position_z: 3,
    planets: [
      {
        id: 'prime',
        name: 'Prime',
        description: '',
        legacy: { label: 'keep' },
        appearance: { surface: 'old' },
        hyperlanes: ['  Old  '],
      },
    ],
  };
  const table = {
    select: vi
      .fn()
      .mockReturnValueOnce(answers([raw]))
      .mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: raw, error: null }),
  };
  from.mockReturnValue(table);
  const [original] = await loadCustomSystems();
  await saveSystem(original, 'uid', original);
  expect(table.update).not.toHaveBeenCalled();
  expect(table.eq).toHaveBeenCalledWith('updated_at', 'v1');
  const edited = { ...original, planets: [{ ...original.planets[0], climate: 'Cold' }] };
  await saveSystem(edited, 'uid', original);
  expect(table.update).toHaveBeenCalledWith({ planets: [{ ...raw.planets[0], climate: 'Cold' }] });
  // Reading JSON already rounds what a browser cannot hold, so nobody's list is sent back unasked.
  await saveSystem({ ...original, markerSize: 3 }, 'uid', original);
  expect(table.update).toHaveBeenLastCalledWith({ marker_size: 3 });
});

it('rejects zero-row writes for fleets, deletes and timeline changes', async () => {
  const { saveFleet, deleteCustomFleet, deleteCustomSystem, updateSetting } =
    await import('@/data/supabaseStorage');
  const table = {
    select: vi
      .fn()
      .mockReturnValueOnce(answers([{ id: 'fleet', updated_at: 'v1', ship_count: 20 }]))
      .mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    delete: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
  };
  from.mockReturnValue(table);
  const [fleet] = await loadCustomFleets();
  await expect(saveFleet({ ...fleet, shipCount: 21 }, 'uid', fleet)).rejects.toThrow(/map changed/);
  expect(table.update).toHaveBeenCalledWith({ ship_count: 21 });
  await expect(deleteCustomSystem('world', 'v2')).rejects.toThrow(/map changed/);
  await expect(deleteCustomFleet('fleet', 'v3')).rejects.toThrow(/map changed/);
  for (const version of ['v1', 'v2', 'v3'])
    expect(table.eq).toHaveBeenCalledWith('updated_at', version);
  await expect(updateSetting('current_year', 300, 200, 'uid')).rejects.toThrow(/map changed/);
  expect(table.eq).toHaveBeenCalledWith('value', 200);
});

it('looks up a possibly saved create by its exact id and preserves the creator for verification', async () => {
  const { loadMapRow } = await import('@/data/supabaseStorage');
  const table = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({
      data: { id: 'mine', created_by: 'uid', updated_at: 'v2', planets: [] },
      error: null,
    }),
  };
  from.mockReturnValue(table);
  expect(await loadMapRow('system', 'mine')).toMatchObject({
    id: 'mine',
    stored: { createdBy: 'uid', updatedAt: 'v2' },
  });
  expect(table.eq).toHaveBeenCalledWith('id', 'mine');
  table.maybeSingle.mockResolvedValueOnce({ data: null, error: new Error('offline') });
  await expect(loadMapRow('fleet', 'mine')).rejects.toThrow('offline');
});

it('derives ship totals on read without writing back legacy rows on unrelated edits', async () => {
  const { saveFleet } = await import('@/data/supabaseStorage');
  const row = {
    id: 'many',
    ship_count: 50,
    composition: [{ quantity: 2 }, { quantity: 3 }],
    updated_at: 'v1',
    created_by: 'uid',
  };
  const table = {
    select: vi
      .fn()
      .mockReturnValueOnce(answers([row, { ...row, id: 'old', composition: [] }]))
      .mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: row, error: null }),
  };
  from.mockReturnValue(table);
  const [many, old] = await loadCustomFleets();
  expect(many.shipCount).toBe(5);
  expect(old.shipCount).toBe(50);
  await saveFleet({ ...many, name: 'Other' }, 'uid', many);
  expect(table.update).toHaveBeenCalledWith({ name: 'Other' });
});

describe('planets as they were stored long ago', () => {
  const at = { position_x: 0, position_y: 0, position_z: 0, updated_at: 'v1', created_by: null };
  /** What is on the map, and what one edit to a planet writes back. */
  const read = async (planets: object[]) => {
    const { dbToSystem, saveSystem } = await import('@/data/supabaseStorage');
    const row = { id: 'w', name: 'World', ...at, planets } as unknown as DbSystem;
    const system = dbToSystem(row);
    const save = async (index: number, patch: Partial<Planet>) => {
      const table = {
        select: vi.fn().mockReturnThis(),
        update: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: row, error: null }),
      };
      from.mockReturnValue(table);
      const next = system.planets.map((p, i) => (i === index ? { ...p, ...patch } : p));
      await saveSystem({ ...system, planets: next }, 'uid', system);
      return table.update.mock.calls[0][0].planets as object[];
    };
    return { system, save };
  };

  it.each([
    [[{ id: 'a' }, { id: 'a' }, { id: 'a' }]],
    // The ID that one planet gets for want of its own can belong to another.
    [[{ id: 'w-planet-2' }, {}, { id: 'w-planet-2' }]],
    [[{}, { id: 'w-prime' }, { id: 'w-prime-2' }]],
  ])('tells planets apart that share an ID, and keeps what is stored (%j)', async (planets) => {
    const { system, save } = await read(planets);
    expect(new Set(system.planets.map((p) => p.id)).size).toBe(3);
    expect((await read(planets)).system.planets.map((p) => p.id)).toEqual(
      system.planets.map((p) => p.id),
    );
    expect(await save(1, { climate: 'Cold' })).toEqual([
      planets[0],
      { ...planets[1], climate: 'Cold' },
      planets[2],
    ]);
  });

  it.each([
    ['Custom planet: Vhal. Home of ancient ruins', 'Custom planet: Vhal. Home of ancient ruins'],
    ['Custom planet: Vhal II', 'Custom planet: Vhal II'],
    ['Custom planet: Vhal', ''],
    ['', ''],
    [undefined, ''],
  ])('takes only the untouched default text for no record (%j)', async (description, shown) => {
    const { system, save } = await read([{ id: 'a', name: 'Vhal', description }]);
    expect(system.planets[0].description).toBe(shown);
    expect(system.description).toBe(shown);
    expect(await save(0, { climate: 'Cold' })).toEqual([
      { id: 'a', name: 'Vhal', ...(description !== undefined && { description }), climate: 'Cold' },
    ]);
  });

  it('does not turn the default text into a record when the planet is renamed', async () => {
    const { save } = await read([{ id: 'a', name: 'Vhal', description: 'Custom planet: Vhal' }]);
    expect(await save(0, { name: 'Ord' })).toEqual([{ id: 'a', name: 'Ord', description: '' }]);
  });

  it('keeps a written record when the planet is renamed', async () => {
    const description = 'Custom planet: Vhal. Home of ancient ruins';
    const { save } = await read([{ id: 'a', name: 'Vhal', description }]);
    expect(await save(0, { name: 'Ord' })).toEqual([{ id: 'a', name: 'Ord', description }]);
  });
});

describe('saving over a stored column of an unexpected shape', () => {
  const at = { position_x: 0, position_y: 0, position_z: 0, updated_at: 'v1', created_by: null };
  const load = async (planets: unknown) => {
    const storage = await import('@/data/supabaseStorage');
    const row = { id: 'w', name: 'World', ...at, planets } as unknown as DbSystem;
    const table = {
      select: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { ...row, planets: [] }, error: null }),
    };
    from.mockReturnValue(table);
    const before = storage.dbToSystem(row);
    const save = (at: number, patch: Partial<Planet>) =>
      storage.saveSystem(
        { ...before, planets: before.planets.map((p, i) => (i === at ? { ...p, ...patch } : p)) },
        'uid',
        before,
      );
    return { before, save, table, storage };
  };

  it('refuses a base that never held the planets', async () => {
    const { before, table, storage } = await load(undefined);
    const { before: whole } = await load([{ id: 'a' }]);
    const next = { ...before, planets: whole.planets };
    await expect(storage.saveSystem(next, 'uid', before)).rejects.toBeInstanceOf(MapConflictError);
    expect(table.update).not.toHaveBeenCalled();
  });

  it('still moves such a system, which leaves the planets alone', async () => {
    const { before, table, storage } = await load(undefined);
    await storage.saveSystem({ ...before, markerSize: 3 }, 'uid', before);
    expect(table.update).toHaveBeenCalledWith({ marker_size: 3 });
  });

  it.each([null, [], [null], 'text', { a: 1 }, 7])(
    'shows no planet where none is stored, and never adds one (%j)',
    async (planets) => {
      const { before, table, storage } = await load(planets);
      expect(before).toMatchObject({ planets: [], faction: 'neutral', description: '' });
      await storage.saveSystem({ ...before, name: 'New' }, 'uid', before);
      expect(table.update).toHaveBeenCalledWith({ name: 'New' });
    },
  );

  it('leaves the other entries exactly as they are stored', async () => {
    const stored = [null, 'odd', { id: 'b', name: 'B', legacy: 1 }];
    const { before, save, table } = await load(stored);
    // The empty place is not a planet, but it stays where it is.
    expect(before.planets.map((p) => p.id)).toEqual(['w-planet-2', 'b']);
    await save(1, { climate: 'Cold' });
    expect(table.update).toHaveBeenCalledWith({
      planets: [null, 'odd', { id: 'b', name: 'B', legacy: 1, climate: 'Cold' }],
    });
    await expect(save(0, { climate: 'Cold' })).rejects.toThrow(/cannot be read/);
  });

  it('shows words where words belong, and keeps what is stored', async () => {
    const odd = { id: 7, name: { a: 1 }, type: 3, faction: ['x'], customColor: 5, customType: {} };
    const { before, save, table } = await load([odd]);
    const [planet] = before.planets;
    expect(planet).toMatchObject({ id: '7', name: 'World', type: '3', faction: 'neutral' });
    expect(planet).toMatchObject({ customColor: '5', customType: undefined });
    await save(0, { climate: 'Cold' });
    expect(table.update).toHaveBeenCalledWith({ planets: [{ ...odd, climate: 'Cold' }] });
  });

  it('counts with numbers that were stored as text, and names what has no name', async () => {
    const { dbToFleet } = await import('@/data/supabaseStorage');
    const composition = [{ name: null, quantity: '12' }, { name: 'B', quantity: '' }, null];
    const fleet = dbToFleet({ id: 'f', name: 'F', ...at, composition } as unknown as DbFleet);
    expect(fleet.composition).toEqual([
      { name: '', shipClass: '', quantity: 12 },
      { name: 'B', shipClass: '', quantity: '' },
    ]);
  });

  it('sends ships nobody touched as they are stored, and a changed one with only its number', async () => {
    const { dbToFleet, saveFleet } = await import('@/data/supabaseStorage');
    const old = { name: null, shipClass: null, quantity: '012', legacy: 1 };
    const [valor, wasp] = ['Valor', 'Wasp'].map((name) => ({ name, quantity: 12, legacy: name }));
    const row = { id: 'f', name: 'F', ...at, composition: [old, valor, wasp] };
    const fleet = dbToFleet(row as unknown as DbFleet);
    const { table } = await load([]);
    const [first, second] = fleet.composition ?? [];
    await saveFleet({ ...fleet, composition: [{ ...second, quantity: 13 }, first] }, 'uid', fleet);
    expect(table.update.mock.calls[0][0].composition).toEqual([{ ...valor, quantity: 13 }, old]);
  });

  it.each([
    [undefined, MapConflictError],
    [{ a: 1 }, Error],
  ])(
    'does not replace a ship list it never held or cannot read (%j)',
    async (composition, kind) => {
      const { dbToFleet, saveFleet } = await import('@/data/supabaseStorage');
      const row = {
        id: 'f',
        name: 'F',
        faction: 'neutral',
        ship_count: 9,
        model_type: 'valor',
        ...at,
      };
      const fleet = dbToFleet({ ...row, composition } as unknown as DbFleet);
      const { table } = await load([]);
      const ship = { catalogId: 'x', name: 'X', shipClass: 'Y', modelType: null, quantity: 1 };
      await expect(saveFleet({ ...fleet, composition: [ship] }, 'uid', fleet)).rejects.toThrow(
        kind,
      );
      await expect(saveFleet({ ...fleet, shipCount: 5 }, 'uid', fleet)).resolves.toBeTruthy();
      expect(table.update.mock.calls).toEqual([[{ ship_count: 5 }]]);
    },
  );
});

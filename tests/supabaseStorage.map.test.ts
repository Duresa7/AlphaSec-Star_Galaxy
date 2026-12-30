import { it, expect, vi } from 'vitest';
import { loadCustomSystems, loadCustomFleets, loadSetting } from '@/data/supabaseStorage';

const from = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ supabaseConfigured: true, supabase: { from } }));

it.each([loadCustomSystems, loadCustomFleets])(
  'rejects failed map reads instead of returning an empty list (%s)',
  async (load) => {
    from.mockReturnValue({ select: async () => ({ data: null, error: new Error('offline') }) });
    await expect(load()).rejects.toThrow('offline');
  },
);

it('treats an unreadable setting as unset, so the map still opens', async () => {
  // PostgREST: single() reports zero rows as an error, maybeSingle() does not.
  const settings = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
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
    select: vi.fn().mockResolvedValue({
      data: [{ id: 'coruscant', updated_at: 'v1', planets: [] }],
      error: null,
    }),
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
      .mockResolvedValueOnce({ data: [raw], error: null })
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
});

it('rejects zero-row writes for fleets, deletes and timeline changes', async () => {
  const { saveFleet, deleteCustomFleet, deleteCustomSystem, updateSetting } =
    await import('@/data/supabaseStorage');
  const table = {
    select: vi
      .fn()
      .mockResolvedValueOnce({
        data: [{ id: 'fleet', updated_at: 'v1', ship_count: 20 }],
        error: null,
      })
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

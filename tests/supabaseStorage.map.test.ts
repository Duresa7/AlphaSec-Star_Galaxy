import { it, expect, vi } from 'vitest';
import { loadCustomSystems, loadCustomFleets } from '@/data/supabaseStorage';

const from = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ supabaseConfigured: true, supabase: { from } }));

it.each([loadCustomSystems, loadCustomFleets])(
  'rejects failed map reads instead of returning an empty list (%s)',
  async (load) => {
    from.mockReturnValue({ select: async () => ({ data: null, error: new Error('offline') }) });
    await expect(load()).rejects.toThrow('offline');
  },
);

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

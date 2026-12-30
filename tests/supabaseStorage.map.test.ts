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

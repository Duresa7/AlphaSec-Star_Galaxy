import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn());

vi.mock('@/lib/supabase', () => ({
  supabaseConfigured: true,
  supabase: { functions: { invoke } },
}));

import { sendPasswordResetEmail } from '@/data/supabaseStorage';

describe('sendPasswordResetEmail', () => {
  beforeEach(() => invoke.mockReset());

  it('asks the server to email the member, naming only their id', async () => {
    invoke.mockResolvedValue({ data: { success: true }, error: null });

    expect(await sendPasswordResetEmail('member-1')).toEqual({ error: null });
    expect(invoke).toHaveBeenCalledWith('send-password-reset', { body: { userId: 'member-1' } });
  });

  it("passes on the server's reason for a refusal", async () => {
    const refusal = new Response(JSON.stringify({ error: 'Google only.' }), { status: 409 });
    invoke.mockResolvedValue({ data: null, error: new FunctionsHttpError(refusal) });

    expect(await sendPasswordResetEmail('member-1')).toEqual({ error: 'Google only.' });
  });

  it('falls back to a general message when the server gives no reason', async () => {
    invoke.mockResolvedValue({ data: null, error: new FunctionsFetchError(new Error('offline')) });

    expect(await sendPasswordResetEmail('member-1')).toEqual({
      error: "We couldn't send the reset email. Check your connection and try again.",
    });
  });
});

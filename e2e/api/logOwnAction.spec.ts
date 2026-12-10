import { expect, test } from '@playwright/test';
import { anonClient, auditRowsFor, createMember, signedInClient } from '../support/supabase';

test.describe('log_own_action', () => {
  test('records an allowlisted action against the caller', async () => {
    const member = await createMember();
    const { client } = await signedInClient(member.email, member.password);

    const { error } = await client.rpc('log_own_action', {
      p_action: 'password_changed',
      p_details: null,
    });

    expect(error).toBeNull();
    expect(await auditRowsFor(member.id)).toEqual([
      expect.objectContaining({
        user_id: member.id,
        entity_id: member.id,
        action: 'password_changed',
      }),
    ]);
  });

  test('refuses actions outside the allowlist', async () => {
    const member = await createMember();
    const { client } = await signedInClient(member.email, member.password);

    const { error } = await client.rpc('log_own_action', {
      p_action: 'role_changed',
      p_details: null,
    });

    expect(error?.message).toContain('cannot be recorded by members');
    expect(await auditRowsFor(member.id)).toEqual([]);
  });

  test('always attributes the entry to the caller', async () => {
    const member = await createMember();
    const other = await createMember();
    const { client } = await signedInClient(member.email, member.password);

    const withTarget = await client.rpc('log_own_action', {
      p_action: 'email_changed',
      p_details: null,
      p_user_id: other.id,
    });
    const withDetails = await client.rpc('log_own_action', {
      p_action: 'email_changed',
      p_details: { user_id: other.id },
    });

    expect(withTarget.error).not.toBeNull();
    expect(withDetails.error).toBeNull();
    expect(await auditRowsFor(other.id)).toEqual([]);
    expect(await auditRowsFor(member.id)).toEqual([
      expect.objectContaining({ user_id: member.id, entity_id: member.id }),
    ]);
  });

  test('refuses signed-out callers', async () => {
    const { error } = await anonClient().rpc('log_own_action', {
      p_action: 'password_changed',
      p_details: null,
    });

    expect(error?.code).toBe('42501');
  });
});

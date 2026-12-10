import { expect, test } from '@playwright/test';
import { accounts } from '../support/accounts';
import { waitForEmailTo } from '../support/mailpit';
import {
  accessTokenFor,
  auditRowsFor,
  createMember,
  createMemberWithRole,
  type TestMember,
} from '../support/supabase';

const APP_ORIGIN = 'http://127.0.0.1:5180';

async function sendResetEmail(accessToken: string | null, userId: string) {
  const response = await fetch(
    `${process.env.VITE_SUPABASE_URL}/functions/v1/send-password-reset`,
    {
      method: 'POST',
      headers: {
        Origin: APP_ORIGIN,
        'Content-Type': 'application/json',
        apikey: process.env.VITE_SUPABASE_ANON_KEY!,
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify({ userId }),
    },
  );
  return { status: response.status, body: await response.json() };
}

const asAdmin = () => accessTokenFor(accounts.admin.email);
const asBossman = () => accessTokenFor(accounts.bossman.email);

async function expectSentTo(target: TestMember, result: { status: number; body: unknown }) {
  expect(result).toEqual({ status: 200, body: { success: true } });
  expect((await waitForEmailTo(target.email)).HTML).toContain('/reset-password?token_hash=');
}

test.describe('send-password-reset', () => {
  test('an admin can send a reset to a member and a galaxy member', async () => {
    const member = await createMemberWithRole('user');
    const galaxyMember = await createMemberWithRole('galaxy_user');

    await expectSentTo(member, await sendResetEmail(await asAdmin(), member.id));
    await expectSentTo(galaxyMember, await sendResetEmail(await asAdmin(), galaxyMember.id));
  });

  test('an admin cannot send a reset to an admin or a bossman', async () => {
    const otherAdmin = await createMemberWithRole('admin');
    const otherBossman = await createMemberWithRole('bossman');

    expect((await sendResetEmail(await asAdmin(), otherAdmin.id)).status).toBe(403);
    expect((await sendResetEmail(await asAdmin(), otherBossman.id)).status).toBe(403);
  });

  test('a bossman can send a reset to anyone else', async () => {
    const otherAdmin = await createMemberWithRole('admin');
    const otherBossman = await createMemberWithRole('bossman');

    const member = await createMemberWithRole('user');
    const galaxyMember = await createMemberWithRole('galaxy_user');

    await expectSentTo(otherAdmin, await sendResetEmail(await asBossman(), otherAdmin.id));
    await expectSentTo(otherBossman, await sendResetEmail(await asBossman(), otherBossman.id));
    await expectSentTo(member, await sendResetEmail(await asBossman(), member.id));
    await expectSentTo(galaxyMember, await sendResetEmail(await asBossman(), galaxyMember.id));
  });

  test('nobody can send a reset to themselves', async () => {
    const admin = await createMemberWithRole('admin');
    const bossman = await createMemberWithRole('bossman');

    for (const self of [admin, bossman]) {
      const token = await accessTokenFor(self.email, self.password);
      expect((await sendResetEmail(token, self.id)).status).toBe(403);
    }
  });

  test('members and signed-out callers are refused', async () => {
    const member = await createMember();
    const target = await createMember();

    const asMember = await sendResetEmail(
      await accessTokenFor(member.email, member.password),
      target.id,
    );
    expect(asMember.status).toBe(403);
    expect((await sendResetEmail(null, target.id)).status).toBe(401);
    expect((await sendResetEmail('not-a-valid-token', target.id)).status).toBe(401);
  });

  test('a Google-only account gets a clear refusal', async () => {
    const google = await sendResetEmail(await asBossman(), accounts.googleMember.id);

    expect(google.status).toBe(409);
    expect(google.body.error).toMatch(/Google/);
  });

  test('a repeat send within a minute is refused with a clear message', async () => {
    const member = await createMember();

    await expectSentTo(member, await sendResetEmail(await asAdmin(), member.id));
    const repeat = await sendResetEmail(await asAdmin(), member.id);

    expect(repeat.status).toBe(429);
    expect(repeat.body.error).toMatch(/moments ago/);
    expect(JSON.stringify(repeat.body)).not.toMatch(new RegExp(`${member.email}|token_hash`));
  });

  test('the response never reveals the address and every send is audited', async () => {
    const member = await createMember();

    const result = await sendResetEmail(await asAdmin(), member.id);

    expect(JSON.stringify(result.body)).not.toContain(member.email);
    expect(await auditRowsFor(member.id)).toEqual([
      expect.objectContaining({ action: 'password_reset_sent', entity_id: member.id }),
    ]);
  });
});

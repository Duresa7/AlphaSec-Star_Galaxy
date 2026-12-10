import { expect, test } from '@playwright/test';
import { accounts, SEEDED_PASSWORD } from '../support/accounts';
import { anonClient, createMember, TEST_CAPTCHA_TOKEN } from '../support/supabase';

test('public sign-in, sign-up and recovery are refused without a CAPTCHA token', async () => {
  const auth = anonClient().auth;
  const email = accounts.member.email;

  const results = [
    await auth.signInWithPassword({ email, password: SEEDED_PASSWORD }),
    await auth.signUp({ email: `captcha-${Date.now()}@example.com`, password: SEEDED_PASSWORD }),
    await auth.resetPasswordForEmail(email),
  ];

  expect(results.map((result) => result.error?.code)).toEqual([
    'captcha_failed',
    'captcha_failed',
    'captcha_failed',
  ]);
});

test('public sign-in, sign-up and recovery go through with a CAPTCHA token', async () => {
  const auth = anonClient().auth;
  const member = await createMember();

  const results = [
    await auth.signUp({
      email: `captcha-${Date.now()}@example.com`,
      password: SEEDED_PASSWORD,
      options: { captchaToken: TEST_CAPTCHA_TOKEN },
    }),
    await auth.resetPasswordForEmail(member.email, { captchaToken: TEST_CAPTCHA_TOKEN }),
    await auth.signInWithPassword({
      email: member.email,
      password: member.password,
      options: { captchaToken: TEST_CAPTCHA_TOKEN },
    }),
  ];

  expect(results.map((result) => result.error)).toEqual([null, null, null]);
});

import { expect, test } from '@playwright/test';
import { anonClient, createMember, signedInClient } from '../support/supabase';

const NEW_PASSWORD = 'Changed-Passw0rd!';

test('a password change needs the correct current password', async () => {
  const member = await createMember();
  const { client } = await signedInClient(member.email, member.password);

  const withoutCurrent = await client.auth.updateUser({ password: NEW_PASSWORD });
  expect(withoutCurrent.error?.code).toBe('current_password_required');

  const withWrongCurrent = await client.auth.updateUser({
    password: NEW_PASSWORD,
    current_password: 'Wrong-Passw0rd!',
  });
  expect(withWrongCurrent.error?.code).toBe('current_password_invalid');

  const withCurrent = await client.auth.updateUser({
    password: NEW_PASSWORD,
    current_password: member.password,
  });
  expect(withCurrent.error).toBeNull();

  const signIn = await anonClient().auth.signInWithPassword({
    email: member.email,
    password: NEW_PASSWORD,
  });
  expect(signIn.error).toBeNull();
});

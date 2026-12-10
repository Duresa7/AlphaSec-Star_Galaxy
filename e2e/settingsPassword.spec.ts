import { expect, test } from './support/test';
import { signInThroughModal } from './support/signIn';
import { auditRowsFor, createMember, type TestMember } from './support/supabase';
import type { Page } from '@playwright/test';

const NEW_PASSWORD = 'Changed-Passw0rd!';

async function changePasswordInSettings(page: Page, member: TestMember, currentPassword: string) {
  await signInThroughModal(page, member.email, member.password);
  await page.goto('/settings');
  await page.getByPlaceholder('Your current password').fill(currentPassword);
  await page.getByPlaceholder('Min 8 chars, mixed case, digit, special').fill(NEW_PASSWORD);
  await page.getByPlaceholder('Re-enter new password').fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Update Password' }).click();
}

test('a member changes their password in Settings and signs in with it', async ({
  page,
  browser,
}) => {
  const member = await createMember();

  await changePasswordInSettings(page, member, member.password);
  await expect(page.getByText('Password updated successfully.')).toBeVisible();
  expect(await auditRowsFor(member.id)).toEqual([
    expect.objectContaining({ user_id: member.id, action: 'password_changed' }),
  ]);

  const freshPage = await (await browser.newContext()).newPage();
  await signInThroughModal(freshPage, member.email, NEW_PASSWORD);
});

test('Settings refuses a wrong current password', async ({ page }) => {
  const member = await createMember();

  await changePasswordInSettings(page, member, 'Wrong-Passw0rd!');

  await expect(page.getByText('Your current password is incorrect.')).toBeVisible();
});

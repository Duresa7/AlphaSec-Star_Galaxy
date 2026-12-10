import { expect, test } from './support/test';
import { accounts, SEEDED_PASSWORD } from './support/accounts';
import { firstLinkIn, waitForEmailTo } from './support/mailpit';
import { signInThroughModal } from './support/signIn';
import { auditRowsFor, createMember } from './support/supabase';

const NEW_PASSWORD = 'Admin-Reset-Passw0rd!';

test('an admin sends a reset email and the member sets a new password with it', async ({
  page,
  browser,
}) => {
  const member = await createMember();

  await signInThroughModal(page, accounts.admin.email, SEEDED_PASSWORD);
  await page.goto('/admin/users');
  const row = page.getByRole('row').filter({ hasText: member.displayName });
  await row.getByRole('button', { name: 'Send reset email' }).click();
  await expect(
    page.getByText(`Send ${member.displayName} a link to choose a new password?`),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Send email' }).click();
  await expect(row.getByRole('status')).toHaveText('Reset email sent.');
  await expect(page.getByText(member.email)).toHaveCount(0);

  const resetPage = await (await browser.newContext()).newPage();
  await resetPage.goto(firstLinkIn(await waitForEmailTo(member.email)));
  await resetPage.getByRole('button', { name: 'Continue' }).click();
  await resetPage.getByPlaceholder('New password', { exact: true }).fill(NEW_PASSWORD);
  await resetPage.getByPlaceholder('Re-enter new password').fill(NEW_PASSWORD);
  await resetPage.getByRole('button', { name: 'Set new password' }).click();
  await expect(resetPage.getByText('Your password has been reset.')).toBeVisible();

  const signInPage = await (await browser.newContext()).newPage();
  await signInThroughModal(signInPage, member.email, NEW_PASSWORD);

  expect(await auditRowsFor(member.id)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ action: 'password_reset_sent', user_id: accounts.admin.id }),
      expect.objectContaining({ action: 'password_reset_completed', user_id: member.id }),
    ]),
  );
});

import { expect, test } from './support/test';
import { accounts, SEEDED_PASSWORD } from './support/accounts';

test('a seeded member can sign in', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign In' }).click();

  await page.getByPlaceholder('you@example.com').fill(accounts.member.email);
  await page.getByPlaceholder('Your password').fill(SEEDED_PASSWORD);
  await page.locator('form').getByRole('button', { name: 'Sign In' }).click();

  await expect(page.getByText(accounts.member.displayName)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign Out' })).toBeVisible();
});

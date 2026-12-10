import { expect, test } from './support/test';
import { accounts, SEEDED_PASSWORD } from './support/accounts';
import { signInThroughModal } from './support/signIn';

test('a seeded member can sign in', async ({ page }) => {
  await signInThroughModal(page, accounts.member.email, SEEDED_PASSWORD);

  await expect(page.getByText(accounts.member.displayName)).toBeVisible();
});

import { expect, test } from './support/test';
import { waitForEmailTo } from './support/mailpit';

test('a sign-up confirmation email reaches the mail catcher', async ({ page }) => {
  const email = `new-member-${Date.now()}@example.com`;

  await page.goto('/');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await page.getByRole('button', { name: 'Sign Up' }).click();

  await page.getByPlaceholder('Your name').fill('New Member');
  await page.getByPlaceholder('you@example.com').fill(email);
  await page.getByPlaceholder('Min 8 chars, mixed case, digit, special').fill('NewMemb3r!pass');
  await page.getByPlaceholder('Re-enter password').fill('NewMemb3r!pass');
  await page.getByRole('button', { name: 'Create Account' }).click();

  const message = await waitForEmailTo(email);
  expect(message.Subject).toMatch(/confirm/i);
  expect(message.HTML).toContain('/auth/v1/verify');
});

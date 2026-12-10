import type { Browser, Page } from '@playwright/test';
import { expect, test } from './support/test';
import { firstLinkIn, waitForEmailTo } from './support/mailpit';
import { signInThroughModal } from './support/signIn';
import { auditRowsFor, createMember, signedInClient } from './support/supabase';

const NEW_PASSWORD = 'Recovered-Passw0rd!';

async function submitForgotForm(page: Page, email: string) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await page.getByPlaceholder('you@example.com').fill(email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('button', { name: /Send again in|Send reset link/ })).toBeEnabled({
    enabled: false,
  });
}

async function requestResetLink(page: Page, email: string): Promise<string> {
  await submitForgotForm(page, email);
  await expect(page.getByText(/If an account exists for that email/)).toBeVisible();
  return firstLinkIn(await waitForEmailTo(email));
}

// A separate browser context stands in for another device.
async function openOnAnotherDevice(browser: Browser, link: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto(link);
  await page.getByRole('button', { name: 'Continue' }).click();
  return page;
}

test('a member resets a forgotten password from a link opened on another device', async ({
  page,
  browser,
}) => {
  const member = await createMember();
  const otherSession = await signedInClient(member.email, member.password);

  const link = await requestResetLink(page, member.email);
  expect(link).toContain('/reset-password?token_hash=');

  const resetPage = await openOnAnotherDevice(browser, link);
  await resetPage.getByPlaceholder('New password', { exact: true }).fill(NEW_PASSWORD);
  await resetPage.getByPlaceholder('Re-enter new password').fill(NEW_PASSWORD);
  await resetPage.getByRole('button', { name: 'Set new password' }).click();
  await expect(resetPage.getByText('Your password has been reset.')).toBeVisible();
  await resetPage.getByRole('link', { name: 'Continue to AlphaSec' }).click();
  await expect(resetPage.getByRole('button', { name: 'Sign Out' })).toBeVisible();

  const refreshed = await otherSession.auth.refreshSession();
  expect(refreshed.error).not.toBeNull();
  expect(await auditRowsFor(member.id)).toEqual([
    expect.objectContaining({ action: 'password_reset_completed' }),
  ]);

  const signInPage = await (await browser.newContext()).newPage();
  await signInThroughModal(signInPage, member.email, NEW_PASSWORD);
});

test('a used reset link explains itself and offers a new one', async ({ page, browser }) => {
  const member = await createMember();
  const link = await requestResetLink(page, member.email);

  const firstUse = await openOnAnotherDevice(browser, link);
  await expect(firstUse.getByPlaceholder('New password', { exact: true })).toBeVisible();

  const secondUse = await openOnAnotherDevice(browser, link);
  await expect(
    secondUse.getByText('This reset link has expired or has already been used.'),
  ).toBeVisible();
  await secondUse.getByRole('button', { name: 'Request a new link' }).click();
  await expect(secondUse.getByRole('button', { name: 'Send reset link' })).toBeVisible();
});

test('the forgot form answers alike for real and unknown addresses, even on a quick repeat', async ({
  page,
}) => {
  const member = await createMember();
  const unknown = `nobody-${Date.now()}@example.com`;

  for (const email of [member.email, member.email, unknown, unknown]) {
    await submitForgotForm(page, email);
    await expect(page.getByText(/If an account exists for that email/)).toBeVisible();
    await expect(page.getByText(/Too many reset emails/)).toHaveCount(0);
  }
});

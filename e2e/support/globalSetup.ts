import { waitForEmailTo } from './mailpit';
import { anonClient, createMember, TEST_CAPTCHA_TOKEN } from './supabase';

const WARM_UP_TIMEOUT_MS = 30_000;

// Right after `supabase start` the auth server sends its built-in templates until it has
// fetched the project's own, so wait until a recovery email carries the project's link.
export default async function waitForProjectEmailTemplates(): Promise<void> {
  const deadline = Date.now() + WARM_UP_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const member = await createMember();
    const { error } = await anonClient().auth.resetPasswordForEmail(member.email, {
      captchaToken: TEST_CAPTCHA_TOKEN,
    });
    if (error) throw error;
    if ((await waitForEmailTo(member.email)).HTML.includes('/reset-password?token_hash=')) return;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }

  throw new Error(
    `The local auth server did not load supabase/templates within ${WARM_UP_TIMEOUT_MS / 1000}s`,
  );
}

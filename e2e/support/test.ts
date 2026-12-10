import { test as base } from '@playwright/test';
import { deleteAllEmails } from './mailpit';

export { expect } from '@playwright/test';

export const test = base.extend<{ isolateTest: void }>({
  isolateTest: [
    async ({ context }, use) => {
      // index.html loads Google Tag Manager; keep test traffic out of production analytics.
      await context.route(/googletagmanager\.com|google-analytics\.com/, (route) => route.abort());
      // So a test never reads an email left over from an earlier one.
      await deleteAllEmails();
      await use();
    },
    { auto: true },
  ],
});

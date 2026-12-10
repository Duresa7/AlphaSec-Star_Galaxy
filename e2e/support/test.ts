import { test as base } from '@playwright/test';

export { expect } from '@playwright/test';

// index.html loads Google Tag Manager; keep test traffic out of production analytics.
export const test = base.extend<{ blockAnalytics: void }>({
  blockAnalytics: [
    async ({ context }, use) => {
      await context.route(/googletagmanager\.com|google-analytics\.com/, (route) => route.abort());
      await use();
    },
    { auto: true },
  ],
});

# Alpha-Control

Alpha-Control is a React + TypeScript web application centered on an interactive 3D Star Wars galaxy map. It combines a public landing experience with authenticated map access, a news/blog surface, user settings, feedback collection, and admin tooling backed by Supabase.

## What It Is

The application has two main sides. The public side includes the landing page plus a content surface for news, blog, services, legal pages, and article reading. The authenticated side unlocks the galaxy map experience, settings, feedback submission, and role-based admin/editor tools.

At the center of the project is the interactive galaxy map. It is a 3D Star Wars sandbox where authenticated users can move through different map views, inspect systems and fleets, work with faction data, use timeline controls, and interact with a broader command-style interface built around the map.

The wider site wraps that map with a publishing and community layer. Articles can be displayed through the news surface, administrators can manage content and user-facing settings, and the project includes legal, profile, notification, and feedback flows that support the broader application rather than treating the map as a standalone demo.

From a product standpoint, this repository is a combined frontend for:

- A public-facing Star Wars themed homepage and content site
- A protected interactive galaxy management/map experience
- A lightweight publishing surface for articles and updates
- Admin tooling for audit visibility and user management

## Technology

The application is built with React, TypeScript, Vite, Three.js, React Three Fiber, Zustand, Supabase, Tailwind CSS, React Router, Framer Motion, and Tiptap.

## Local Backend and End-to-End Tests

A local copy of the Supabase backend runs in Docker, so auth and database changes can be tested without touching production. Its settings live in the gitignored `.env.localstack.local`, which overrides `.env`, and `dev:local` refuses to start unless the Supabase URL is local.

Requires Docker.

```sh
npm run local:start   # start the stack and write .env.localstack.local
npm run local:reset   # rebuild the database from the schema and seed the test accounts
npm run dev:local     # run the app against the stack at http://127.0.0.1:5180
npm run test:e2e      # run the Playwright tests (starts the app if needed)
npm run local:stop    # stop the stack
```

The first `npx playwright install chromium` downloads the test browser.

- **Schema:** `supabase/baseline.sql` (the schema before the first recorded migration), then every file in `supabase/migrations`, then `supabase/production_drift.sql` (changes production has that no migration records), then `supabase/seed.sql`.
- **Test accounts:** `member@`, `galaxy-member@`, `admin@` and `bossman@example.com` with the password `LocalPassw0rd!`, plus `google-member@example.com`, which has only a Google identity.
- **Email:** every email the stack sends is caught by Mailpit at http://127.0.0.1:54324. Tests read it through `e2e/support/mailpit.ts`.
- **Auth settings:** `supabase/config.jsonc` mirrors production's password rules, current-password and reauthentication requirements, link expiry, email interval and password-changed notification. CAPTCHA is on and uses Cloudflare's official Turnstile test keys, so sign-in, sign-up and forgot password need a token. The widget loads from Cloudflare, so the tests need internet access. Test helpers that call these endpoints directly send `TEST_CAPTCHA_TOKEN`.

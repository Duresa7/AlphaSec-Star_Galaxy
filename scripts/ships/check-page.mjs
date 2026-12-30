// Opens the review page headless, exercises it and saves screenshots.
//
//   node check-page.mjs <outDir>
//
// Runs its own server on port 5181 with no database settings and blocks analytics.
import console from 'node:console';
import process from 'node:process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = process.argv[2];
await mkdir(outDir, { recursive: true });
const server = await createServer({
  root,
  mode: 'ships-review',
  logLevel: 'error',
  server: { port: 5181, strictPort: true, host: '127.0.0.1', watch: null },
});
await server.listen();
const browser = await chromium.launch({
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const problems = [];
const hosts = new Set();
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.route(/googletagmanager|google-analytics/, (r) => r.abort());
  page.on('request', (r) => {
    const host = /^https?:\/\/([^/]+)/.exec(r.url())?.[1];
    if (host) hosts.add(host);
  });
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/googletagmanager|ERR_FAILED/.test(m.text()))
      problems.push(m.text());
  });
  const heading = (name) => page.getByRole('heading', { level: 2, name }).waitFor();
  const settle = async () => {
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(700);
  };
  const shot = async (name) => {
    await settle();
    await page.screenshot({ path: path.join(outDir, `${name}.png`) });
  };
  await page.goto('http://127.0.0.1:5181/prototypes/ships');
  await heading('Republic Frigate');
  await shot('page-1');
  const order = [
    'Thranta-class Corvette',
    'Valor-class Cruiser',
    'Sith Dreadnought',
    'Terminus-class Destroyer',
    'Interdictor-class Cruiser',
    'Hutt Cartel Cruiser',
  ];
  for (const [i, name] of order.entries()) {
    await page.keyboard.press('ArrowRight');
    await heading(name);
    await shot(`page-${i + 2}`);
  }
  await page.keyboard.press('ArrowRight');
  await heading('Republic Frigate');
  await page.keyboard.press('ArrowLeft');
  await heading('Hutt Cartel Cruiser');
  await page.getByText('New ship, nothing to compare').waitFor();
  await page.getByRole('button', { name: 'Sith Dreadnought' }).click();
  await heading('Sith Dreadnought');
  await page.getByRole('button', { name: 'Proposed lighting' }).click();
  await shot('proposed');
  await page.getByRole('button', { name: 'Compare with current' }).click();
  await page.getByText('On the site today').waitFor();
  await page.mouse.move(400, 450);
  await page.mouse.down();
  await page.mouse.move(620, 420, { steps: 8 });
  await page.mouse.up();
  await page.mouse.wheel(0, -300);
  await shot('compare');
  await page.getByRole('button', { name: 'Compare with current' }).click();
  await page.getByRole('button', { name: 'Fleet View lighting' }).click();
  await page.getByRole('button', { name: 'Reset view' }).click();
  await page.getByRole('button', { name: 'Show escorts' }).click();
  await shot('escorts');
  await page.getByRole('button', { name: 'Fleet builder previews' }).click();
  await page.waitForFunction(() => globalThis.document.querySelectorAll('canvas').length === 7);
  await shot('previews');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'View Valor-class Cruiser large' }).click();
  await heading('Valor-class Cruiser');
  await shot('phone');
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  await browser.close();
  await server.close();
}
console.log('hosts contacted:', [...hosts].join(', '));
console.log(
  problems.length ? `problems:\n${[...new Set(problems)].join('\n')}` : 'no console errors',
);
process.exitCode = failed || problems.length ? 1 : 0;

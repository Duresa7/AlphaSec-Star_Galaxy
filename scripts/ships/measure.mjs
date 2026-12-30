// Frame time and memory of live ships, on whichever graphics chip you choose.
//
//   node measure.mjs '<json list of views>' [seconds per view]
//   ADAPTER=0,113297   run on that chip (two halves of its LUID, decimal), such as an
//                      integrated one; without it the browser picks the fast one
//
// Draws a lead ship and two escorts at 1920 x 1080, as Fleet View does, as fast as the
// chip allows, and reads the graphics timer for the time spent on each frame.
import console from 'node:console';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const [list, seconds = '4'] = process.argv.slice(2);
const server = await createServer({
  root,
  mode: 'ships-measure',
  logLevel: 'error',
  cacheDir: path.join(root, 'scripts/ships/node_modules/.vite-measure'),
  optimizeDeps: { entries: [], include: ['three'] },
  server: { port: 5191, strictPort: true, host: '127.0.0.1', watch: null, hmr: false },
});
await server.listen();
const args = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'];
if (process.env.ADAPTER) args.push(`--use-adapter-luid=${process.env.ADAPTER}`);
const browser = await chromium.launch({ args });
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.goto('http://127.0.0.1:5191/scripts/ships/preview/live.html');
  await page.waitForFunction(() => globalThis.measure);
  for (const view of JSON.parse(list)) {
    const v = {
      ...view,
      url: `/scripts/ships/.cache/out/${view.detail ?? 'plain'}/${view.ship}.glb`,
    };
    v.escort = `/scripts/ships/.cache/out/${view.escortDetail ?? 'light'}/${view.ship}.glb`;
    const r = await page.evaluate(([x, s]) => globalThis.measure(x, s), [v, Number(seconds)]);
    console.log(JSON.stringify({ ship: view.ship, note: view.note, ...r }));
  }
} finally {
  await browser.close();
  await server.close();
}

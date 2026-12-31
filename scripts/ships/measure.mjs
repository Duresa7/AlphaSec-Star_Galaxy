// Frame time and memory of live ships, on whichever graphics chip you choose.
//
//   node measure.mjs '<json list of views>' [seconds per view]
//   GPU=integrated     draw on the integrated chip (see browser.mjs)
//
// Draws a lead ship and two escorts at 1920 x 1080, as Fleet View does, as fast as the
// chip allows, and reads the graphics timer for the time spent on each frame.
import console from 'node:console';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launch } from './browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const [list, seconds = '4'] = process.argv.slice(2);
const port = Number(process.env.MEASURE_PORT ?? 5191);
const server = await createServer({
  root,
  mode: 'ships-measure',
  logLevel: 'error',
  cacheDir: path.join(root, 'scripts/ships/node_modules/.vite-measure'),
  optimizeDeps: { entries: [], include: ['three'] },
  server: { port, strictPort: true, host: '127.0.0.1', watch: null, hmr: false },
});
await server.listen();
const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.goto(`http://127.0.0.1:${port}/scripts/ships/preview/live.html`);
  await page.waitForFunction(() => globalThis.measure);
  for (const view of JSON.parse(list)) {
    const v = { ...view };
    const file = (name, detail) => `/scripts/ships/.cache/out/${detail}/${name}.glb`;
    if (view.group) {
      v.group = view.group.map((name) => file(name, 'light'));
    } else {
      v.url = file(view.ship, view.detail ?? 'plain');
      v.escort = file(view.ship, view.escortDetail ?? 'light');
    }
    const r = await page.evaluate(([x, s]) => globalThis.measure(x, s), [v, Number(seconds)]);
    console.log(
      JSON.stringify({ ship: view.ship ?? `group of ${v.group.length}`, note: view.note, ...r }),
    );
  }
} finally {
  await browser.close();
  await server.close();
}

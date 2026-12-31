// Renders ships under the app's lights with headless Chromium.
//
//   node render.mjs <outDir> <sheet,sheet> [ship...]      sheets: angles, close, detail, lights, hero
//   node render.mjs <outDir> contact                all ships on one sheet
//
// Starts its own Vite server on port 5181 without database settings, then stops it.
import { Buffer } from 'node:buffer';
import console from 'node:console';
import process from 'node:process';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launch } from './browser.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const [outDir, sheetList, ...only] = process.argv.slice(2);
const source = process.env.SHIPS_DIR ?? 'public/models/fleet/v1/full';

const SHEETS = {
  angles: (url) => ({
    columns: 2,
    views: [
      { url, az: 40, el: 28, dist: 1.75 },
      { url, az: 205, el: 22, dist: 1.75 },
      { url, az: 90, el: 4, dist: 1.85 },
      { url, az: 0.1, el: 89, dist: 2.0 },
      { url, az: 30, el: -35, dist: 1.75 },
      { url, az: 12, el: 8, dist: 1.5 },
    ],
  }),
  close: (url) => ({
    columns: 2,
    views: [
      { url, az: 50, el: 30, dist: 0.62, target: [0, 0.02, 0.18] },
      { url, az: 200, el: 25, dist: 0.62, target: [0, 0.02, -0.3] },
      { url, az: 110, el: 18, dist: 0.5, target: [0.05, 0, -0.1] },
      { url, az: 35, el: 20, dist: 0.62, target: [0, 0.05, -0.2], light: 'proposed' },
    ],
  }),
  // quarter views cropped tight on what a visitor zooms into
  detail: (url) => ({
    columns: 2,
    views: [
      { url, az: 20, el: 14, dist: 0.7, target: [0, 0, 0.36] },
      { url, az: 165, el: 10, dist: 0.6, target: [0, 0, -0.42] },
      { url, az: 60, el: -25, dist: 0.8, target: [0, -0.04, 0] },
      { url, az: 300, el: 45, dist: 0.7, target: [0, 0.03, 0.05] },
    ],
  }),
  lights: (url) => ({
    columns: 2,
    views: ['fleet', 'fleetNoEnv', 'card', 'proposed'].map((light) => ({
      url,
      az: 40,
      el: 26,
      dist: 1.6,
      light,
      center: true,
    })),
  }),
  hero: (url) => ({
    columns: 1,
    views: [{ url, az: 40, el: 24, dist: 1.75, w: 1920, h: 1080, light: 'proposed', fov: 30 }],
  }),
};

const LABELS = {
  republic_frigate: 'Republic Frigate',
  thranta_corvette: 'Thranta-class Corvette',
  valor_cruiser: 'Valor-class Cruiser',
  sith_dreadnought: 'Sith Dreadnought',
  terminus_destroyer: 'Terminus-class Destroyer',
  interdictor_cruiser: 'Interdictor-class Cruiser',
  hutt_cartel_cruiser: 'Hutt Cartel Cruiser',
  star_guard_fighter: 'FT-8 Star Guard',
  supremacy_fighter: 'Supremacy-class Starfighter',
  extinction_bomber: 'B28 Extinction-class Bomber',
  imperial_shuttle: 'Imperial Shuttle',
};
/** Every ship once in Fleet View light and once in the proposed light. */
const contact = () => ({
  columns: 4,
  views: Object.entries(LABELS).flatMap(([name, label]) =>
    ['fleet', 'proposed'].map((light) => ({
      url: `/${source}/${name}.glb`,
      az: 40,
      el: 24,
      dist: 1.55,
      w: 800,
      h: 500,
      light,
      label: `${label}, ${light === 'fleet' ? 'Fleet View' : 'proposed'} light`,
    })),
  ),
});

const server = await createServer({
  root,
  mode: 'ships-render',
  logLevel: 'error',
  optimizeDeps: { entries: [], include: ['three'] },
  server: { port: 5181, strictPort: true, host: '127.0.0.1', watch: null },
});
await server.listen();
const browser = await launch();
try {
  await mkdir(outDir, { recursive: true });
  const names = only.length
    ? only
    : (await readdir(path.join(root, source)))
        .filter((f) => f.endsWith('.glb'))
        .map((f) => f.slice(0, -4));
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page:', e.message));
  page.on('console', (m) => m.type() === 'error' && console.error('console:', m.text()));
  await page.goto('http://127.0.0.1:5181/scripts/ships/preview/index.html');
  await page.waitForFunction(() => globalThis.sheet && globalThis.ready.then(() => true));
  if (sheetList === 'contact') {
    const data = await page.evaluate((s) => globalThis.sheet(s), contact());
    const file = path.join(outDir, 'contact_sheet.png');
    await writeFile(file, Buffer.from(data.split(',')[1], 'base64'));
    console.log(file);
    names.length = 0;
  }
  for (const name of names) {
    for (const sheet of sheetList.split(',')) {
      const data = await page.evaluate(
        (s) => globalThis.sheet(s),
        SHEETS[sheet](`/${source}/${name}.glb`),
      );
      const file = path.join(outDir, `${name}_${sheet}.png`);
      await writeFile(file, Buffer.from(data.split(',')[1], 'base64'));
      console.log(file);
    }
  }
} finally {
  await browser.close();
  await server.close();
}

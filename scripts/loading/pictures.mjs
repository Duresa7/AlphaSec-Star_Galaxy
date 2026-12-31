// The pictures of ships on the loading screen, taken from the ships of the map.
//
//   node scripts/loading/pictures.mjs [name ...]   such as sith; without any, all of them
//
// What is in a picture stands in shots.json. Every picture is a sky and up to four layers of ships,
// which move on their own: those far away, the leading ship, what glows on it, and those close by.
// It prints which way the ships fly, for src/components/map/arrival/pictures.ts.
//
// Uses the tools of the ship scripts: run `npm ci` in scripts/ships first.
import console from 'node:console';
import { Buffer } from 'node:buffer';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { launch } from '../ships/browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sharp = createRequire(path.join(root, 'scripts/ships/'))('sharp');
const out = path.join(root, 'src/components/map/arrival/pictures');
const SIZE = { width: 2000, height: 1125 };
/** Light weaker than this is noise. */
const DARK = 3;

const shots = JSON.parse(await readFile(path.join(root, 'scripts/loading/shots.json'), 'utf8'));
const only = process.argv.slice(2);
await mkdir(out, { recursive: true });

const raw = async (png) =>
  (await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })).data;
const save = async (name, pixels, quality) => {
  const image = Buffer.isBuffer(pixels)
    ? sharp(pixels)
    : sharp(Buffer.from(pixels.buffer), { raw: { ...SIZE, channels: 4 } });
  const { size } = await image
    .webp({ quality, alphaQuality: 90, effort: 6 })
    .toFile(path.join(out, `${name}.webp`));
  console.log(name, `${(size / 1024).toFixed(0)} KB`);
};

/** What a lit ship adds to an unlit one, as a layer of its own that can be laid over anything. */
function glowOf(hull, lit) {
  const glow = new Uint8ClampedArray(lit.length);
  for (let i = 0; i < lit.length; i += 4) {
    const added = [0, 1, 2].map((c) => Math.max(0, lit[i + c] - (hull[i + c] * hull[i + 3]) / 255));
    const most = Math.max(...added);
    if (most < DARK) continue;
    for (const c of [0, 1, 2]) glow[i + c] = (added[c] / most) * 255;
    glow[i + 3] = most;
  }
  return glow;
}

/** One layer over another. */
function over(top, below) {
  const mixed = new Uint8ClampedArray(top.length);
  for (let i = 0; i < top.length; i += 4) {
    const [a, b] = [top[i + 3] / 255, below[i + 3] / 255];
    const alpha = a + b * (1 - a);
    for (const c of [0, 1, 2])
      if (alpha) mixed[i + c] = (top[i + c] * a + below[i + c] * b * (1 - a)) / alpha;
    mixed[i + 3] = alpha * 255;
  }
  return mixed;
}

const server = await createServer({
  configFile: false,
  root,
  plugins: [react()],
  resolve: { alias: { '@': '/src' } },
  logLevel: 'error',
  cacheDir: path.join(root, 'node_modules/.vite-loading'),
  server: { port: 5193, strictPort: true, host: '127.0.0.1', watch: null, hmr: false },
});
await server.listen();
const browser = await launch();
try {
  const page = await browser.newPage({ viewport: SIZE });
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.goto('http://127.0.0.1:5193/scripts/loading/pictures.html');
  await page.waitForFunction(() => globalThis.show);
  const take = async (...what) => {
    await page.evaluate((args) => globalThis.show(...args), what);
    return page.screenshot({ omitBackground: true });
  };
  for (const [name, { ships }] of Object.entries(shots)) {
    if (only.length && !only.includes(name)) continue;
    await save(`${name}-sky`, await take(name, 'sky', false), 80);
    for (const layer of new Set(ships.map((ship) => ship.layer))) {
      const hull = await raw(await take(name, layer, false));
      const glow = glowOf(hull, await raw(await take(name, layer, true)));
      if (layer === 'lead') {
        await save(`${name}-lead`, new Uint8ClampedArray(hull), 84);
        await save(`${name}-glow`, glow, 80);
      } else await save(`${name}-${layer}`, over(glow, hull), 82);
    }
    console.log(name, JSON.stringify(await page.evaluate((n) => globalThis.heading(n), name)));
  }
} finally {
  await browser.close();
  await server.close();
}

// Pictures of the ships and planets for the map, taken from the models the app shows up close.
//
//   node markers.mjs [name ...]   such as republic_frigate or korriban; without names, all of them
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import sharp from 'sharp';
import { createServer } from 'vite';
import { launch } from './browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** Pixels along each side, which is sharp at the largest size a marker gets. */
const SIDE = 384;

const only = process.argv.slice(2);
const pixels = (data) =>
  sharp(Buffer.from(data.split(',')[1], 'base64'))
    .resize(SIDE, SIDE)
    .ensureAlpha()
    .raw()
    .toBuffer();

/** The cut-out, with whatever glows beyond its edges as see-through colour. */
async function merge({ cutOut, onBlack }) {
  const [shape, light] = await Promise.all([pixels(cutOut), pixels(onBlack)]);
  for (let i = 0; i < shape.length; i += 4) {
    const alpha = Math.max(shape[i + 3], light[i], light[i + 1], light[i + 2]);
    for (let c = 0; c < 3; c++) shape[i + c] = alpha && (light[i + c] * 255) / alpha;
    shape[i + 3] = alpha;
  }
  return sharp(shape, { raw: { width: SIDE, height: SIDE, channels: 4 } })
    .webp({ quality: 84, alphaQuality: 88 })
    .toBuffer();
}

const server = await createServer({
  configFile: false,
  root,
  plugins: [react()],
  resolve: { alias: { '@': '/src' } },
  mode: 'ships-markers',
  logLevel: 'error',
  cacheDir: path.join(root, 'scripts/ships/node_modules/.vite-markers'),
  server: { port: 5193, strictPort: true, host: '127.0.0.1', watch: null, hmr: false },
});
await server.listen();
const browser = await launch();
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.goto('http://127.0.0.1:5193/scripts/ships/preview/marker.html');
  await page.waitForFunction(() => globalThis.picture);
  for (const file of await page.evaluate(() => globalThis.files)) {
    if (only.length && !only.includes(path.basename(file, '.webp'))) continue;
    const taken = await page.evaluate((name) => globalThis.picture(name), file);
    const image = await merge(taken);
    const target = path.join(root, 'public', file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, image);
    console.log(file, image.length);
  }
} finally {
  await browser.close();
  await server.close();
}

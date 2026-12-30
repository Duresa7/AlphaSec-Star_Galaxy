// Pictures for the fleet cards, from the same camera and lights as the live preview.
//
//   node stills.mjs     reads src/prototypes/ships/models, writes models/stills
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const models = path.join(root, 'src/prototypes/ships/models');
const ships = [
  'sith_dreadnought',
  'republic_frigate',
  'thranta_corvette',
  'valor_cruiser',
  'terminus_destroyer',
  'interdictor_cruiser',
  'hutt_cartel_cruiser',
];
const server = await createServer({
  root,
  mode: 'ships-stills',
  logLevel: 'error',
  cacheDir: path.join(root, 'scripts/ships/node_modules/.vite-stills'),
  optimizeDeps: { entries: [], include: ['three'] },
  server: { port: 5193, strictPort: true, host: '127.0.0.1', watch: null, hmr: false },
});
await server.listen();
const browser = await chromium.launch({
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.goto('http://127.0.0.1:5193/scripts/ships/preview/live.html');
  await page.waitForFunction(() => globalThis.card);
  await mkdir(path.join(models, 'stills'), { recursive: true });
  for (const ship of ships) {
    const stage = ['light', 'shape', 'earlier'].find((s) =>
      existsSync(path.join(models, s, `${ship}.glb`)),
    );
    const data = await page.evaluate(
      (url) => globalThis.card(url),
      `/src/prototypes/ships/models/${stage}/${ship}.glb`,
    );
    await sharp(Buffer.from(data.split(',')[1], 'base64'))
      .webp({ quality: 84, alphaQuality: 90 })
      .toBuffer()
      .then((image) => writeFile(path.join(models, 'stills', `${ship}.webp`), image));
    console.log(stage, ship);
  }
} finally {
  await browser.close();
  await server.close();
}

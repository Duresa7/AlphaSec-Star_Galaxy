// Pictures for the ship lists, taken from the app's own live preview.
//
//   node stills.mjs [ship ...]   such as republic_frigate; without names, every ship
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
const only = process.argv.slice(2);
const server = await createServer({
  configFile: false,
  root,
  plugins: [react()],
  resolve: { alias: { '@': '/src' } },
  mode: 'ships-stills',
  logLevel: 'error',
  cacheDir: path.join(root, 'scripts/ships/node_modules/.vite-stills'),
  server: { port: 5193, strictPort: true, host: '127.0.0.1', watch: null, hmr: false },
});
await server.listen();
const browser = await launch();
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.goto('http://127.0.0.1:5193/scripts/ships/preview/still.html');
  await page.waitForFunction(() => globalThis.still);
  for (const file of await page.evaluate(() => globalThis.files)) {
    if (only.length && !only.includes(path.basename(file, '.webp'))) continue;
    const data = await page.evaluate((name) => globalThis.still(name), file);
    const image = await sharp(Buffer.from(data.split(',')[1], 'base64'))
      .webp({ quality: 86, alphaQuality: 90 })
      .toBuffer();
    const target = path.join(root, 'public', file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, image);
    console.log(file, image.length);
  }
} finally {
  await browser.close();
  await server.close();
}

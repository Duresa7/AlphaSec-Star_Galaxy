// The small pictures of the detailed worlds in the planet builder, taken from the worlds themselves.
//
//   node scripts/planets/tiles.mjs [id ...]   such as canyon-desert; without any, all of them
//
// Uses the tools of the ship scripts: run `npm ci` in scripts/ships first.
import console from 'node:console';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';
import { launch } from '../ships/browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sharp = createRequire(path.join(root, 'scripts/ships/'))('sharp');
const SIDE = 192;

const only = process.argv.slice(2);
const server = await createServer({
  configFile: false,
  root,
  plugins: [react()],
  resolve: { alias: { '@': '/src' } },
  logLevel: 'error',
  cacheDir: path.join(root, 'node_modules/.vite-tiles'),
  server: { port: 5194, strictPort: true, host: '127.0.0.1', watch: null, hmr: false },
});
await server.listen();
const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 768, height: 768 } });
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.goto('http://127.0.0.1:5194/scripts/planets/tiles.html');
  await page.waitForFunction(() => globalThis.tiles);
  for (const id of await page.evaluate(() => globalThis.tiles)) {
    if (only.length && !only.includes(id)) continue;
    await page.evaluate((name) => globalThis.show(name), id);
    const picture = await page.screenshot({ omitBackground: true });
    const file = path.join(root, 'public/models/planets/worlds/v1', `${id}.webp`);
    const { size } = await sharp(picture).resize(SIDE, SIDE).webp({ quality: 84 }).toFile(file);
    console.log(id, `${(size / 1024).toFixed(1)} KB`);
  }
} finally {
  await browser.close();
  await server.close();
}

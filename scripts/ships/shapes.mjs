// Grey renders of raw ship shapes from exact cameras.
//
//   node shapes.mjs <jobs.json>   a list of { ship, frame, eye, right, up, back, fov, w, h, out }
//
// Cameras are given in the model scripts' own axes, so a view worked out from a
// reference picture can be used as it is.
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const jobs = JSON.parse(await readFile(process.argv[2], 'utf8'));
const server = await createServer({
  root,
  mode: 'ships-shapes',
  logLevel: 'error',
  cacheDir: path.join(root, 'scripts/ships/node_modules/.vite-shapes'),
  optimizeDeps: { entries: [], include: ['three'] },
  server: { port: 5192, strictPort: true, host: '127.0.0.1', watch: null, hmr: false },
});
await server.listen();
const browser = await chromium.launch({
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.goto('http://127.0.0.1:5192/scripts/ships/preview/shape.html');
  await page.waitForFunction(() => globalThis.shape);
  for (const job of jobs) {
    const data = await page.evaluate((v) => globalThis.shape(v), {
      url: `/scripts/ships/.cache/raw/shapes/${job.ship}.glb`,
      ...job,
    });
    await mkdir(path.dirname(job.out), { recursive: true });
    await writeFile(job.out, Buffer.from(data.split(',')[1], 'base64'));
  }
} finally {
  await browser.close();
  await server.close();
}

// Grey renders of raw ship shapes from exact cameras.
//
//   node shapes.mjs <jobs.json>   a list of { ship, frame, eye, right, up, back, fov, w, h, out }
//
// Cameras are given in the model scripts' own axes, so a view worked out from a
// reference picture can be used as it is. LIVE=1 draws the packed ship from .cache/out/full
// in its own paint with engines and lamps instead. Set SHAPES_PORT if port 5192 is busy.
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launch } from './browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const port = Number(process.env.SHAPES_PORT ?? 5192);
const jobs = JSON.parse(await readFile(process.argv[2], 'utf8'));
const server = await createServer({
  root,
  mode: 'ships-shapes',
  logLevel: 'error',
  cacheDir: path.join(root, 'scripts/ships/node_modules/.vite-shapes'),
  optimizeDeps: { entries: [], include: ['three'] },
  server: {
    port,
    strictPort: true,
    host: '127.0.0.1',
    watch: null,
    hmr: false,
  },
});
await server.listen();
const browser = await launch();
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.goto(`http://127.0.0.1:${port}/scripts/ships/preview/shape.html`);
  await page.waitForFunction(() => globalThis.shape);
  const painted = process.env.LIVE && (await browser.newPage());
  if (painted) {
    await painted.goto(`http://127.0.0.1:${port}/scripts/ships/preview/live.html`);
    await painted.waitForFunction(() => globalThis.frame);
  }
  for (const job of jobs) {
    if (painted && !job.mask) {
      const url = `/scripts/ships/.cache/out/full/${job.ship}.glb`;
      const shot = await painted.evaluate((v) => globalThis.frame(v), { ...job, url });
      await mkdir(path.dirname(job.out), { recursive: true });
      await writeFile(job.out, Buffer.from(shot.split(',')[1], 'base64'));
      continue;
    }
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

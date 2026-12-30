// Pictures and clips of ships with their live effects, at exact moments in time.
//
//   node live.mjs <outFile.png> <columns> '<json list of views>'
//   node live.mjs <outFile.mp4> <seconds> '<json list with one view; "spin" turns the camera>'
//
// Uses its own Vite server on port 5190 and its own cache, so it never disturbs a
// review page that is already open.
import { spawn } from 'node:child_process';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const [outFile, amount, list] = process.argv.slice(2);
const views = JSON.parse(list).map((v) => ({
  ...v,
  url: v.url ?? `/scripts/ships/.cache/out/${v.detail ?? 'plain'}/${v.ship}.glb`,
  quality: v.quality ?? (v.detail === 'light' ? 'light' : 'full'),
}));
await mkdir(path.dirname(outFile), { recursive: true });
const server = await createServer({
  root,
  mode: 'ships-live',
  logLevel: 'error',
  cacheDir: path.join(root, 'scripts/ships/node_modules/.vite-live'),
  optimizeDeps: { entries: [], include: ['three'] },
  server: { port: 5190, strictPort: true, host: '127.0.0.1', watch: null, hmr: false },
});
await server.listen();
const browser = await chromium.launch({
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page:', e.message));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.error(m.text()));
  await page.goto('http://127.0.0.1:5190/scripts/ships/preview/live.html');
  await page.waitForFunction(() => globalThis.frame);
  const draw = async (v) =>
    Buffer.from((await page.evaluate((x) => globalThis.frame(x), v)).split(',')[1], 'base64');
  if (outFile.endsWith('.png')) {
    const cells = [];
    for (const v of views) cells.push({ input: await draw(v), w: v.w ?? 900, h: v.h ?? 560 });
    const columns = Number(amount);
    const [w, h] = [cells[0].w, cells[0].h];
    await sharp({
      create: {
        width: w * Math.min(columns, cells.length),
        height: h * Math.ceil(cells.length / columns),
        channels: 3,
        background: '#030308',
      },
    })
      .composite(
        cells.map((c, i) => ({
          input: c.input,
          left: (i % columns) * w,
          top: Math.floor(i / columns) * h,
        })),
      )
      .png()
      .toFile(outFile);
  } else {
    const fps = 30;
    const frames = Math.round(Number(amount) * fps);
    const args = `-y -loglevel error -f image2pipe -framerate ${fps} -i - -c:v libx264 -crf 17 -pix_fmt yuv420p -movflags +faststart`;
    const encoder = spawn('ffmpeg', [...args.split(' '), outFile], {
      stdio: ['pipe', 'inherit', 'inherit'],
    });
    const per = frames / views.length;
    for (let i = 0; i < frames; i++) {
      const v = views[Math.min(views.length - 1, Math.floor(i / per))];
      const f = (i % per) / per;
      const shot = { ...v, az: v.az + (v.spin ?? 0) * f, time: (v.time ?? 3) + i / fps };
      if (!encoder.stdin.write(await draw(shot)))
        await new Promise((done) => encoder.stdin.once('drain', done));
    }
    encoder.stdin.end();
    await new Promise((done) => encoder.on('close', done));
  }
  console.log(outFile);
} finally {
  await browser.close();
  await server.close();
}

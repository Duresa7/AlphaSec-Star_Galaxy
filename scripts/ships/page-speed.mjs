// Frame rate of the real review page, escorts included, on a chosen graphics chip.
//
//   GPU=integrated node page-speed.mjs [ship ...]   such as valor-cruiser; the heaviest by default
import console from 'node:console';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launch } from './browser.mjs';

const ships = process.argv.length > 2 ? process.argv.slice(2) : ['hutt-cartel-cruiser'];
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
process.chdir(root);
const server = await createServer({
  root,
  mode: 'ships-review',
  logLevel: 'error',
  cacheDir: path.join(root, 'scripts/ships/node_modules/.vite-review'),
  server: { port: 5194, strictPort: true, host: '127.0.0.1', watch: null, hmr: false },
});
await server.listen();
const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.route(/googletagmanager|google-analytics/, (r) => r.abort());
  console.log(
    await page.evaluate(() => {
      const gl = globalThis.document.createElement('canvas').getContext('webgl2');
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      return gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
    }),
  );
  const measure = (note) =>
    page
      .evaluate(
        () =>
          new Promise((done) => {
            const times = [];
            let last = globalThis.performance.now();
            const step = (now) => {
              times.push(now - last);
              last = now;
              if (times.length < 240) globalThis.requestAnimationFrame(step);
              else {
                const total = times.reduce((a, b) => a + b);
                const slow = times.toSorted((a, b) => b - a)[Math.floor(times.length * 0.05)];
                const { width } = globalThis.document.querySelector('canvas');
                done({ fps: (times.length * 1000) / total, slow, width });
              }
            };
            globalThis.requestAnimationFrame(step);
          }),
      )
      .then((r) =>
        console.log(
          `${note}: ${r.fps.toFixed(0)} fps, slowest 5% of frames ${r.slow.toFixed(0)} ms, drawn ${r.width} wide`,
        ),
      );
  for (const ship of ships) {
    await page.goto(`http://127.0.0.1:5194/prototypes/ships?escorts=1&ship=${ship}`);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1500);
    console.log(ship);
    await measure('opening view');
    await page.mouse.move(700, 500);
    await page.mouse.down();
    await page.mouse.move(1650, 480, { steps: 20 });
    await page.mouse.up();
    await page.waitForTimeout(1500);
    await measure('from behind');
    for (let i = 0; i < 9; i++) await page.mouse.wheel(0, -300);
    await page.waitForTimeout(4000);
    await measure('as close as the page allows');
    await page.screenshot({ path: path.join(root, `scripts/ships/.cache/close-${ship}.png`) });
  }
} finally {
  await browser.close();
  await server.close();
}

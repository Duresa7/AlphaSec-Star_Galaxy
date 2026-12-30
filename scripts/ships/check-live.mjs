// Checks the LiveShip component with a crowd, a slow file and a missing file.
//
//   node check-live.mjs <outDir>
//   GPU=integrated     use that graphics chip (see browser.mjs)
//
// Uses the published models and its own server on port 5195, with no database settings.
import assert from 'node:assert/strict';
import console from 'node:console';
import process from 'node:process';
import { mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launch } from './browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.resolve(process.argv[2]);
await mkdir(outDir, { recursive: true });
const models = 'public/models/fleet/v1/light';
const urls = (await readdir(path.join(root, models))).map((f) => `/models/fleet/v1/light/${f}`);
const server = await createServer({
  root,
  mode: 'ships-many',
  logLevel: 'error',
  cacheDir: path.join(root, 'scripts/ships/node_modules/.vite-many'),
  optimizeDeps: { entries: ['scripts/ships/preview/many.html'] },
  server: { port: 5195, strictPort: true, host: '127.0.0.1', watch: null, hmr: false },
});
await server.listen();
const browser = await launch();
let failed = false;
const check = async (name, run) => {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  try {
    await page.goto('http://127.0.0.1:5195/scripts/ships/preview/many.html');
    await page.waitForFunction(() => globalThis.show);
    await run(page, problems);
    console.log(`pass  ${name}`);
  } catch (e) {
    failed = true;
    console.log(`FAIL  ${name}\n${e.stack}\n${problems.join('\n')}`);
  }
  await page.close();
};
const show = (page, ships) => page.evaluate((list) => globalThis.show(list), ships);
const state = (page) => page.evaluate(() => globalThis.state());
const until = async (page, ships) => {
  await page.waitForFunction((n) => globalThis.three && globalThis.state().ships === n, ships);
  await page.waitForTimeout(700);
  return state(page);
};
const crowd = (copies) => Array.from({ length: copies * 7 }, (_, i) => ({ url: urls[i % 7] }));

await check('a crowd shares its files, and leaves nothing behind', async (page, problems) => {
  await show(page, crowd(1));
  const seven = await until(page, 7);
  await show(page, crowd(6));
  const many = await until(page, 42);
  await page.screenshot({ path: path.join(outDir, 'crowd.png') });
  const fps = await page.evaluate(
    () =>
      new Promise((done) => {
        const start = globalThis.performance.now();
        let frames = 0;
        const step = (now) =>
          now - start > 2000
            ? done((frames * 1000) / (now - start))
            : (frames++, globalThis.requestAnimationFrame(step));
        globalThis.requestAnimationFrame(step);
      }),
  );
  const chip = await page.evaluate(() => {
    const gl = globalThis.three.gl.getContext();
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
  });
  console.log(`  ${chip}\n  7 ships ${JSON.stringify(seven)}\n  42 ships ${JSON.stringify(many)}`);
  console.log(`  42 ships at 1600 x 900: ${fps.toFixed(0)} frames a second`);
  assert.equal(many.moments, 42, 'every ship has its own moment');
  assert.equal(many.programs, seven.programs, 'more ships need no new shaders');
  assert.equal(many.textures, seven.textures, 'more ships need no new textures');
  // Only the flames and the lamps belong to one ship.
  assert.ok(many.geometries - seven.geometries <= 35 * 2, 'hulls are shared');
  for (let i = 0; i < 3; i++) {
    await show(page, crowd(1));
    await until(page, 7);
    await show(page, crowd(6));
    await until(page, 42);
  }
  await show(page, crowd(1));
  const after = await until(page, 7);
  assert.equal(after.geometries, seven.geometries, 'coming and going leaks no geometry');
  assert.equal(after.textures, seven.textures, 'or textures');
  assert.deepEqual(problems, []);
});

await check('a stand-in holds the place of a slow file', async (page, problems) => {
  let release;
  const held = new Promise((done) => (release = done));
  await page.route(`**${urls[0]}`, async (route) => {
    await held;
    await route.continue();
  });
  await show(page, [{ url: urls[0] }, { url: urls[1] }, { url: urls[2] }]);
  const before = await until(page, 2);
  await page.screenshot({ path: path.join(outDir, 'loading.png') });
  assert.equal(before.standIns, 1);
  release();
  const after = await until(page, 3);
  assert.equal(after.standIns, 0);
  assert.deepEqual(problems, []);
});

await check('missing and damaged files leave the others alone', async (page) => {
  await page.route('**/missing.glb', (route) => route.fulfill({ status: 404 }));
  await page.route('**/damaged.glb', (route) => route.fulfill({ body: 'not a ship' }));
  await show(page, [
    { url: urls[1] },
    { url: '/missing.glb' },
    { url: '/damaged.glb' },
    { url: urls[2] },
  ]);
  await until(page, 2);
  await page.waitForFunction(() => globalThis.errors.length >= 2);
  await page.waitForTimeout(500);
  const { standIns, ships, errors } = await state(page);
  await page.screenshot({ path: path.join(outDir, 'failure.png') });
  assert.deepEqual([ships, standIns], [2, 2]);
  assert.deepEqual(
    errors.toSorted(),
    ['/damaged.glb', '/missing.glb'],
    'each failure is told once',
  );
});

await browser.close();
await server.close();
process.exitCode = failed ? 1 : 0;

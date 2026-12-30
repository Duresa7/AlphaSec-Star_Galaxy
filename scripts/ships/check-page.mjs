// Opens the review page headless, exercises it and saves screenshots.
//
//   node check-page.mjs <outDir>
//   GPU=integrated     use that graphics chip (see browser.mjs)
//
// Runs its own server on port 5181 with no database settings and blocks analytics.
import assert from 'node:assert/strict';
import console from 'node:console';
import process from 'node:process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launch } from './browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.resolve(process.argv[2]);
process.chdir(root); // the page's styles are collected from the current folder
await mkdir(outDir, { recursive: true });
const server = await createServer({
  root,
  mode: 'ships-review',
  logLevel: 'error',
  cacheDir: path.join(root, 'scripts/ships/node_modules/.vite-review'),
  server: { port: 5181, strictPort: true, host: '127.0.0.1', watch: null, hmr: false },
});
await server.listen();
const browser = await launch();
const problems = [];
const hosts = new Set();
const address = 'http://127.0.0.1:5181/prototypes/ships';

/** Counts frames that drew something, so a paused stage shows as zero. */
function countDrawing() {
  let last = 0;
  globalThis.drawnFrames = 0;
  for (const name of ['drawElements', 'drawElementsInstanced', 'drawArrays']) {
    const draw = globalThis.WebGL2RenderingContext.prototype[name];
    globalThis.WebGL2RenderingContext.prototype[name] = function (...rest) {
      const now = globalThis.performance.now();
      if (now - last > 3) globalThis.drawnFrames += 1;
      last = now;
      return draw.apply(this, rest);
    };
  }
}

async function open(options = {}) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, ...options });
  await page.addInitScript(countDrawing);
  await page.route(/googletagmanager|google-analytics/, (r) => r.abort());
  page.on('request', (r) => {
    const host = /^https?:\/\/([^/]+)/.exec(r.url())?.[1];
    if (host) hosts.add(host);
  });
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/googletagmanager|ERR_FAILED/.test(m.text()))
      problems.push(m.text());
  });
  return page;
}
const settle = async (page) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(900);
};
const shot = async (page, name) => {
  await settle(page);
  await page.screenshot({ path: path.join(outDir, `${name}.png`) });
};
const heading = (page, name) => page.getByRole('heading', { level: 2, name }).waitFor();
const button = (page, name) => page.getByRole('button', { name, exact: true });
const drawn = async (page, ms = 1000) => {
  const before = await page.evaluate(() => globalThis.drawnFrames);
  await page.waitForTimeout(ms);
  return (await page.evaluate(() => globalThis.drawnFrames)) - before;
};

const checks = {
  async 'every ship opens, switches and comparison work'() {
    const page = await open();
    const models = [];
    page.on('request', (r) => r.resourceType() === 'fetch' && models.push(r.url()));
    await page.goto(address);
    await heading(page, 'Sith Dreadnought');
    await shot(page, 'dreadnought');
    const stage = await page.locator('canvas').boundingBox();
    assert.ok(stage.width > 1500 && stage.height > 600, 'the ship fills the page');
    assert.ok(
      !models.some((u) => /models\/(light|shape|earlier)\//.test(u)),
      'only the open ship loads',
    );
    await button(page, 'Effects off').click();
    await shot(page, 'dreadnought-effects-off');
    await button(page, 'Effects on').click();
    await button(page, 'Light version').click();
    await shot(page, 'dreadnought-light');
    await button(page, 'Full version').click();
    await button(page, 'Show escorts').click();
    await shot(page, 'dreadnought-escorts');
    await button(page, 'Show escorts').click();
    await button(page, 'Proposed lighting').click();
    await shot(page, 'dreadnought-proposed');
    await button(page, 'Compare with current').click();
    await page.getByText('On the site today').waitFor();
    await page.mouse.move(400, 450);
    await page.mouse.down();
    await page.mouse.move(620, 420, { steps: 8 });
    await page.mouse.up();
    await shot(page, 'dreadnought-compare');
    await button(page, 'Compare with current').click();
    for (const name of [
      'Republic Frigate',
      'Thranta-class Corvette',
      'Valor-class Cruiser',
      'Terminus-class Destroyer',
      'Interdictor-class Cruiser',
      'Hutt Cartel Cruiser',
    ]) {
      await page.keyboard.press('ArrowRight');
      await heading(page, name);
      await shot(page, name.split(/[- ]/)[0].toLowerCase());
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await shot(page, 'phone');
    await page.close();
  },
  async 'one live fleet card at a time'() {
    const page = await open();
    await page.goto(`${address}?page=previews`);
    await page.getByRole('heading', { name: 'Hutt Cartel Cruiser' }).waitFor();
    await settle(page);
    const canvases = () => page.locator('canvas').count();
    assert.equal(await canvases(), 0, 'cards start as pictures');
    await shot(page, 'cards-still');
    for (const id of ['sith-dreadnought', 'valor-cruiser', 'thranta-corvette']) {
      const label = {
        'sith-dreadnought': 'Sith Dreadnought',
        'valor-cruiser': 'Valor-class Cruiser',
      };
      const name = label[id] ?? 'Thranta-class Corvette';
      await button(page, `View ${name} large`).hover();
      await page.locator(`[data-live-preview="${id}"]`).waitFor();
      await page.waitForFunction(
        (ship) =>
          globalThis.document.querySelector(`[data-live-preview="${ship}"]`)?.style.opacity === '1',
        id,
      );
      assert.equal(await canvases(), 1, 'never more than one drawing surface');
      await shot(page, `cards-live-${id}`);
    }
    await page.mouse.move(5, 5);
    await page.waitForFunction(() => !globalThis.document.querySelector('canvas'));
    assert.equal(await drawn(page, 500), 0, 'nothing draws once the pointer leaves');
    await page.close();
  },
  async 'drawing stops when hidden or off screen'() {
    const page = await open();
    await page.goto(address);
    await heading(page, 'Sith Dreadnought');
    await settle(page);
    const running = await drawn(page);
    const hide = (hidden) =>
      page.evaluate((value) => {
        Object.defineProperty(globalThis.document, 'hidden', {
          configurable: true,
          get: () => value,
        });
        globalThis.document.dispatchEvent(new globalThis.Event('visibilitychange'));
      }, hidden);
    await hide(true);
    await page.waitForTimeout(200);
    const hidden = await drawn(page);
    await hide(false);
    await page.waitForTimeout(200);
    const back = await drawn(page);
    const move = (value) =>
      page.evaluate((v) => {
        globalThis.document.querySelector('main').style.transform = v;
      }, value);
    await move('translateY(-3000px)');
    await page.waitForTimeout(300);
    const away = await drawn(page);
    await move('');
    await page.waitForTimeout(300);
    const again = await drawn(page);
    console.log(
      `  frames per second: ${running}, hidden ${hidden}, back ${back}, off screen ${away}, back ${again}`,
    );
    assert.ok(running > 20 && back > 20 && again > 20, 'runs while visible');
    assert.equal(hidden, 0);
    assert.equal(away, 0);
    await page.close();
  },
  async 'reduced motion is lit and perfectly still'() {
    const change = async (reducedMotion) => {
      const page = await open({ reducedMotion });
      await page.goto(address);
      await heading(page, 'Sith Dreadnought');
      await settle(page);
      // look at the engines, where movement would show first
      await page.mouse.move(700, 400);
      await page.mouse.down();
      await page.mouse.move(1330, 400, { steps: 12 });
      await page.mouse.up();
      await page.waitForTimeout(1500);
      const clip = { x: 330, y: 160, width: 1000, height: 600 };
      const a = await page.screenshot({
        clip,
        path: path.join(outDir, `motion-${reducedMotion}.png`),
      });
      await page.waitForTimeout(1300);
      const b = await page.screenshot({ clip });
      const { default: sharp } = await import('sharp');
      const [x, y] = await Promise.all([a, b].map((i) => sharp(i).removeAlpha().raw().toBuffer()));
      let moved = 0;
      let bright = 0;
      for (let i = 0; i < x.length; i += 3) {
        if (
          Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) >
          24
        )
          moved++;
        if (x[i + 2] > 200) bright++;
      }
      await page.goto(`${address}?page=previews`);
      await page.getByRole('heading', { name: 'Hutt Cartel Cruiser' }).waitFor();
      await button(page, 'View Sith Dreadnought large').hover();
      await page.waitForTimeout(600);
      const cards = await page.locator('canvas').count();
      await page.close();
      return { moved, bright, cards };
    };
    const [live, still] = [await change('no-preference'), await change('reduce')];
    console.log(
      `  changed pixels: normal ${live.moved}, reduced ${still.moved}; lit pixels: ${live.bright}, ${still.bright}`,
    );
    assert.ok(live.moved > 300, 'effects move normally');
    assert.ok(still.moved < 20, 'nothing moves with reduced motion');
    assert.ok(still.bright > 0.5 * live.bright, 'engines and windows stay lit');
    assert.equal(still.cards, 0, 'cards stay pictures');
  },
};

let failed = false;
const only = process.argv[3]; // part of a check's name, to run just that one
const attempt = async ([name, run]) => {
  if (only && !name.includes(only)) return;
  try {
    await run();
    console.log(`pass  ${name}`);
  } catch (e) {
    failed = true;
    console.log(`FAIL  ${name}\n${e.stack}`);
  }
};
// The first two do not depend on timing, so they share the machine. The rest count
// frames and moving pixels, and each needs it alone.
const list = Object.entries(checks);
await Promise.all(list.slice(0, 2).map(attempt));
for (const check of list.slice(2)) await attempt(check);
await browser.close();
await server.close();
console.log('hosts contacted:', [...hosts].join(', '));
console.log(
  problems.length ? `problems:\n${[...new Set(problems)].join('\n')}` : 'no console errors',
);
process.exitCode = failed || problems.length ? 1 : 0;

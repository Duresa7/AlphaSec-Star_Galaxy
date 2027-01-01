// Compares how the names on the map follow the camera between a commit and the working tree.
//
//   node scripts/map/projector.mjs [commit] [check | time]   HEAD and both without them
//
// Runs the frame callback of Projector in headless Chrome, on made-up places, with the real labels
// and styles but without the 3D picture. Only MapScene.tsx is taken from the commit. It first checks
// that both put every name, box, ring and press in the same place, then times them in turn.
// Nothing is served and every request is blocked.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { build } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const [commit = 'HEAD', only] = process.argv.slice(2);
const SCENE = 'src/components/map/scene/MapScene.tsx';
const URL = 'https://fixture.invalid/';
const CASES = [
  [250, 'classic'],
  [1000, 'classic'],
  [5000, 'classic'],
  [1000, 'modern'],
  [1000, 'console'],
];
/** Frames before the ones that count, and those that do. Names are sorted on every ninth. */
const [WARM_UP, COUNTED] = [9, 27];

const STUBS = {
  '/src/lib/supabase.ts': 'export const supabase = null, supabaseConfigured = false;',
  '/src/hooks/useRole.ts': 'export const useRole = () => ({ isAdmin: false });',
  '/src/data/galaxyData.ts': 'export const fleets = [], starSystems = [];',
};

/** Mounts only Projector in place of the canvas, and notes when its last loop starts and ends. */
function instrument(source) {
  const swap = (code, from, to) => {
    assert.equal(code.split(from).length, 2, `expected once in ${SCENE}: ${from}`);
    return code.replace(from, () => to);
  };
  let code = swap(
    source,
    "import { Canvas, useFrame, useThree } from '@react-three/fiber';",
    `import { useThree } from '@react-three/fiber';
    function Canvas({ children }) {
      const child = children.find((c) => c?.type === Projector);
      window.projector = child.props;
      return child;
    }
    function useFrame(frame) { window.project = frame; }`,
  );
  code = swap(
    code,
    'lastSort.current = clock.elapsedTime;',
    'lastSort.current = clock.elapsedTime; window.timing.sorted = true;',
  );
  code = swap(
    code,
    'labelBoxes.clear();',
    'window.timing.start = performance.now(); labelBoxes.clear();',
  );
  code = swap(
    code,
    'if (reticle.current) {',
    'window.timing.end = performance.now(); if (reticle.current) {',
  );
  return `${code}\nexport { markerAt };`;
}

async function bundle(scene) {
  const { output } = await build({
    configFile: false,
    envFile: false,
    publicDir: false,
    logLevel: 'error',
    root,
    resolve: { alias: { '@': path.join(root, 'src') } },
    plugins: [
      {
        name: 'fixture',
        enforce: 'pre',
        async load(id) {
          if (id === path.join(root, SCENE)) return instrument(scene);
          // Without the web fonts, which are on its first line.
          if (id === path.join(root, 'src/index.css'))
            return (await readFile(id, 'utf8')).replace(/^@import url.*\n/, '');
          return STUBS[id.slice(root.length)];
        },
      },
    ],
    build: {
      write: false,
      cssCodeSplit: false,
      rolldownOptions: {
        input: path.join(root, 'scripts/map/projector.jsx'),
        output: { format: 'iife' },
      },
    },
  });
  return {
    js: output.find((x) => x.type === 'chunk').code,
    css: output.find((x) => x.fileName.endsWith('.css')).source,
  };
}

async function open(browser, scene) {
  const { js, css } = await bundle(scene);
  // A context of its own, so that both have their own process.
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.route('**/*', (route) =>
    route.request().url() === URL
      ? route.fulfill({
          contentType: 'text/html',
          // Isolated pages have a clock of 5 µs instead of 100.
          headers: {
            'cross-origin-opener-policy': 'same-origin',
            'cross-origin-embedder-policy': 'require-corp',
          },
          body: '<!doctype html><main></main>',
        })
      : route.abort(),
  );
  await page.goto(URL);
  assert.ok(await page.evaluate(() => globalThis.crossOriginIsolated));
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: js });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  const recalcs = async () =>
    (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'RecalcStyleCount')
      .value;
  return { page, cdp, recalcs };
}

async function time({ page, cdp, recalcs }, places, look, pan, slowdown) {
  await page.bringToFront();
  await page.evaluate((args) => globalThis.setup(...args), [places, look]);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: slowdown });
  const run = (from, to) =>
    page.evaluate(
      ([from, to, pan]) => {
        const frames = [];
        for (let i = from; i < to; i++) frames.push(globalThis.step(i, pan));
        return frames;
      },
      [from, to, pan],
    );
  await run(0, WARM_UP);
  const before = await recalcs();
  const frames = await run(WARM_UP, WARM_UP + COUNTED);
  const styles = ((await recalcs()) - before) / COUNTED;
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  return frames.map((frame) => ({ ...frame, styles }));
}

const at = (values, p) => values.sort((a, b) => a - b)[Math.floor(values.length * p)];
const ms = (frames, what) => {
  const values = frames.map((frame) => frame[what]);
  return `${at(values, 0.5).toFixed(2)} / ${at(values, 0.95).toFixed(2)}`;
};

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const [before, after] = await Promise.all([
    open(browser, git('show', `${commit}:${SCENE}`)),
    readFile(path.join(root, SCENE), 'utf8').then((scene) => open(browser, scene)),
  ]);
  console.log(`Chrome ${browser.version()}, before = ${commit}, after = working tree`);

  for (const [places, look] of only === 'time' ? [] : CASES) {
    const seen = [];
    for (const { page } of [before, after]) {
      await page.bringToFront();
      seen.push(await page.evaluate((args) => globalThis.journey(...args), [places, look]));
    }
    seen[0].forEach((frame, i) => assert.ok(frame === seen[1][i], `${look} ${places}: ${i}`));
    console.log(`same: ${look}, ${places} places, ${seen[0].length} snapshots`);
  }

  if (only !== 'check') {
    console.log('\nMilliseconds, median / p95. "all" is the callback and the layout after it.');
    const columns =
      'look | places | camera | CPU | | names | loop | callback | all | all, no sort | styles a frame';
    console.log(`| ${columns} |\n|${'---|'.repeat(columns.split('|').length)}`);
    for (const slowdown of [1, 4])
      for (const [places, look] of CASES)
        for (const pan of [0.3, 0]) {
          const frames = new Map([
            [before, []],
            [after, []],
          ]);
          for (const side of [before, after, after, before])
            frames.get(side).push(...(await time(side, places, look, pan, slowdown)));
          for (const [side, all] of frames)
            console.log(
              `| ${look} | ${places} | ${pan ? 'panning' : 'still'} | ${slowdown}x |`,
              `${side === before ? 'before' : 'after'} |`,
              [
                at(
                  all.map((frame) => frame.names),
                  0.5,
                ),
                ms(all, 'loop'),
                ms(all, 'callback'),
                ms(all, 'all'),
                ms(
                  all.filter((frame) => !frame.sorted),
                  'all',
                ),
                `${at(
                  all.map((frame) => frame.styles),
                  0.5,
                ).toFixed(1)}`,
              ].join(' | '),
              '|',
            );
        }
  }
} finally {
  await browser.close();
}

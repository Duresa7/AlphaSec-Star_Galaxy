// From the repo root, run flock "$HOME/.cache/10wh-galaxy.lock" node scripts/bench-berths.mjs
// Pass a revision as the last argument to time that version of berths.ts without checking it out.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import process from 'node:process';
import { chromium } from '@playwright/test';

const path = 'src/components/map/scene/berths.ts';
const rev = process.argv[2];
const source = rev
  ? execFileSync('git', ['show', `${rev}:${path}`], { encoding: 'utf8' })
  : readFileSync(path, 'utf8');
// findBerths needs no rendering imports. Run the same isolated module in Node and a blank tab.
const code = stripTypeScriptTypes(source.replace(/^import .*;$/gm, ''));
const url = `data:text/javascript,${encodeURIComponent(code)}`;

async function measure(moduleUrl) {
  const { findBerths } = await import(moduleUrl);
  const rows = [];
  for (const [layout, count, batch] of [
    ['uniform', 100, 100],
    ['uniform', 1000, 5],
    ['uniform', 5000, 1],
    ['clusters', 5000, 1],
    ['coincident', 1000, 3],
  ]) {
    let seed = 42;
    const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
    const markers = Array.from({ length: count }, (_, i) => {
      const coordinate = (cell) => {
        if (layout === 'uniform') return random() * 600 - 300;
        if (layout === 'clusters') return (cell - 3.5) * 70 + random() * 12 - 6;
        return 0;
      };
      return {
        kind: i < count * 0.8 ? 'system' : 'fleet',
        id: String(i),
        x: coordinate(i % 8),
        z: coordinate(Math.floor(i / 8) % 8),
      };
    });
    const times = [];
    let result;
    for (let i = -4; i < 11; i++) {
      const start = globalThis.performance.now();
      for (let j = 0; j < batch; j++) result = findBerths(markers);
      if (i >= 0) times.push((globalThis.performance.now() - start) / batch);
    }
    const neighbours = result.reduce((n, berth) => n + berth.around.length, 0);
    const medianMs = times.sort((a, b) => a - b)[5].toFixed(4);
    rows.push({ layout, count, neighbours, medianMs });
  }
  return rows;
}

const report = (runtime, rows) => process.stdout.write(`${runtime} ${JSON.stringify(rows)}\n`);
report(process.version, await measure(url));
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ offline: true });
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  report(`Chrome ${browser.version()} 4x`, await page.evaluate(measure, url));
} finally {
  await browser.close();
}

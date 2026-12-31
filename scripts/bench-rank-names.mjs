// Run from the repo root with flock "$HOME/.cache/10wh-galaxy.lock" node scripts/bench-rank-names.mjs
import { info } from 'node:console';
import { resolve } from 'node:path';
import process from 'node:process';
import { chromium } from '@playwright/test';
import { build } from 'vite';

// Load the same standalone module in Node and a blank Chrome tab, without starting the app.
const [{ output }] = await build({
  configFile: false,
  logLevel: 'silent',
  resolve: { alias: { '@': resolve('src') } },
  build: {
    lib: { entry: 'src/components/map/scene/names.ts', formats: ['es'] },
    write: false,
    minify: false,
  },
});
const url = 'data:text/javascript;charset=utf-8,' + encodeURIComponent(output[0].code);

async function measure(moduleUrl) {
  const { rankNames } = await import(moduleUrl);
  return [1000, 5000].map((size) => {
    let seed = 42;
    const coordinate = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed / 2 ** 32) * 600 - 300;
    };
    const markers = Array.from({ length: size }, (_, i) => ({
      id: String(i),
      kind: i % 5 === 4 ? 'fleet' : 'system',
      x: coordinate(),
      z: coordinate(),
      weight: 1,
      standing: 0,
    }));
    const samples = [];
    for (let i = 0; i < 9; i++) {
      const start = globalThis.performance.now();
      const result = rankNames(markers);
      const elapsed = globalThis.performance.now() - start;
      if (result.room.size !== size) throw new Error('Incomplete ranking');
      if (i >= 2) samples.push(elapsed);
    }
    samples.sort((a, b) => a - b);
    return { size, medianMs: samples[3].toFixed(3), samplesMs: samples.map((n) => n.toFixed(3)) };
  });
}

info(process.version, await measure(url));
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ offline: true });
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  info('Chrome', browser.version(), '4x slowdown', await page.evaluate(measure, url));
} finally {
  await browser.close();
}

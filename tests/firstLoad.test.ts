// @vitest-environment node
import { build, type Rolldown } from 'vite';
import { beforeAll, expect, it } from 'vitest';

let chunks: Rolldown.OutputChunk[];
beforeAll(async () => {
  const built = await build({ logLevel: 'error', build: { write: false, minify: false } });
  chunks = (built as Rolldown.RolldownOutput).output.filter((file) => file.type === 'chunk');
}, 60_000);

/** Every module the browser has to fetch before this file can run. */
function neededFor(page: string) {
  const files = new Set(
    chunks.filter((c) => c.facadeModuleId?.endsWith(page)).map((c) => c.fileName),
  );
  for (const file of files) {
    for (const next of chunks.find((c) => c.fileName === file)?.imports ?? []) files.add(next);
  }
  return chunks.filter((c) => files.has(c.fileName)).flatMap((c) => c.moduleIds);
}
const drawing3D = (id: string) => /\/node_modules\/(?:three|@react-three)\//.test(id);

it.each(['/index.html', '/src/pages/SettingsPage.tsx', '/src/pages/ResetPasswordPage.tsx'])(
  '%s opens without downloading three.js',
  (page) => {
    const modules = neededFor(page);
    expect(modules.length).toBeGreaterThan(0);
    expect(modules.filter(drawing3D)).toEqual([]);
  },
);

it('the map still brings three.js itself', () => {
  expect(neededFor('/src/pages/MapPage.tsx').some(drawing3D)).toBe(true);
});

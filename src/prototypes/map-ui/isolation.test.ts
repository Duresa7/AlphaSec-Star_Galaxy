import { expect, it } from 'vitest';

const files = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

const HERE = '/src/prototypes/map-ui/';
const FORBIDDEN = /^\/src\/(store\/|contexts\/|lib\/supabase|data\/\w*Storage)/;

function locate(from: string, spec: string): string | null {
  if (!/^(@\/|\.)/.test(spec)) return null;
  const base = spec.startsWith('@/')
    ? `/src/${spec.slice(2)}`
    : new URL(spec, `file://${from}`).pathname;
  return (
    [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((path) => path in files) ?? null
  );
}

const importsOf = (path: string) =>
  [
    ...files[path]
      .replace(/import type [\s\S]*?;/g, '')
      .matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g),
  ].map((match) => match[1]);

it('never reaches the database, directly or through anything it uses', () => {
  const queue = Object.keys(files).filter((path) => path.startsWith(HERE));
  const seen = new Set(queue);
  const reached: string[] = [];
  for (let path = queue.pop(); path; path = queue.pop()) {
    for (const spec of importsOf(path)) {
      const next = locate(path, spec);
      if (spec.startsWith('@supabase') || (next && FORBIDDEN.test(next))) {
        reached.push(`${path} uses ${spec}`);
      }
      if (!next || seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  expect(seen.size).toBeGreaterThan(30);
  expect(reached).toEqual([]);
});

it('is used by nothing except the route registration', () => {
  const users = Object.keys(files)
    .filter((path) => !path.startsWith('/src/prototypes/'))
    .filter((path) => importsOf(path).some((spec) => spec.includes('prototypes')));
  expect(users).toEqual(['/src/App.tsx']);
});

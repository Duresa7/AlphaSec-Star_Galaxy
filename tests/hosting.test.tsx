import { render, screen } from '@testing-library/react';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { lazy, Suspense } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PageBoundary } from '@/components/PageBoundary';
import { fetchAfresh } from '@/utils/fetchAfresh';

interface Rule {
  source: string;
}
const hosting: { rewrites: Rule[]; headers: Array<Rule & { headers: Array<{ value: string }> }> } =
  JSON.parse(readFileSync('vercel.json', 'utf8'));
const covers = ({ source }: Rule, path: string) =>
  new RegExp(`^${source.replace(/:\w+\*/, '.*')}$`).test(path);
/** Whether someone who asks for this address gets the app when there is no such file. */
const opensApp = (path: string) => hosting.rewrites.some((rule) => covers(rule, path));

describe('the rules of the host', () => {
  it('open the app at every page address', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    const pages = [...app.matchAll(/<Route\s+path="([^"*]+)"/g)].map(([, path]) => path);
    expect(pages.length).toBeGreaterThan(15);
    for (const page of pages) expect(opensApp(page.replace(/:\w+/, 'a-story-v2.0'))).toBe(true);
    expect(opensApp('/no-such-page')).toBe(true);
  });

  it('never answer with a page for a file that is not there', () => {
    const top = readdirSync('public').filter((name) => name.includes('.'));
    for (const path of [
      '/models/fleet/v1/full/hutt_cartel_cruiser.glb',
      '/models/planets/hoth.glb',
      '/models/fleet/v9/stills/x.webp',
      '/assets/Builder-Dk31x_0a.js',
      '/assets/index-B1.css',
      '/icons/favicon-32x32.png',
      ...top.map((name) => `/${name}`),
    ]) {
      expect(opensApp(path), path).toBe(false);
    }
  });

  it('let browsers keep only what every release has', () => {
    for (const rule of hosting.headers) {
      if (!rule.headers.some(({ value }) => /max-age=\d{4,}/.test(value))) continue;
      if (rule.source === '/(.*)') continue; // Strict-Transport-Security, not a file.
      expect(existsSync(`public${rule.source}`), rule.source).toBe(true);
    }
  });
});

describe('fetching a file once more', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it('goes past what the browser has stored, once for everyone who asks', async () => {
    const send = vi.fn(async () => new Response('glTF'));
    vi.stubGlobal('fetch', send);
    expect(await Promise.all([fetchAfresh('/a.glb'), fetchAfresh('/a.glb')])).toEqual([true, true]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('/a.glb', { cache: 'reload' });
  });

  it.each([
    ['a page', () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })],
    ['no such file', () => new Response('', { status: 404 })],
    ['no answer', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('does not take %s for the file', async (_, answer) => {
    vi.stubGlobal('fetch', async () => answer());
    expect(await fetchAfresh('/b.glb')).toBe(false);
  });
});

it('keeps the tab alive when a page is gone after an update, and lets someone go back', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const Gone = lazy(() => Promise.reject(new TypeError('Failed to fetch module')));
  let go: (to: number | string) => void = () => {};
  function Site() {
    const navigate = useNavigate();
    go = (to) => void (typeof to === 'number' ? navigate(to) : navigate(to));
    return (
      <PageBoundary path={useLocation().pathname}>
        <Suspense fallback={null}>
          <Routes>
            <Route path="/map" element={<p>Map</p>} />
            <Route path="/news" element={<Gone />} />
          </Routes>
        </Suspense>
      </PageBoundary>
    );
  }
  render(
    <MemoryRouter initialEntries={['/map']}>
      <Site />
    </MemoryRouter>,
  );
  await act(async () => go('/news'));
  expect(screen.getByRole('button', { name: 'Load again' })).toBeTruthy();
  await act(async () => go(-1));
  expect(screen.getByText('Map')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});

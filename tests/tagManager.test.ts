import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const html = readFileSync('index.html', 'utf8');
const inlineScripts = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
  ([, code]) => code,
);

/** Runs the Tag Manager script of index.html in an empty page. */
function open(readyState: DocumentReadyState, dataLayer?: object[]) {
  const page = document.implementation.createHTMLDocument();
  page.head.append(page.createElement('script'));
  Object.defineProperty(page, 'readyState', { value: readyState });
  const tab: { dataLayer?: object[] } = dataLayer ? { dataLayer } : {};
  new Function('window', 'document', inlineScripts[0])(tab, page);
  return {
    events: () => tab.dataLayer!,
    push: (event: object) => tab.dataLayer!.push(event),
    parsed: () => page.dispatchEvent(new Event('DOMContentLoaded')),
    requests: () =>
      [...page.scripts].map(({ src }) => src).filter((src) => src.includes('googletagmanager.com')),
  };
}

it('allows every inline script of the page, and no other, by its hash', () => {
  const policy = /script-src [^;]+/.exec(readFileSync('vercel.json', 'utf8'))![0];
  const allowed = [...policy.matchAll(/'(sha256-[^']+)'/g)].map(([, hash]) => hash);
  const hashes = inlineScripts.map(
    (code) => `sha256-${createHash('sha256').update(code).digest('base64')}`,
  );
  expect(hashes).toHaveLength(1);
  expect(allowed).toEqual(hashes);
});

it('fetches Tag Manager once, after the code of the app has run', () => {
  const page = open('loading');
  expect(page.requests()).toEqual([]);
  page.parsed();
  expect(page.requests()).toEqual([
    expect.stringMatching(/^https:\/\/www\.googletagmanager\.com\/gtm\.js\?id=GTM-\w+$/),
  ]);
});

it.each(['interactive', 'complete'] as const)(
  'fetches it at once in a page that is %s',
  (state) => {
    expect(open(state).requests()).toHaveLength(1);
  },
);

it('notes the start of the page at once and keeps events in order until it arrives', () => {
  const before = Date.now();
  const page = open('loading', [{ event: 'earlier' }]);
  const start = { 'gtm.start': expect.any(Number), event: 'gtm.js' };
  expect(page.events()).toEqual([{ event: 'earlier' }, start]);
  const { 'gtm.start': time } = page.events()[1] as { 'gtm.start': number };
  expect(time).toBeGreaterThanOrEqual(before);
  expect(time).toBeLessThanOrEqual(Date.now());
  page.push({ event: 'later' });
  page.parsed();
  expect(page.events()).toEqual([{ event: 'earlier' }, start, { event: 'later' }]);
});

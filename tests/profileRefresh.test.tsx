import { act, cleanup, render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContextValue } from '../src/contexts/authContextHelpers';
import type { Answer } from './support/fakeSupabase';

/*
 * How often the profile of whoever is signed in is read, and how soon a lost role is noticed.
 * Everything is real, down to the database client. Only the server is stood in for.
 */

const { server, storageKey, stored } = await vi.hoisted(async () => {
  const { fakeSupabase, PUBLIC_KEY, STORAGE_KEY, URL_BASE } =
    await import('./support/fakeSupabase');
  vi.stubEnv('VITE_SUPABASE_URL', URL_BASE);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', PUBLIC_KEY);
  const server = fakeSupabase({});
  vi.stubGlobal('fetch', server.fetch);
  vi.stubGlobal('WebSocket', server.WebSocket);
  const stored = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  });
  return { server, storageKey: STORAGE_KEY, stored };
});

import { GalaxyRoute } from '../src/components/auth/GalaxyRoute';
import { AuthProvider } from '../src/contexts/AuthContext';
import { useAuth } from '../src/hooks/useAuth';
import { supabase } from '../src/lib/supabase';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const wait = (ms = 500) => act(() => vi.advanceTimersByTimeAsync(ms));
const page = () => document.body.textContent ?? '';
const reads = () => server.requests.filter((r) => r.table === 'profiles').length;

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: hidden ? 'hidden' : 'visible',
  });
  act(() => void document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
}

let auth: AuthContextValue;
/** Whose session and whose profile were on the page together, for every time it was drawn. */
let drawn: Array<[string | undefined, string | undefined]>;
function Probe() {
  auth = useAuth();
  drawn.push([auth.session?.user.id, auth.profile?.id]);
  return null;
}

/** Opens the page with the session of an admin, and forgets the reads that this took. */
async function open() {
  stored.set(storageKey, JSON.stringify(server.session('ada')));
  const view = render(
    <MemoryRouter initialEntries={['/map']}>
      <AuthProvider>
        <Probe />
        <Routes>
          <Route path="/" element={<p>Home</p>} />
          <Route
            path="/map"
            element={
              <GalaxyRoute>
                <p>The map</p>
              </GalaxyRoute>
            }
          />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
  await wait();
  expect(auth.profile?.role).toBe('admin');
  server.requests = [];
  return view;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-30T12:00:00Z'));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  Object.assign(server, { renewal: 'works', renewals: 0, intercept: null, requests: [] });
  server.tables.profiles = [
    { id: 'ada', email: 'ada@example.test', role: 'admin' },
    { id: 'ben', email: 'ben@example.test', role: 'galaxy_user' },
  ];
  drawn = [];
  // The client renews sessions only while the page is visible, so this starts it on this clock.
  setHidden(false);
});
afterEach(async () => {
  cleanup();
  server.renewal = 'works';
  server.intercept = null;
  // The client outlives a test, so nothing of it may still wait on this test's clock.
  void supabase.auth.signOut({ scope: 'local' });
  await vi.advanceTimersByTimeAsync(15_000);
  setHidden(true);
  await vi.advanceTimersByTimeAsync(1000);
});

describe('how often the profile is read', () => {
  it('is once a minute while the page is visible', async () => {
    await open();
    await wait(HOUR);
    expect(reads()).toBe(60);
  });

  it('is not at all while the page is hidden', async () => {
    await open();
    setHidden(true);
    await wait(HOUR);
    expect(reads()).toBe(0);
  });

  it('is at once on return, and once a minute from then on', async () => {
    await open();
    setHidden(true);
    await wait(10 * MINUTE);
    setHidden(false);
    await wait();
    // The client also announces the session again, which has always caused a read.
    expect(reads()).toBeGreaterThanOrEqual(1);
    expect(reads()).toBeLessThanOrEqual(2);
    server.requests = [];
    await wait(HOUR);
    expect(reads()).toBe(60);
  });

  it.each(['signing out', 'leaving the page'])('is never after %s', async (how) => {
    const { unmount } = await open();
    if (how === 'signing out') await act(() => auth.signOut());
    else unmount();
    // Without a session the client refuses to ask, so this counts what it was told to read.
    const asked = vi.spyOn(supabase, 'from');
    await wait(5 * MINUTE);
    setHidden(true);
    await wait(5 * MINUTE);
    setHidden(false);
    await wait(5 * MINUTE);
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('a role that was taken away', () => {
  it('is noticed within a minute while the page is visible', async () => {
    await open();
    server.tables.profiles[0].role = 'user';
    await wait(MINUTE);
    expect(auth.profile?.role).toBe('user');
    expect(page()).toContain('Access Restricted');
  });

  it.each([
    ['a short absence', 10 * MINUTE],
    ['an absence longer than the session', 2 * HOUR],
  ])('is noticed on return from %s', async (_, away) => {
    await open();
    setHidden(true);
    await wait(away);
    server.tables.profiles[0].role = 'user';
    setHidden(false);
    await wait();
    expect(auth.profile?.role).toBe('user');
    expect(page()).toContain('Access Restricted');
  });
});

describe('returning while offline', () => {
  it.each([
    ['a short absence', 10 * MINUTE],
    ['an absence longer than the session', 2 * HOUR],
  ])('changes nothing after %s, and recovers', async (_, away) => {
    await open();
    setHidden(true);
    await wait(away);
    server.tables.profiles[0].role = 'user';
    server.renewal = 'unreachable';
    server.intercept = () => {
      throw new TypeError('Failed to fetch');
    };
    setHidden(false);
    for (let i = 0; i < 6; i++) {
      await wait(30_000);
      expect(auth.session?.user.id).toBe('ada');
      expect(auth.profile?.role).toBe('admin');
      expect(page()).toBe('The map');
    }

    server.renewal = 'works';
    server.intercept = null;
    await wait(2 * MINUTE);
    expect(auth.profileError).toBeNull();
    expect(auth.profile?.role).toBe('user');
  });
});

describe('switching accounts while a read is running', () => {
  it.each([
    ['before', ['ada', 'ben']],
    ['after', ['ben', 'ada']],
  ])('never shows the other profile when the old answer comes %s the new', async (_, order) => {
    await open();
    setHidden(true);
    await wait(10 * MINUTE);
    const held: Array<{ user: string | null; answer: () => void }> = [];
    server.intercept = ({ user }, go) =>
      new Promise<Answer>((resolve) => {
        const answer = go();
        held.push({ user, answer: () => resolve(answer) });
      });
    setHidden(false);
    await wait();
    act(() => void auth.signIn('ben@example.test', 'made-up'));
    await wait();
    for (const user of order) {
      const answers = held.filter((h) => h.user === user);
      expect(answers.length).toBeGreaterThan(0);
      for (const { answer } of answers) answer();
      await wait();
    }

    expect(auth.session?.user.id).toBe('ben');
    expect(auth.profile?.id).toBe('ben');
    const mixed = drawn.filter(([session, profile]) => profile && profile !== session);
    expect(mixed).toEqual([]);
  });
});

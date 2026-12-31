import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Answer } from './support/fakeSupabase';

/*
 * How often the bell asks for the unread count, and what it shows when an answer fails or comes
 * late. The real database client talks to a server that lives in memory.
 */

const { server, who } = await vi.hoisted(async () => {
  const { fakeSupabase, PUBLIC_KEY, URL_BASE } = await import('./support/fakeSupabase');
  vi.stubEnv('VITE_SUPABASE_URL', URL_BASE);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', PUBLIC_KEY);
  const server = fakeSupabase({});
  vi.stubGlobal('fetch', server.fetch);
  return { server, who: { id: 'ada' as string | null } };
});
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ session: who.id && { user: { id: who.id } } }),
}));

import { NotificationBell } from '../src/components/NotificationBell';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const wait = (ms = 100) => act(() => vi.advanceTimersByTimeAsync(ms));
const page = () => (
  <MemoryRouter>
    <NotificationBell />
  </MemoryRouter>
);
const badge = () => Number(document.querySelector('.notification-badge')?.textContent ?? 0);
const bell = () => document.querySelector('.portfolio-hero__notification-bell')!;

let hidden = false;
const setHidden = (value: boolean) => {
  hidden = value;
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
};
/** How many requests the server gets while this happens. */
const requestsDuring = async (happens: () => unknown) => {
  const before = server.requests.length;
  await happens();
  return server.requests.length - before;
};
const read = (user: string, ...ids: string[]) =>
  server.tables.notification_reads.push(
    ...ids.map((id) => ({ user_id: user, notification_id: id })),
  );
const failing: Answer = { status: 400, body: { message: 'made to fail' } };
/** Holds back every answer, each as it was when it was asked for, until they are let go. */
const holdAnswers = () => {
  const held: Array<() => void> = [];
  server.intercept = (_, go) => {
    const answer = structuredClone(go());
    return new Promise((resolve) => held.push(() => resolve(answer)));
  };
  return async () => {
    server.intercept = null;
    held.splice(0).forEach((letGo) => letGo());
    await wait();
  };
};

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  hidden = false;
  who.id = 'ada';
  server.intercept = null;
  server.requests = [];
  server.tables.notifications = ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({
    id,
    type: 'update',
    title: `News ${id}`,
    message: null,
    href: '/',
    created_at: `2026-12-30T10:00:0${i}Z`,
  }));
  server.tables.notification_reads = [];
  read('ada', 'a', 'b');
});
afterEach(() => {
  server.intercept = null;
});

describe('how often the bell asks', () => {
  it('asks every 5 minutes while the tab is visible', async () => {
    render(page());
    await wait();
    expect(badge()).toBe(3);
    expect(await requestsDuring(() => wait(HOUR))).toBe(24);
    read('ada', 'c');
    await wait(5 * MINUTE);
    expect(badge()).toBe(2);
  });

  it('asks nothing while the tab is hidden', async () => {
    render(page());
    await wait();
    setHidden(true);
    expect(await requestsDuring(() => wait(HOUR))).toBe(0);
  });

  it('asks nothing in a tab opened in the background until it is seen', async () => {
    hidden = true;
    render(page());
    expect(await requestsDuring(() => wait(HOUR))).toBe(0);
    setHidden(false);
    await wait();
    expect(badge()).toBe(3);
  });

  it('does not ask at once on a return within a minute, and goes on every 5 minutes', async () => {
    render(page());
    await wait();
    setHidden(true);
    await wait(MINUTE / 2);
    expect(
      await requestsDuring(async () => {
        setHidden(false);
        await wait();
      }),
    ).toBe(0);
    expect(await requestsDuring(() => wait(5 * MINUTE))).toBe(2);
  });

  it('asks at once, and only once, on a return after more than a minute', async () => {
    render(page());
    await wait();
    setHidden(true);
    await wait(2 * MINUTE);
    read('ada', 'c');
    expect(
      await requestsDuring(async () => {
        setHidden(false);
        await wait();
      }),
    ).toBe(2);
    expect(badge()).toBe(2);
    expect(await requestsDuring(() => wait(4 * MINUTE))).toBe(0);
    expect(await requestsDuring(() => wait(MINUTE))).toBe(2);
  });

  it('leaves no timer and no listener behind', async () => {
    const added = vi.spyOn(document, 'addEventListener');
    const removed = vi.spyOn(document, 'removeEventListener');
    const listeners = (spy: typeof added | typeof removed) =>
      spy.mock.calls.filter(([type]) => type === 'visibilitychange').map(([, heard]) => heard);
    const timers = vi.getTimerCount();
    const { unmount } = render(page());
    await wait();
    expect(vi.getTimerCount()).toBe(timers + 1);
    expect(listeners(added)).toHaveLength(1);
    unmount();
    expect(vi.getTimerCount()).toBe(timers);
    expect(listeners(removed)).toEqual(listeners(added));
    expect(
      await requestsDuring(async () => {
        await wait(HOUR);
        setHidden(true);
        setHidden(false);
        await wait();
      }),
    ).toBe(0);
  });
});

describe('what the badge shows', () => {
  it.each(['notifications', 'notification_reads'])(
    'keeps the last count when reading %s fails',
    async (table) => {
      render(page());
      await wait();
      server.intercept = ({ table: asked }, go) => (asked === table ? failing : go());
      expect(await requestsDuring(() => wait(5 * MINUTE))).toBeGreaterThan(0);
      expect(badge()).toBe(3);
    },
  );

  it.each(['notifications', 'notification_reads'])(
    'keeps the last count when the list is opened and reading %s fails',
    async (table) => {
      render(page());
      await wait();
      server.intercept = ({ table: asked }, go) => (asked === table ? failing : go());
      fireEvent.click(bell());
      await wait();
      expect(badge()).toBe(3);
    },
  );

  it('ignores an answer for whoever was signed in before', async () => {
    const { rerender } = render(page());
    await wait();
    const letGo = holdAnswers();
    await wait(5 * MINUTE);
    server.intercept = null;
    who.id = 'ben';
    read('ben', 'a', 'b', 'c', 'd');
    rerender(page());
    await wait();
    expect(badge()).toBe(1);
    await letGo();
    expect(badge()).toBe(1);
  });

  it('does not show the count of someone else when the first read fails', async () => {
    const { rerender } = render(page());
    await wait();
    server.intercept = () => failing;
    who.id = 'ben';
    rerender(page());
    await wait();
    expect(badge()).toBe(0);
  });

  it('ignores an answer from before the list was opened and something was read', async () => {
    render(page());
    await wait();
    // The first of the two reads is through, so that the late answer is the count itself.
    let letCount = () => {};
    server.intercept = ({ method }, go) => {
      if (method !== 'HEAD') return go();
      const answer = go();
      return new Promise((resolve) => (letCount = () => resolve(answer)));
    };
    await wait(5 * MINUTE);
    fireEvent.click(bell());
    await wait();
    fireEvent.click(screen.getByText('News e'));
    await wait();
    expect(badge()).toBe(2);
    letCount();
    await wait();
    expect(badge()).toBe(2);
  });

  it('counts down only for what was unread', async () => {
    render(page());
    await wait();
    fireEvent.click(bell());
    await wait();
    fireEvent.click(screen.getByText('News a'));
    await wait();
    expect(badge()).toBe(3);
  });
});

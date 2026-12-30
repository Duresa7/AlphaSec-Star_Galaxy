import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { logger } from '@/utils/logger';

/** A shorter break than this is not worth a word. */
const MOMENT_MS = 5000;
/** The first connection may take longer, behind the loading screen, and so may a second try. */
const OPENING_MS = 12_000;
/** The server says when it starts to pass changes on. Some versions may not. */
const LISTENING_MS = 3000;
/** Catching up happens at most this often, however unsteady the connection is. */
const BETWEEN_MS = 10_000;
const RETRY_MS = [5000, 15_000, 30_000, 60_000];
const REOPEN_MS = [1000, 5000, 15_000, 30_000, 60_000];

const step = (delays: number[], tries: number) => delays[Math.min(tries, delays.length - 1)];

/**
 * Keeps the live channel open and catches up whenever messages may have been missed: between
 * loading and listening, after a lost connection or sleep, and after a session ran out, during
 * which the channel stays open but hears nothing. Returns how to stop.
 */
export function stayInTouch(
  listen: (channel: RealtimeChannel) => RealtimeChannel,
  catchUp: (signal: AbortSignal) => Promise<unknown>,
) {
  const map = useGalaxyDataStore;
  const stopped = new AbortController();
  let channel: RealtimeChannel | undefined;
  let opened = 0;
  let reopened = 0;
  let listening = false;
  let losses = 0;
  let validUntil = Infinity;
  let running = false;
  let again = false;
  let lastRun = -Infinity;
  let failures = 0;
  const timers: Record<'stale' | 'listening' | 'catchUp' | 'reopen' | 'expiry', number> = {
    stale: 0,
    listening: 0,
    catchUp: 0,
    reopen: 0,
    expiry: 0,
  };
  const cancel = (name: keyof typeof timers) => {
    window.clearTimeout(timers[name]);
    timers[name] = 0;
  };
  const after = (name: keyof typeof timers, ms: number, run: () => void) => {
    cancel(name);
    timers[name] = window.setTimeout(() => {
      timers[name] = 0;
      run();
    }, ms);
  };

  function mayBeStale(ms: number) {
    if (map.getState().outOfDate || timers.stale) return;
    after('stale', ms, () => map.setState({ outOfDate: true }));
  }

  function current() {
    cancel('stale');
    if (map.getState().outOfDate) map.setState({ outOfDate: false });
  }

  function lost() {
    listening = false;
    losses++;
    cancel('listening');
    mayBeStale(MOMENT_MS);
  }

  function heard() {
    cancel('listening');
    if (Date.now() >= validUntil) return;
    listening = true;
    reopened = 0;
    ask();
  }

  function ask(wait = 0) {
    if (running) {
      again = true;
      return;
    }
    if (timers.catchUp && !wait) return;
    after('catchUp', Math.max(wait, lastRun + BETWEEN_MS - Date.now(), 0), () => void run());
  }

  async function run() {
    const { isLoading, loadError, initializeData } = map.getState();
    // A load that succeeds asks again.
    if (isLoading || !listening) return;
    lastRun = Date.now();
    if (loadError) return void initializeData();
    const started = losses;
    running = true;
    again = false;
    let failed = false;
    try {
      await catchUp(stopped.signal);
    } catch (error) {
      logger.warn('Could not catch up with the shared map, trying again.', error);
      failed = true;
    }
    running = false;
    if (stopped.signal.aborted) return;
    if (failed) {
      mayBeStale(OPENING_MS);
      return ask(step(RETRY_MS, failures++));
    }
    failures = 0;
    if (listening && started === losses) current();
    if (again) ask();
  }

  function open() {
    // A name of its own, because one that is still being closed cannot be used again.
    const mine = listen(supabase.channel(`shared-map-sync-${++opened}`));
    channel = mine;
    mine
      .on('system', {}, ({ extension, status }: { extension?: string; status?: string }) => {
        if (channel === mine && extension === 'postgres_changes' && status === 'ok') heard();
      })
      .subscribe((status) => {
        if (channel !== mine) return;
        if (status === 'SUBSCRIBED') return after('listening', LISTENING_MS, heard);
        // After an error or a timeout the client joins again by itself, but not once it is closed.
        lost();
        if (status !== 'CLOSED') return;
        channel = undefined;
        after('reopen', step(REOPEN_MS, reopened++), open);
      });
  }

  function close() {
    cancel('reopen');
    cancel('listening');
    const old = channel;
    channel = undefined;
    if (old) void supabase.removeChannel(old);
  }

  const { data: auth } = supabase.auth.onAuthStateChange((event, session) => {
    const lapsed = Date.now() >= validUntil;
    validUntil = session ? (session.expires_at ?? Infinity) * 1000 : 0;
    cancel('expiry');
    if (!session) return lost();
    if (Number.isFinite(validUntil)) after('expiry', validUntil - Date.now(), lost);
    if (!lapsed || event === 'INITIAL_SESSION') return;
    // The channel went on as a visitor who may see nothing, so it starts afresh.
    lost();
    close();
    open();
    const { loadError, initializeData } = map.getState();
    if (loadError) void initializeData();
  });

  const unsubscribe = map.subscribe((state, before) => {
    if (before.isLoading && !state.isLoading && !state.loadError && listening) ask();
  });

  mayBeStale(OPENING_MS);
  open();

  return () => {
    stopped.abort();
    unsubscribe();
    auth.subscription.unsubscribe();
    close();
    for (const name of ['stale', 'listening', 'catchUp', 'reopen', 'expiry'] as const) cancel(name);
    map.setState({ outOfDate: false });
  };
}

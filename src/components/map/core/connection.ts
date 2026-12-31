import type { RealtimeChannel, Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { logger } from '@/utils/logger';
import { stopwatch } from '@/utils/stopwatch';
import { NoAnswerError } from '@/utils/withTimeout';

/** A shorter break than this is not worth a word. */
const MOMENT_MS = 5000;
/** The first connection may take longer, behind the loading screen, and so may a second try. */
const OPENING_MS = 12_000;
/** The server says when it starts to pass changes on. Some versions may not. */
const LISTENING_MS = 3000;
/** Catching up happens at most this often, however unsteady the connection is. */
const BETWEEN_MS = 10_000;
const RETRY_MS = [5000, 15_000, 30_000, 60_000];
/**
 * How long one request of a catch-up may take. It is longer after each try in which time ran out,
 * so that a slow connection gets through in the end, but one that is stuck is always given up.
 */
const ANSWER_MS = [30_000, 60_000, 120_000, 240_000];
const REOPEN_MS = [1000, 5000, 15_000, 30_000, 60_000];
/** Only after this long does a channel count as steady, so that one that keeps failing is left be. */
const STEADY_MS = 60_000;

type Timer = 'stale' | 'listening' | 'catchUp' | 'reopen' | 'expiry' | 'steady';

const step = (delays: number[], tries: number) => delays[Math.min(tries, delays.length - 1)];

/** How long a session still lasts. Not even a wrong clock can make that longer than it was given. */
const left = ({ expires_at, expires_in }: Session) =>
  expires_at ? Math.min(expires_at * 1000 - Date.now(), (expires_in || Infinity) * 1000) : Infinity;

/**
 * Keeps the live channel open and catches up whenever messages may have been missed: between
 * loading and listening, after a lost connection or sleep, and after a session ran out, during
 * which the channel stays open but hears nothing. Returns how to stop.
 */
export function stayInTouch(
  listen: (channel: RealtimeChannel) => RealtimeChannel,
  catchUp: (signal: AbortSignal, limitMs: number) => Promise<unknown>,
) {
  const map = useGalaxyDataStore;
  const stopped = new AbortController();
  let channel: RealtimeChannel | undefined;
  let opened = 0;
  let reopened = 0;
  let listening = false;
  let losses = 0;
  let lifetime = Infinity;
  let age = stopwatch();
  let running = false;
  let again = false;
  let sinceRun = () => Infinity;
  let failures = 0;
  let timeouts = 0;
  const timers: Record<Timer, number> = {
    stale: 0,
    listening: 0,
    catchUp: 0,
    reopen: 0,
    expiry: 0,
    steady: 0,
  };
  const cancel = (name: Timer) => {
    window.clearTimeout(timers[name]);
    timers[name] = 0;
  };
  const after = (name: Timer, ms: number, run: () => void) => {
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
    cancel('steady');
    mayBeStale(MOMENT_MS);
  }

  function heard() {
    cancel('listening');
    if (age() >= lifetime) return;
    listening = true;
    after('steady', STEADY_MS, () => (reopened = 0));
    ask();
  }

  function ask(wait = 0) {
    if (running) {
      again = true;
      return;
    }
    if (timers.catchUp && !wait) return;
    after('catchUp', Math.max(wait, BETWEEN_MS - sinceRun(), 0), () => void run());
  }

  async function run() {
    const { isLoading, loadError, initializeData } = map.getState();
    // A load asks again when it is done, and tries again by itself when it failed.
    if (isLoading || !listening) return;
    sinceRun = stopwatch();
    if (loadError) return void initializeData();
    const started = losses;
    running = true;
    again = false;
    let failed = false;
    try {
      await catchUp(stopped.signal, step(ANSWER_MS, timeouts));
    } catch (error) {
      logger.warn('Could not catch up with the shared map, trying again.', error);
      failed = true;
      if (error instanceof NoAnswerError) timeouts++;
    }
    running = false;
    if (stopped.signal.aborted) return;
    if (failed) {
      mayBeStale(OPENING_MS);
      return ask(step(RETRY_MS, failures++));
    }
    failures = 0;
    timeouts = 0;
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
        reopen(REOPEN_MS[0]);
      });
  }

  /** The first time can be soon. When that does not help, it takes longer and longer. */
  function reopen(soonest: number) {
    after('reopen', reopened ? step(REOPEN_MS, reopened) : soonest, open);
    reopened++;
  }

  function close() {
    cancel('reopen');
    cancel('listening');
    const old = channel;
    channel = undefined;
    if (old) void supabase.removeChannel(old);
  }

  const { data: auth } = supabase.auth.onAuthStateChange((event, session) => {
    const lapsed = age() >= lifetime;
    lifetime = session ? left(session) : 0;
    age = stopwatch();
    cancel('expiry');
    if (!session) return lost();
    if (Number.isFinite(lifetime)) after('expiry', lifetime, lost);
    if (!lapsed || event === 'INITIAL_SESSION') return;
    // The channel went on as a visitor who may see nothing, so it starts afresh.
    lost();
    close();
    reopen(0);
    const { loadError, initializeData } = map.getState();
    if (loadError) void initializeData();
  });

  const unsubscribe = map.subscribe((state, before) => {
    if (!before.isLoading || state.isLoading || !listening) return;
    cancel('catchUp');
    ask(state.loadError ? step(RETRY_MS, failures++) : 0);
  });

  mayBeStale(OPENING_MS);
  open();

  return () => {
    stopped.abort();
    unsubscribe();
    auth.subscription.unsubscribe();
    close();
    for (const name of Object.keys(timers) as Timer[]) cancel(name);
    map.setState({ outOfDate: false });
  };
}

/**
 * When to ask again next to a request without an answer, and how long that has before another
 * takes its place. Opening the map is given up after 30 seconds, so there it never comes to this.
 */
const AGAIN_MS = [31_000, 60_000, 120_000, 240_000];
/** One for each read of a catch-up, so that a server in trouble is not asked ever more. */
const MOST_SPARES = 4;

let spares = 0;

/**
 * Asks, and asks again when there is no answer for long, because a request can get lost for good.
 * The first one is never given up for being slow, and what becomes of it counts as it would alone.
 * A spare one only counts when it brings an answer before that. The one that is left is cancelled.
 */
export function askAgain<T>(ask: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    const first = new AbortController();
    let spare: AbortController | undefined;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const dropSpare = () => {
      if (!spare) return;
      spare.abort();
      spare = undefined;
      spares--;
    };
    const stop = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      dropSpare();
      first.abort();
    };
    const wait = () => {
      timer = setTimeout(again, AGAIN_MS[Math.min(tries++, AGAIN_MS.length - 1)]);
    };
    function again() {
      dropSpare();
      wait();
      if (spares >= MOST_SPARES) return;
      spares++;
      const mine = new AbortController();
      spare = mine;
      ask(mine.signal).then(
        (answer) => {
          // It can still come after another one took its place, and then it may be out of date.
          if (spare !== mine) return;
          resolve(answer);
          stop();
        },
        () => {
          if (spare === mine) dropSpare();
        },
      );
    }

    if (signal?.aborted) first.abort();
    else {
      signal?.addEventListener('abort', stop);
      wait();
    }
    ask(first.signal).then(resolve, reject).finally(stop);
  });
}

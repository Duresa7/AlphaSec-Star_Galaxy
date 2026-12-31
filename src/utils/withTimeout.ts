/** Time ran out, which says nothing about whether an answer was still on its way. */
export class NoAnswerError extends Error {}

export const withTimeout = <T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timeoutId = globalThis.setTimeout(() => {
      reject(new NoAnswerError(timeoutMessage));
    }, timeoutMs);

    promise.then(
      (value) => {
        globalThis.clearTimeout(timeoutId);
        resolve(value);
      },
      (error) => {
        globalThis.clearTimeout(timeoutId);
        reject(error);
      },
    );
  });

/** Asks for something and gives up after a while, which also ends the request. */
export async function askWithin<T>(
  limitMs: number,
  ask: (signal: AbortSignal) => Promise<T>,
  parent?: AbortSignal,
) {
  parent?.throwIfAborted();
  const giveUp = new AbortController();
  const stop = () => giveUp.abort();
  parent?.addEventListener('abort', stop);
  try {
    const answer = await withTimeout(ask(giveUp.signal), limitMs, 'There was no answer in time.');
    // A transport that ignored cancellation may still have delivered an old answer.
    parent?.throwIfAborted();
    return answer;
  } finally {
    parent?.removeEventListener('abort', stop);
    stop();
  }
}

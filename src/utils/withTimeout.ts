export const withTimeout = <T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timeoutId = globalThis.setTimeout(() => {
      reject(new Error(timeoutMessage));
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
export async function askWithin<T>(limitMs: number, ask: (signal: AbortSignal) => Promise<T>) {
  const giveUp = new AbortController();
  try {
    return await withTimeout(ask(giveUp.signal), limitMs, 'There was no answer in time.');
  } finally {
    giveUp.abort();
  }
}

const asking = new Map<string, Promise<boolean>>();

/**
 * Asks the server for a file once more and replaces the browser's stored copy with the answer.
 * A browser can hold a web page under a file's address, because the site once answered so for a
 * file it did not have, and would go on using it after the file is there. Resolves to whether the
 * file arrived.
 */
export function fetchAfresh(url: string): Promise<boolean> {
  const running = asking.get(url);
  if (running) return running;
  const request = fetch(url, { cache: 'reload' })
    .then(async (answer) => {
      // It is stored once it has been read to the end.
      await answer.arrayBuffer();
      return answer.ok && !answer.headers.get('content-type')?.startsWith('text/html');
    })
    .catch(() => false)
    .finally(() => asking.delete(url));
  asking.set(url, request);
  return request;
}

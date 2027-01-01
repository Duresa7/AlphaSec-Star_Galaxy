import { lazy, type ComponentType } from 'react';

/**
 * A component in a file of its own, which can be fetched ahead of time. React treats one as loading
 * the first time it is drawn, also when its file has long been here, and then holds it back for up
 * to 300 ms, so that placeholders do not flicker. Handed over on the spot, it is drawn on the spot.
 */
export function lazyPart<Props>(load: () => Promise<{ default: ComponentType<Props> }>) {
  let here: { default: ComponentType<Props> } | undefined;
  const fetch = async () => (here = await load());
  const View = lazy(() => {
    const part = here;
    if (!part) return fetch();
    return { then: (done: (loaded: typeof part) => void) => done(part) } as ReturnType<
      typeof fetch
    >;
  });
  return { fetch, View };
}

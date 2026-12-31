import { useEffect, useRef } from 'react';

const TOUCHES = ['pointermove', 'pointerdown', 'wheel', 'keydown'] as const;

/** Tells whether nobody has touched anything for so long, for work that can wait until then. */
export function useCalm(ms: number) {
  const touched = useRef(0);
  useEffect(() => {
    const note = () => void (touched.current = performance.now());
    for (const kind of TOUCHES)
      window.addEventListener(kind, note, { capture: true, passive: true });
    return () => {
      for (const kind of TOUCHES) window.removeEventListener(kind, note, { capture: true });
    };
  }, []);
  return () => performance.now() - touched.current >= ms;
}

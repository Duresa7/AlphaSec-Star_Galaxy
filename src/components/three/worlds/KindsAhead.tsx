import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { WorldKind } from '@/config/worlds';
import { canBake, workshopOf } from './bake';

/** Frames between two of them, so that whatever else is going on stays smooth. */
const BREAK = 12;
/** How long nobody has touched anything before the next one is begun. */
const CALM_MS = 400;
const TOUCHES = ['pointermove', 'pointerdown', 'wheel', 'keydown'] as const;

/**
 * Builds what makes these kinds of land in the background, one after the other. The first time ever
 * each of them can hold up the picture for a moment, so it is done while nobody is doing anything.
 */
export function KindsAhead({ kinds }: { kinds: readonly WorldKind[] }) {
  const gl = useThree((s) => s.gl);
  const frames = useRef(0);
  const touched = useRef(0);
  useEffect(() => {
    const note = () => void (touched.current = performance.now());
    for (const kind of TOUCHES)
      window.addEventListener(kind, note, { capture: true, passive: true });
    return () => {
      for (const kind of TOUCHES) window.removeEventListener(kind, note, { capture: true });
    };
  }, []);
  useFrame(() => {
    frames.current += 1;
    if (frames.current % BREAK || performance.now() - touched.current < CALM_MS) return;
    if (!canBake(gl)) return;
    // Asking for the first one that is missing starts it, and until then nothing else is begun.
    kinds.every((kind) => workshopOf(gl).isReady(kind));
  });
  return null;
}

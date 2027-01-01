import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useCalm } from '@/components/three/useCalm';
import type { WorldKind } from '@/config/worlds';
import { canBake, workshopOf } from './bake';

/** Frames between two of them, so that whatever else is going on stays smooth. */
const BREAK = 12;
/** How long nobody has touched anything before the next one is begun. */
const CALM_MS = 400;

/**
 * Builds what makes these kinds of land in the background, one after the other. The first time ever
 * each of them can hold up the picture for a moment, so it is done while nobody is doing anything.
 */
export function KindsAhead({ kinds }: { kinds: readonly WorldKind[] }) {
  const gl = useThree((s) => s.gl);
  const frames = useRef(0);
  const calm = useCalm(CALM_MS);
  useFrame(() => {
    frames.current += 1;
    if (frames.current % BREAK || !calm()) return;
    if (!canBake(gl)) return;
    // Asking for the first one that is missing starts it, and until then nothing else is begun.
    kinds.every((kind) => workshopOf(gl).isReady(kind));
  });
  return null;
}

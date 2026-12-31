import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { WorldKind } from '@/config/worlds';
import { canBake, workshopOf } from './bake';

/** Frames between two of them, so that whatever else is going on stays smooth. */
const BREAK = 12;

/** Builds what makes these kinds of land in the background, one after the other. */
export function KindsAhead({ kinds }: { kinds: readonly WorldKind[] }) {
  const gl = useThree((s) => s.gl);
  const frames = useRef(0);
  useFrame(() => {
    frames.current += 1;
    if (frames.current % BREAK || !canBake(gl)) return;
    // Asking for the first one that is missing starts it, and until then nothing else is begun.
    kinds.every((kind) => workshopOf(gl).isReady(kind));
  });
  return null;
}

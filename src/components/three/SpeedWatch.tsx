import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';

const SAMPLE_MS = 500;
/** A frame this long was something loading, not a slow picture. */
const PAUSE_MS = 90;

/**
 * Reports how many frames a second its canvas draws, for as long as it is mounted. After a pause it
 * starts counting afresh.
 */
export function SpeedWatch({
  onSample,
  onGone,
}: {
  onSample: (fps: number) => void;
  onGone: () => void;
}) {
  const count = useRef({ last: 0, since: 0, frames: 0 });
  useFrame(() => {
    const now = performance.now();
    const at = count.current;
    if (now - at.last > PAUSE_MS) {
      count.current = { last: now, since: now, frames: 0 };
      return;
    }
    at.last = now;
    at.frames += 1;
    if (now - at.since < SAMPLE_MS) return;
    onSample((at.frames * 1000) / (now - at.since));
    count.current = { last: now, since: now, frames: 0 };
  });
  useEffect(() => onGone, [onGone]);
  return null;
}

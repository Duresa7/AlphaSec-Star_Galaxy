import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';

/** Longer than it takes to shut down a renderer. */
const AFTER_MS = 1000;

/**
 * Shapes and pictures that several canvases share remember every renderer that drew them, and with
 * it its canvas and the whole panel around that. So a canvas leaves its panel once both are gone.
 */
export function LetGo() {
  const canvas = useThree((s) => s.gl.domElement);
  useEffect(
    () => () =>
      void window.setTimeout(() => {
        if (!canvas.isConnected) canvas.remove();
      }, AFTER_MS),
    [canvas],
  );
  return null;
}

import { useCallback, useState } from 'react';
import { clamp } from '@/utils/math';

/** Frames a second below which a view is slow, and from which there is room to spare. */
const SLOW = 55;
const SMOOTH = 57;
const STEP = 0.15;
const LEAST = 0.55;
/** Smooth samples before a sharper picture is tried. Each time it proves too much, four times as many. */
const PATIENCE = 4;

export interface Sharpness {
  /** Share of the screen's own pixels that is drawn, per side. */
  level: number;
  slow: number;
  smooth: number;
  patience: number;
  /** How fast it ran when the level last went down. */
  before: number;
  /** Steps down in a row that made no difference. */
  wasted: number;
  /** Fewer pixels did not help, so something else sets the pace. */
  settled: boolean;
}

export const SHARP: Sharpness = {
  level: 1,
  slow: 0,
  smooth: 0,
  patience: PATIENCE,
  before: 0,
  wasted: 0,
  settled: false,
};

/** Takes in half a second of drawing. Slow chips get fewer pixels instead of a jerky picture. */
export function adjustSharpness(now: Sharpness, fps: number): Sharpness {
  if (now.settled) return now;
  const slow = fps < SLOW ? now.slow + 1 : 0;
  const smooth = fps >= SMOOTH ? now.smooth + 1 : 0;
  if (slow >= 2) {
    const wasted = now.level < 1 && fps < now.before * 1.03 ? now.wasted + 1 : 0;
    // As on a phone that saves its battery by drawing half as often.
    if (wasted >= 2) return { ...SHARP, settled: true };
    if (now.level <= LEAST) return { ...now, slow: 0, smooth: 0 };
    const level = Math.max(LEAST, now.level - STEP);
    // Further down on the same way is not another failed try.
    const patience = now.before ? now.patience : now.patience * 4;
    return { ...now, level, slow: 0, smooth: 0, patience, before: fps, wasted };
  }
  if (smooth >= now.patience && now.level < 1) {
    // What was measured before no longer says anything about a sharper picture.
    return { ...now, level: Math.min(1, now.level + STEP), slow: 0, smooth: 0, before: 0 };
  }
  return { ...now, slow, smooth };
}

/** The pixel density for a canvas, and what to tell it about its speed. */
export function useSharpness() {
  const [state, setState] = useState(SHARP);
  const sample = useCallback((fps: number) => setState((now) => adjustSharpness(now, fps)), []);
  const restore = useCallback(() => setState(SHARP), []);
  return { dpr: clamp(window.devicePixelRatio || 1, 1, 2) * state.level, sample, restore };
}

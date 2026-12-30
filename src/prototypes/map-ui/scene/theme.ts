import type { FlightStyle } from './camera';

/** How each version treats the galaxy behind its interface. */
export interface SceneTheme {
  /** Planets are lit from a yaw of 0.79, so a close-up is best taken well to one side of that. */
  flight: FlightStyle;
  background: string;
  galaxy: { core: string; inner: string; mid: string; outer: string; brightness: number };
  grid: string | null;
  /** Star streaks while the camera is travelling fast. */
  streaks: boolean;
  /** Which markers an admin may drag straight on the map. */
  dragging: 'selected' | 'any' | 'none';
  /** Whether choosing a marker slides the map to it. */
  glide: boolean;
}

export const SCENES: Record<'calm' | 'console' | 'modern', SceneTheme> = {
  calm: {
    flight: { mapPolar: 0.001, closePolar: 1.12, closeYaw: -0.4, smooth: 0.42, hop: 0.35 },
    background: '#07080c',
    galaxy: {
      core: '#e9c98f',
      inner: '#6b7480',
      mid: '#2f4654',
      outer: '#101c26',
      brightness: 0.42,
    },
    grid: null,
    streaks: false,
    dragging: 'selected',
    glide: true,
  },
  console: {
    flight: { mapPolar: 0.62, closePolar: 1.3, closeYaw: -0.62, smooth: 0.36, hop: 0.55 },
    background: '#02060b',
    galaxy: {
      core: '#d8f1ff',
      inner: '#6fb9df',
      mid: '#1f5f86',
      outer: '#0a2436',
      brightness: 0.6,
    },
    grid: '#5fb4e0',
    streaks: true,
    dragging: 'none',
    glide: true,
  },
  modern: {
    flight: { mapPolar: 0.36, closePolar: 1.2, closeYaw: 1.95, smooth: 0.34, hop: 0.3 },
    background: '#030308',
    galaxy: {
      core: '#fff4e2',
      inner: '#a9cbe6',
      mid: '#3f6fae',
      outer: '#22204e',
      brightness: 0.95,
    },
    grid: null,
    streaks: false,
    dragging: 'any',
    glide: false,
  },
};

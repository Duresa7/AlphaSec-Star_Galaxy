import { create } from 'zustand';

/** The lane under the pointer, by name. */
export const usePointedLane = create<{ name: string | null }>(() => ({ name: null }));

export function pointAtLane(name: string | null) {
  if (usePointedLane.getState().name !== name) usePointedLane.setState({ name });
}

/** Where the pointer is over open map, in pixels. Null when it is over anything else. */
export const lanePointer: { at: { x: number; y: number } | null } = { at: null };

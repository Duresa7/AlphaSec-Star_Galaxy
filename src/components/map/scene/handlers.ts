import { useLayoutEffect } from 'react';
import type { Marker } from './markers';

/** How the look on screen answers to what happens on the map. The map itself is shared. */
export interface MapHandlers {
  onPick: (marker: Marker, double: boolean) => void;
  onEmptyClick: () => void;
  onMenu?: (at: {
    x: number;
    y: number;
    point: { x: number; z: number };
    marker: Marker | null;
  }) => void;
  /** Admins may drag any marker straight on the map. */
  dragMarkers: boolean;
  /**
   * pin: what is being placed stays where it is put, and a click moves it.
   * middle: the map slides under a fixed crosshair.
   * drop: it hangs on the pointer, and a click is meant to set it down.
   */
  placing: 'pin' | 'middle' | 'drop';
  onDrop?: () => void;
}

export const mapHandlers: { current: MapHandlers } = {
  current: { onPick: () => {}, onEmptyClick: () => {}, dragMarkers: false, placing: 'pin' },
};

export function useMapHandlers(handlers: MapHandlers) {
  useLayoutEffect(() => {
    mapHandlers.current = handlers;
  });
}

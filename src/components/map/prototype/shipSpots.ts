import type { ShipModelType } from '@/types';

/** Where each ship of the opened fleet is on screen, written once a frame. The lead ship is first. */
export interface ShipSpot {
  type: ShipModelType;
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export const shipSpots: { all: ShipSpot[] } = { all: [] };
export const spotListeners = new Set<() => void>();
/** The kind of ship a readout points at right now. */
export const pointed: { type: ShipModelType | null } = { type: null };

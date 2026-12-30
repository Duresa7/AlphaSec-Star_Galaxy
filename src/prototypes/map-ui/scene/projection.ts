import type { Resolved } from '../core/store';
import type { Fleet, StarSystem } from '@/types';
import {
  DEFAULT_TOPDOWN_FLEET_MARKER_SIZE,
  DEFAULT_TOPDOWN_SYSTEM_MARKER_SIZE,
  TOPDOWN_SYSTEM_MARKER_SIZE_BY_IMPORTANCE,
} from '@/config/topDownMarkerConfig';

export interface Marker {
  id: string;
  kind: 'system' | 'fleet';
  name: string;
  detail: string;
  color: string;
  size: number;
  x: number;
  z: number;
  custom: boolean;
  /** Higher wins when two labels want the same space. */
  weight: number;
  system?: StarSystem;
  fleet?: Fleet;
}

export interface ScreenSpot {
  x: number;
  y: number;
  r: number;
}

/** Where every marker sits on screen right now. Written once a frame, read by the pointer code. */
export const screenSpots = new Map<string, ScreenSpot>();

export const systemMarkerSize = (system: StarSystem) =>
  system.markerSize ??
  TOPDOWN_SYSTEM_MARKER_SIZE_BY_IMPORTANCE[system.importance] ??
  DEFAULT_TOPDOWN_SYSTEM_MARKER_SIZE;

export const fleetMarkerSize = (fleet: Fleet) =>
  fleet.markerSize ?? DEFAULT_TOPDOWN_FLEET_MARKER_SIZE;

export const HERO_SPACING = 3.4;

/** What the close-up camera should look at, and how big it is. */
export function heroOf(resolved: Resolved): { id: string; x: number; z: number; radius: number } {
  if (resolved.kind === 'fleet') {
    const { fleet } = resolved;
    return { id: fleet.id, x: fleet.position.x, z: fleet.position.z, radius: 2.1 };
  }
  const { system } = resolved;
  const index = resolved.kind === 'planet' ? system.planets.indexOf(resolved.planet) : 0;
  return {
    id: system.id,
    x: system.position.x + Math.max(0, index) * HERO_SPACING * 2,
    z: system.position.z,
    radius: 2,
  };
}

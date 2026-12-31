import type { MapLook } from '@/types';
import type { LoadState } from './hooks';

/** What the map page hands to whichever look is on screen. */
export interface LookProps {
  load: LoadState;
  onRetry: () => void;
  tour: boolean;
  onTour: (running: boolean) => void;
}

/** The interfaces, as people choose between them. */
export const LOOKS: Array<{ id: MapLook; name: string }> = [
  { id: 'classic', name: 'Classic' },
  { id: 'modern', name: 'Modern' },
  { id: 'console', name: 'Console' },
];

/** Classic was made for a desktop. On a phone Modern takes its place, whatever was chosen. */
export const lookFor = (look: MapLook, phone: boolean): MapLook =>
  phone && look === 'classic' ? 'modern' : look;

/** Something this device remembers for good once it has happened. */
function remembered(key: string) {
  return {
    get: () => {
      try {
        return window.localStorage.getItem(key) === 'true';
      } catch {
        return false;
      }
    },
    set: () => {
      try {
        window.localStorage.setItem(key, 'true');
      } catch {
        // Private windows can refuse storage. Then it is forgotten with this visit.
      }
    },
  };
}

/** Someone has tried a new look, or closed the note that points at them. */
export const knowsNewLooks = remembered('map_new_looks_known');
/** Where each new look keeps the choice of looks. */
export const LOOKS_ARE_UNDER = {
  modern: 'Menu',
  console: 'Display',
} satisfies Record<Exclude<MapLook, 'classic'>, string>;
/** Someone who left Classic was told how to come back. */
export const knowsWayBack = remembered('map_way_back_known');

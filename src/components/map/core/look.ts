import type { MapLook } from '@/types';
import type { LoadState } from './hooks';

/** What the map page hands to whichever look is on screen. */
export interface LookProps {
  load: LoadState;
  onRetry: () => void;
  tour: boolean;
  onTour: (running: boolean) => void;
}

/** The two interfaces, as people choose between them. */
export const LOOKS: Array<{ id: MapLook; name: string }> = [
  { id: 'modern', name: 'Modern' },
  { id: 'console', name: 'Console' },
];

export const otherLook = (look: MapLook) => LOOKS.find((l) => l.id !== look) ?? LOOKS[0];

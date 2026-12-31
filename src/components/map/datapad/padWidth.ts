import { clamp } from '@/utils/math';
import { useScreenWidth } from '../core/hooks';

/** A little narrower on a tablet, so the ships keep their half of the screen. */
export const usePadWidth = () => Math.round(clamp(useScreenWidth() * 0.36, 348, 424));

/** How far up it can be pulled on a phone. */
export const padHeights = (screen: number) => [Math.round(screen * 0.52), screen - 84];

import type { MapOnScreen } from '../arrival';

export type SceneName = 'hyperspace' | 'holotable' | 'dust';

/** What the page tells the worker. */
export type Order =
  | {
      type: 'start';
      canvas: OffscreenCanvas;
      scene: SceneName;
      width: number;
      height: number;
      /** Pixels of the picture for each pixel of the page. */
      ratio: number;
      heading?: [number, number, number];
    }
  | { type: 'resize'; width: number; height: number }
  | { type: 'arrive'; map: MapOnScreen | null };

/** What the worker tells the page. */
export type Report = 'drawn' | 'leaving' | 'done' | 'failed';

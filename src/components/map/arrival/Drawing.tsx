import { useEffect, useRef } from 'react';
import { clearArrival, useArrival } from './arrival';
import type { Order, Report, SceneName } from './drawing/messages';

/** Where one pixel of the picture is enough, more of them would only slow the map down. */
const SHARPEST: Record<SceneName, number> = { hyperspace: 1, holotable: 2, dust: 1.5 };

/**
 * A scene drawn by a worker, which goes on smoothly while the page is busy building the map.
 * With `heading` it is the dust that ships fly through.
 */
export function Drawing({
  scene,
  heading,
  leave,
  onLeaving,
  onFailed,
}: {
  scene: SceneName;
  heading?: [number, number, number];
  /** Only for dust, which leaves together with the ships and not with the map. */
  leave?: boolean;
  onLeaving?: () => void;
  onFailed?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const worker = useRef<Worker | null>(null);
  const map = useArrival((s) => s.map);

  useEffect(() => {
    // A canvas can be handed over only once, so every worker gets one of its own.
    const canvas = document.createElement('canvas');
    box.current!.append(canvas);
    const mine = new Worker(new URL('./drawing/worker.ts', import.meta.url), { type: 'module' });
    worker.current = mine;
    const tell = (order: Order, transfer: Transferable[] = []) => mine.postMessage(order, transfer);
    const size = () => ({ width: window.innerWidth, height: window.innerHeight });
    const ratio = Math.min(window.devicePixelRatio, SHARPEST[scene]);
    const offscreen = canvas.transferControlToOffscreen();
    tell({ type: 'start', canvas: offscreen, scene, ratio, heading, ...size() }, [offscreen]);
    const onResize = () => tell({ type: 'resize', ...size() });
    window.addEventListener('resize', onResize);
    mine.onmessage = ({ data }: MessageEvent<Report>) => {
      if (data === 'drawn') canvas.dataset.drawn = '';
      if (data === 'leaving') onLeaving?.();
      if (data === 'failed') onFailed?.();
      if (data === 'done' && scene !== 'dust') clearArrival();
    };
    mine.onerror = () => onFailed?.();
    return () => {
      window.removeEventListener('resize', onResize);
      mine.terminate();
      canvas.remove();
    };
  }, [scene, heading, onLeaving, onFailed]);

  useEffect(() => {
    const goes = scene === 'dust' ? leave : map !== null;
    if (goes) worker.current?.postMessage({ type: 'arrive', map } satisfies Order);
  }, [scene, leave, map]);

  return <div ref={box} className={`ld-drawing ld-${scene}`} />;
}

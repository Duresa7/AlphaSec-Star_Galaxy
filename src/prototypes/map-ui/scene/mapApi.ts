import { useProto } from '../core/store';
import { mapCamera } from './camera';

/** Run after every frame's label positions are known. Used to pin interface pieces to the map. */
export const frameListeners = new Set<() => void>();

export const labelBoxes = new Map<string, { x: number; y: number; w: number; h: number }>();

/** Where the thing being placed would land. Null means the middle of the view. */
export const GHOST_SPOT = 'ghost';
export const ghost: { point: { x: number; z: number } | null } = { point: null };

const PAD = 14;

/** Frames every system and fleet, however far out they are. */
export function resetView() {
  const { systems, fleets } = useProto.getState();
  const points = [...systems, ...fleets].map((t) => t.position);
  if (points.length === 0) return mapCamera.home({ x: 0, z: 0, rx: 110, rz: 110 });
  const xs = points.map((p) => p.x);
  const zs = points.map((p) => p.z);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  mapCamera.home({
    x: (x0 + x1) / 2,
    z: (z0 + z1) / 2,
    rx: Math.max(40, (x1 - x0) / 2 + PAD),
    rz: Math.max(40, (z1 - z0) / 2 + PAD),
  });
}

export const zoomIn = () => mapCamera.zoom(0.72);
export const zoomOut = () => mapCamera.zoom(1.38);

/** Saves what is on screen, with the names, as a picture. */
export function downloadMap(title: string, view: string) {
  const canvas = document.querySelector<HTMLCanvasElement>('.map-canvas canvas');
  if (!canvas) return;
  const box = canvas.getBoundingClientRect();
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d');
  if (!ctx) return;
  ctx.drawImage(canvas, 0, 0);
  ctx.scale(canvas.width / box.width, canvas.height / box.height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  document.querySelectorAll<HTMLElement>('.map-label[data-shown]').forEach((el) => {
    const r = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
    ctx.fillStyle = style.color;
    const text = el.firstChild?.textContent ?? '';
    const x = r.left - box.left + r.width / 2;
    const y = r.top - box.top + parseFloat(style.fontSize) * 0.7;
    ctx.strokeText(text, x, y);
    ctx.fillText(text, x, y);
  });
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 20px sans-serif';
  ctx.fillText(title, box.width / 2, 30);
  ctx.font = '400 14px sans-serif';
  ctx.fillText(view, box.width / 2, 54);
  const link = document.createElement('a');
  link.download = 'galaxy-map.png';
  link.href = out.toDataURL('image/png');
  link.click();
}

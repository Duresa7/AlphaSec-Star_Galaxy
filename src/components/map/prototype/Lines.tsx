import { useEffect, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';
import { mapView } from '../scene/mapView';
import { pointed, shipSpots, spotListeners, type ShipSpot } from './shipSpots';

const LOCK_MS = 420;
const PAD = 8;
const LINE = 100;
const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

interface Point {
  x: number;
  y: number;
}
interface Readout {
  type: string | undefined;
  from: Point;
  up: boolean;
}

/**
 * Brackets around the ships and a line from each readout to the ship it is about, moved once a
 * frame so that they stay on the ships while the view turns. Readouts name their ship with
 * `data-ship`, and where the line leaves them with `data-from`.
 */
export function Lines({ on }: { on: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el || !on) return;
    const pieces = new Map<string, HTMLElement>();
    const used = new Set<string>();
    const place = (key: string, name: string, transform: string, opacity: number) => {
      let piece = pieces.get(key);
      if (!piece) {
        piece = document.createElement('i');
        piece.className = name;
        el.append(piece);
        pieces.set(key, piece);
      }
      used.add(key);
      piece.style.transform = transform;
      const shown = String(opacity);
      if (piece.style.opacity !== shown) piece.style.opacity = shown;
      return piece;
    };
    const stroke = (key: string, a: Point, b: Point, drawn: number, opacity: number) => {
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const long = (Math.hypot(dx, dy) / LINE) * drawn;
      const turn = Math.atan2(dy, dx);
      place(
        key,
        'sv-line',
        `translate(${a.x.toFixed(1)}px,${a.y.toFixed(1)}px) rotate(${turn.toFixed(4)}rad) scaleX(${long.toFixed(4)})`,
        opacity,
      );
    };
    const began = performance.now();
    // Where the readouts are hardly ever changes, and asking for it makes the page work.
    let readouts: Readout[] = [];
    let frame = 0;
    let stood = 0;
    const draw = () => {
      // A desk on its way up or down takes its readouts along.
      const stands = document.querySelector('.con-desk')?.getBoundingClientRect().top ?? 0;
      if (frame++ % 6 === 0 || stands !== stood) readouts = findReadouts();
      stood = stands;
      const passed = reduce ? 1 : Math.min(1, (performance.now() - began) / LOCK_MS);
      const lock = 1 - (1 - passed) ** 4;
      const { all } = shipSpots;
      const { width, height } = mapView;
      used.clear();
      all.forEach((spot, i) => {
        // The lead ship is always marked. The others are while their readout is pointed at.
        const marked = pointed.type === null ? !i : pointed.type === spot.type;
        const w = (spot.right - spot.left) / 2;
        const h = (spot.bottom - spot.top) / 2;
        if (!marked || w <= 4 || w >= width || spot.right <= 0 || spot.left >= width) return;
        // They close in on the ship as it is reached, and hold on to it from then on.
        const grow = 1 + (1 - lock) * 0.35;
        const [x, y] = [(spot.left + spot.right) / 2, (spot.top + spot.bottom) / 2];
        const [bw, bh] = [w * grow + PAD, h * grow + PAD];
        CORNERS.forEach(([sx, sy], corner) => {
          const at = `translate(${(x + sx * bw).toFixed(1)}px,${(y + sy * bh).toFixed(1)}px)`;
          const piece = place(`b${i}${corner}`, 'sv-bracket', `${at} scale(${-sx},${-sy})`, lock);
          piece.toggleAttribute('data-small', i > 0);
        });
      });
      readouts.forEach(({ type, from, up }, i) => {
        const to = nearest(all, type, from, up);
        if (!to || to.x < -40 || to.x > width + 40 || to.y > height) return;
        const elbow = up ? { x: from.x, y: from.y - 18 } : { x: from.x - 34, y: from.y };
        const quiet = pointed.type !== null && pointed.type !== type;
        const strong = quiet ? 0.15 : pointed.type ? 1 : 0.72;
        stroke(`e${i}`, from, elbow, 1, strong);
        stroke(`l${i}`, elbow, to, lock, strong);
        const end = `translate(${to.x.toFixed(1)}px,${to.y.toFixed(1)}px) rotate(45deg)`;
        place(`p${i}`, 'sv-end', end, lock < 1 ? 0 : strong);
      });
      for (const [key, piece] of pieces) {
        if (!used.has(key) && piece.style.opacity !== '0') piece.style.opacity = '0';
      }
    };
    spotListeners.add(draw);
    return () => {
      spotListeners.delete(draw);
      pieces.forEach((piece) => piece.remove());
    };
  }, [on, reduce]);
  return <div ref={ref} className="sv-lines" aria-hidden="true" />;
}

/** Where a line leaves each readout that can be seen. */
function findReadouts(): Readout[] {
  return [...document.querySelectorAll<HTMLElement>('[data-ship]')].flatMap((readout) => {
    const box = readout.getBoundingClientRect();
    if (!box.width || readout.closest('[inert]')) return [];
    const up = readout.dataset.from === 'top';
    const screen = readout.closest('.con-screen')?.getBoundingClientRect();
    // In the desk the line comes out of its front edge, right above the readout.
    const desk = screen && readout.closest('.con-desk')?.getBoundingClientRect();
    const from = up
      ? { x: box.left + box.width / 2, y: desk ? desk.top + 26 : box.top }
      : { x: box.left, y: box.top + 22 };
    // What has scrolled out of its list, or out of the panel around that, has no line.
    if (screen && (from.x > screen.right - 20 || from.x < screen.left)) return [];
    let holder = readout.parentElement?.closest('[data-window]');
    while (holder) {
      const around = holder.getBoundingClientRect();
      const across = from.x < around.left || from.x > around.right;
      if (across || (!up && (from.y < around.top || from.y > around.bottom))) return [];
      holder = holder.parentElement?.closest('[data-window]');
    }
    return [{ type: readout.dataset.ship, from, up }];
  });
}

/** The nearest corner of the nearest ship of that kind. */
function nearest(all: ShipSpot[], type: string | undefined, from: Point, up: boolean) {
  let best: (Point & { d: number }) | null = null;
  // The lead ship's readout points at the lead ship, wherever its escorts are.
  const ships = all[0]?.type === type ? all.slice(0, 1) : all.filter((s) => s.type === type);
  for (const s of ships) {
    // From above, the line comes down on the back of the ship and not across what is behind it.
    const above = !up && from.y < s.top;
    const x = up
      ? Math.min(s.right, Math.max(s.left, from.x))
      : above
        ? s.right - (s.right - s.left) * 0.3
        : s.right + PAD;
    const y = up ? s.bottom + PAD : Math.min(s.bottom + PAD, Math.max(s.top - PAD, from.y));
    const d = Math.hypot(x - from.x, y - from.y);
    if (!best || d < best.d) best = { x, y, d };
  }
  return best;
}

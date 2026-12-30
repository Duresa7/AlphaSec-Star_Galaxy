import { useEffect, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';
import { AROUND, routeTo, type Exit, type Point, type Route } from './routes';
import { useMark, type Targets } from './targets';

const DRAW_MS = 260;
/** On arrival every kind of ship is pointed out once, one after the other. */
const CALL_MS = 460;
const MOST_CALLED = 4;
/** How long the piece is that lines are stretched from. */
const PIECE = 100;
const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

const strong = (part: number) => 1 - (1 - part) ** 4;

interface Readout {
  key: string;
  exit: Exit;
}

/**
 * A line from what is marked on the panel to where it is in the picture, and brackets around it.
 * With nothing marked that is the lead ship. They are moved once a frame, so they hold on to the
 * ships while the view turns. Readouts name what they are about with `data-spot`.
 */
export function TargetLines({
  targets,
  rest,
  on,
  nameOf,
}: {
  targets: Targets;
  /** What the line leads to while nothing is pointed at. */
  rest: string | null;
  on: boolean;
  nameOf: (key: string) => string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const tag = useRef<HTMLParagraphElement>(null);
  const reduce = useReducedMotion();
  const mark = useMark(targets);
  const named = mark.key !== null && mark.from === 'view' ? mark.key : null;

  useEffect(() => {
    const layer = ref.current;
    if (!layer || !on) return;
    const pieces = new Map<string, HTMLElement>();
    const used = new Set<string>();
    const place = (id: string, name: string, transform: string) => {
      let piece = pieces.get(id);
      if (!piece) {
        piece = document.createElement('i');
        piece.className = name;
        layer.append(piece);
        pieces.set(id, piece);
      }
      used.add(id);
      piece.style.transform = transform;
      if (piece.style.opacity !== '1') piece.style.opacity = '1';
      return piece;
    };
    const at = ({ x, y }: Point) => `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;

    const began = performance.now();
    let marked: string | null = null;
    let since = began;
    let readouts: Readout[] = [];
    let route: Route | null = null;
    let origin = { x: 0, y: 0, width: 0, height: 0 };
    let frame = 0;
    let stood = 0;
    let places = '';
    let calling: string[] | null = reduce ? [] : null;
    const desk = document.querySelector('.con-desk');

    const draw = () => {
      const now = performance.now();
      // Where the readouts are hardly ever changes, and asking for it makes the page work. A desk
      // on its way up or down takes its readouts along.
      const stands = desk?.getBoundingClientRect().top ?? 0;
      const look = frame++ % 6 === 0 || stands !== stood;
      stood = stands;
      if (look) {
        readouts = findReadouts(layer);
        const [mine, picture] = [layer, targets.canvas].map((el) => el?.getBoundingClientRect());
        if (mine && picture) {
          const { width, height } = picture;
          origin = { x: picture.left - mine.left, y: picture.top - mine.top, width, height };
        }
      }
      const { spots } = targets;
      const before = places;
      places = spots.map((s) => `${s.left | 0} ${s.top | 0}`).join();
      if (!calling && spots.length && readouts.length) {
        const kinds = new Set(readouts.map((r) => r.key).filter((key) => key !== rest));
        const there = [...kinds].filter((key) => spots.some((s) => s.key === key));
        calling = there.slice(0, MOST_CALLED - 1);
      }
      if (targets.mark.key !== null) calling = [];
      const called = calling?.[Math.floor((now - began) / CALL_MS)];
      const resting = targets.mark.key === null && !called;
      const key = targets.mark.key ?? called ?? rest;
      const fresh = key !== marked;
      if (fresh) {
        marked = key;
        since = now;
      }
      if (fresh || look || places !== before) {
        const readout = readouts.find((r) => r.key === key);
        const exit = readout && {
          ...readout.exit,
          x: readout.exit.x - origin.x,
          y: readout.exit.y - origin.y,
        };
        route =
          key && exit
            ? routeTo(key, spots, exit, origin, fresh ? null : (route?.way ?? null))
            : null;
      }
      const lock = reduce ? 1 : strong(Math.min(1, (now - since) / DRAW_MS));
      used.clear();
      let label: Point | null = null;
      spots.forEach((spot, i) => {
        if (spot.key !== key || spot.flat || (resting && !spot.first)) return;
        const [w, h] = [(spot.right - spot.left) / 2, (spot.bottom - spot.top) / 2];
        if (!(w > 4) || w >= origin.width || spot.right <= 0 || spot.left >= origin.width) return;
        // They close in on what they mark, and hold on to it from then on.
        const grow = 1 + (1 - lock) * 0.3;
        const x = (spot.left + spot.right) / 2 + origin.x;
        const y = (spot.top + spot.bottom) / 2 + origin.y;
        const [bw, bh] = [w * grow + AROUND, h * grow + AROUND];
        const small = Math.min(w, h) < 34;
        CORNERS.forEach(([sx, sy], corner) => {
          const to = at({ x: x + sx * bw, y: y + sy * bh });
          const piece = place(`b${i}${corner}`, 'up-bracket', `${to} scale(${-sx},${-sy})`);
          piece.toggleAttribute('data-small', small);
        });
        if (!label || y + bh < label.y) label = { x: x - bw, y: y + bh + 6 };
      });
      if (route) {
        const points = route.points.map((p) => ({ x: p.x + origin.x, y: p.y + origin.y }));
        const lengths = points
          .slice(1)
          .map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
        let left = lengths.reduce((sum, n) => sum + n, 0) * lock;
        lengths.forEach((length, i) => {
          const drawn = Math.min(length, left);
          left -= drawn;
          const [a, b] = [points[i], points[i + 1]];
          const turn = Math.atan2(b.y - a.y, b.x - a.x);
          const stretch = (drawn / PIECE).toFixed(4);
          place(`l${i}`, 'up-line', `${at(a)} rotate(${turn.toFixed(4)}rad) scaleX(${stretch})`);
        });
        if (lock > 0.98) place('end', 'up-end', `${at(points[points.length - 1])} rotate(45deg)`);
        place('start', 'up-start', at(points[0]));
      }
      for (const [id, piece] of pieces) {
        if (!used.has(id) && piece.style.opacity !== '0') piece.style.opacity = '0';
      }
      if (tag.current) {
        const spot = label as Point | null;
        tag.current.style.opacity = spot ? '1' : '0';
        if (spot) {
          const x = Math.min(spot.x, origin.x + origin.width - tag.current.offsetWidth - 8);
          tag.current.style.transform = at({ x: Math.max(8, x), y: spot.y });
        }
      }
    };
    targets.drawn.add(draw);
    return () => {
      targets.drawn.delete(draw);
      pieces.forEach((piece) => piece.remove());
    };
  }, [on, reduce, targets, rest]);

  return (
    <div ref={ref} className="up-lines" aria-hidden="true">
      {named && (
        <p ref={tag} className="up-tag">
          {nameOf(named)}
        </p>
      )}
    </div>
  );
}

/** Where a line leaves each readout that can be seen. */
function findReadouts(layer: HTMLElement): Readout[] {
  const around = layer.closest('.map-builder, .map-look') ?? document;
  return [...around.querySelectorAll<HTMLElement>('[data-spot]')].flatMap((readout) => {
    if (readout.closest('[inert]')) return [];
    const box = readout.getBoundingClientRect();
    if (!box.width) return [];
    const desk = readout.closest('.con-desk');
    const screen = readout.closest('.con-screen')?.getBoundingClientRect();
    const sheet = readout.closest('.p-sheet')?.getBoundingClientRect();
    const up = readout.dataset.from === 'top' || Boolean(desk ?? sheet);
    // The line comes out of the edge of the case beside the readout, or of whatever it lies in below
    // the picture.
    const edge = readout.closest('[data-case]')?.getBoundingClientRect().left ?? box.left;
    const inside = box.top + Math.min(30, box.height / 2);
    const from = up
      ? {
          x: box.left + Math.min(box.width / 2, 90),
          y: screen && desk ? edgeOf(desk, box.left) : (sheet?.top ?? box.top),
        }
      : { x: edge, y: inside };
    // What has scrolled out of sight has no line.
    let holder = readout.parentElement?.closest('[data-window]');
    while (holder) {
      const seen = holder.getBoundingClientRect();
      const across = up ? from.x : box.left + 1;
      if (across < seen.left || across > seen.right) return [];
      if (inside < seen.top || inside > seen.bottom) return [];
      holder = holder.parentElement?.closest('[data-window]');
    }
    return [{ key: readout.dataset.spot ?? '', exit: { ...from, up } }];
  });
}

/** Half of the part of the desk that is raised, and how much higher that is. */
const CROWN = { half: 300, high: 38 };

/** A little below the edge of the desk, which covers where the line begins. */
function edgeOf(desk: Element, x: number) {
  const { left, width, top } = desk.getBoundingClientRect();
  const beside = width > CROWN.half * 2.2 && Math.abs(x + 90 - left - width / 2) > CROWN.half;
  return top + 20 + (beside ? CROWN.high : 0);
}

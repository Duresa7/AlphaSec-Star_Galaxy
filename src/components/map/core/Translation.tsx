import { useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { AUREBESH } from './aurebesh';

/** Nothing is translated until the panel has all but come to rest. */
const HOLD_MS = 240;
/** From the first letter to the last. */
const SWEEP_MS = 480;
/** How long a letter searches, and how long it stays with one guess. */
const SEARCH_MS = 170;
const GUESS_MS = 45;
/** How far a letter may be squeezed to stand where its word will be. */
const SQUEEZE = 0.62;

const LETTERS = Object.keys(AUREBESH);
const shapes = new Map<string, Path2D>();
const shapeOf = (letter: string) => {
  let shape = shapes.get(letter);
  if (!shape) shapes.set(letter, (shape = new Path2D(AUREBESH[letter][1])));
  return shape;
};

/** One letter, where it stands in English and where it stands in its Aurebesh word. */
interface Letter {
  text: string;
  /** Null for a figure or a sign, which has no letter of its own. */
  sign: string | null;
  x: number;
  baseline: number;
  cell: { x: number; width: number };
  height: number;
  font: string;
  color: string;
  opacity: number;
  /** When it starts to change. */
  at: number;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const meet = (a: Box, b: Box): Box => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
});

const spelled = (text: string, transform: string) =>
  transform === 'uppercase'
    ? text.toUpperCase()
    : transform === 'lowercase'
      ? text.toLowerCase()
      : text;

/** Every letter of these elements that can be seen, as it is laid out now. */
function read(g: CanvasRenderingContext2D, holder: Element, parts: Element[]): Letter[] {
  const outer = holder.getBoundingClientRect();
  // What stands in it is placed from inside its border.
  const left = outer.left + holder.clientLeft;
  const top = outer.top + holder.clientTop;
  const frame = {
    left,
    top,
    right: left + holder.clientWidth,
    bottom: top + holder.clientHeight,
  };
  const letters: Letter[] = [];
  const seen = new Map<Element, { view: Box; opacity: number }>();
  const lookAt = (el: Element): { view: Box; opacity: number } => {
    const known = seen.get(el);
    if (known) return known;
    if (el === holder) return { view: frame, opacity: 1 };
    const above = el.parentElement ? lookAt(el.parentElement) : { view: frame, opacity: 1 };
    const style = getComputedStyle(el);
    const found = {
      view:
        style.overflowX === 'visible' ? above.view : meet(above.view, el.getBoundingClientRect()),
      opacity: above.opacity * Number(style.opacity),
    };
    seen.set(el, found);
    return found;
  };
  const range = document.createRange();
  for (const part of parts) {
    const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      const raw = node.nodeValue ?? '';
      if (!el || !raw.trim()) continue;
      const { view, opacity } = lookAt(el);
      if (view.right - view.left < 2 || view.bottom <= view.top || opacity === 0) continue;
      const style = getComputedStyle(el);
      const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      g.font = font;
      const ascent = g.measureText('H').fontBoundingBoxAscent;
      const height = g.measureText('H').actualBoundingBoxAscent;
      for (const { 0: word, index } of raw.matchAll(/\S+/g)) {
        let line: Letter[] = [];
        const settle = () => {
          // The signs are of one width, so a word is shared out evenly among them.
          const last = line[line.length - 1];
          if (!last) return;
          const from = line[0].x;
          const width = (last.x + last.cell.width - from) / line.length;
          line.forEach((l, i) => (l.cell = { x: from + i * width, width }));
          letters.push(...line);
          line = [];
        };
        let at = index;
        for (const char of word) {
          range.setStart(node, at);
          range.setEnd(node, (at += char.length));
          const box = range.getBoundingClientRect();
          const x = (box.left + box.right) / 2;
          const y = (box.top + box.bottom) / 2;
          const shown = x > view.left && x < view.right && y > view.top && y < view.bottom;
          if (!box.width || !shown) continue;
          const baseline = box.top - frame.top + ascent;
          if (line.length && Math.abs(line[0].baseline - baseline) > 1) settle();
          const sign = char.toLowerCase();
          line.push({
            text: spelled(char, style.textTransform),
            sign: sign in AUREBESH ? sign : null,
            x: box.left - frame.left,
            baseline,
            cell: { x: 0, width: box.width },
            height,
            font,
            color: style.color,
            opacity,
            at: 0,
          });
        }
        settle();
      }
    }
  }
  // It is read like a page: down, and along each line.
  const first = Math.min(...letters.map((l) => l.baseline));
  const deep = Math.max(1, Math.max(...letters.map((l) => l.baseline)) - first);
  for (const l of letters) {
    const along = l.x / holder.clientWidth;
    l.at = HOLD_MS + SWEEP_MS * (0.7 * ((l.baseline - first) / deep) + 0.3 * along);
  }
  return letters;
}

function drawSign(g: CanvasRenderingContext2D, letter: Letter, sign: string) {
  const [width] = AUREBESH[sign];
  const { cell, baseline } = letter;
  const across = Math.min((cell.width * 0.8) / width, letter.height / 100);
  const up = Math.min(letter.height / 100, across / SQUEEZE);
  g.save();
  g.translate(cell.x + (cell.width - width * across) / 2, baseline - letter.height / 2 - 50 * up);
  g.scale(across, up);
  g.fill(shapeOf(sign));
  g.restore();
}

/**
 * Whatever is opened arrives in Aurebesh and is translated as you look at it. This is drawn over
 * the element it stands in: the words themselves are there from the start, for whoever has them
 * read out, and are only see-through until it is done. It never makes anyone wait: a click, a key
 * or the wheel ends it, and so does a change of the words.
 */
export function Translation({ of }: { of?: string }) {
  const reduce = useReducedMotion();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [done, setDone] = useState(false);
  useLayoutEffect(() => {
    const el = canvas.current;
    const holder = el?.parentElement;
    if (!el || !holder) return;
    const { clientWidth: width, clientHeight: height } = holder;
    const g = width && height ? el.getContext('2d') : null;
    const parts = of ? [...holder.querySelectorAll(of)] : [holder];
    const letters = g ? read(g, holder, parts) : [];
    if (!g || !letters.length) {
      setDone(true);
      return;
    }
    const sharp = Math.min(window.devicePixelRatio || 1, 2);
    el.width = Math.ceil(width * sharp);
    el.height = Math.ceil(height * sharp);
    el.style.width = `${el.width / sharp}px`;
    el.style.height = `${el.height / sharp}px`;
    const searching = getComputedStyle(el).color;
    const words = () => parts.map((p) => p.textContent).join('\n');
    const before = words();

    const draw = (t: number) => {
      g.setTransform(sharp, 0, 0, sharp, 0, 0);
      g.clearRect(0, 0, width, height);
      letters.forEach((letter, i) => {
        const since = t - letter.at;
        g.globalAlpha = letter.opacity;
        g.fillStyle = letter.color;
        if (since >= SEARCH_MS) {
          g.font = letter.font;
          g.fillText(letter.text, letter.x, letter.baseline);
        } else if (since >= 0) {
          g.fillStyle = searching;
          const guess = Math.floor(since / GUESS_MS);
          drawSign(g, letter, LETTERS[(i * 7 + guess * 11) % LETTERS.length]);
        } else if (letter.sign) {
          drawSign(g, letter, letter.sign);
        }
      });
    };

    let frame = 0;
    let start: number | null = null;
    const stop = () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      for (const p of parts) p.removeAttribute('data-translating');
      for (const type of ENDS) window.removeEventListener(type, end, true);
    };
    const end = () => {
      stop();
      setDone(true);
    };
    const step = (now: number) => {
      start ??= now;
      const t = now - start;
      if (t >= HOLD_MS + SWEEP_MS + SEARCH_MS) return end();
      draw(t);
      frame = requestAnimationFrame(step);
    };
    const changes = new MutationObserver(() => words() !== before && end());
    for (const p of parts) {
      p.setAttribute('data-translating', '');
      changes.observe(p, { childList: true, characterData: true, subtree: true });
    }
    for (const type of ENDS) window.addEventListener(type, end, true);
    draw(0);
    frame = requestAnimationFrame(step);
    return stop;
  }, [of]);
  if (reduce || done) return null;
  return <canvas ref={canvas} className="p-translation" aria-hidden="true" />;
}

const ENDS = ['pointerdown', 'keydown', 'wheel', 'resize'];

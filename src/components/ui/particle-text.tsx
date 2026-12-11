/*
 * Adapted from the "particle-text" component in xevrion/ui-lab.
 *
 * MIT License
 *
 * Copyright (c) 2026 Yash Bavadiya
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { useReducedMotion } from 'framer-motion';
import { cn } from '@/lib/utils';

// Sampling pitch in CSS px: dense enough to read as letters, light enough for any phone.
const PITCH = 3.6;
const DOT = 1.15;
// Share of a grid cell that must be inked for it to get a particle.
const MIN_INK = 0.2;
// Hard cap, so long text can't balloon the loop.
const MAX_PARTICLES = 2400;
// The cursor pushes particles within this radius, hardest at the centre.
const FIELD = 64;
const PUSH = 6000;
// Home springs. A damping ratio of 0.7 lets letters overshoot a touch as they
// land, which reads as elastic instead of snapping into a grid.
const STIFFNESS = 120;
const DAMPING_RATIO = 0.7;
// Each particle's spring is varied by up to this share, so reassembling text
// arrives as a swarm instead of one rigid scaling shape.
const JITTER = 0.35;
// Explosion speed range in px/s; a spread keeps the burst from being a ring.
const BURST_MIN = 500;
const BURST_MAX = 1600;
const REST = 0.05;
// Reduced motion: particles near the pointer fade to this instead of moving.
const DIM = 0.3;
const BANDS = 4;

function bandOf(alpha: number) {
  return Math.min(BANDS - 1, Math.floor(((alpha - DIM) / (1 - DIM)) * BANDS));
}

/** The dots, lent out to be animated elsewhere: positions and homes in viewport px. */
export type LentDots = {
  x: Float32Array;
  y: Float32Array;
  homeX: Float32Array;
  homeY: Float32Array;
  color: string;
  dot: number;
};

export type ParticleTextHandle = {
  /** Hands the dots over and stops drawing them. Null if there are none or they're already lent. */
  lend: () => LentDots | null;
  /** Takes the dots back at these viewport positions; they spring home from there. */
  restore: (x: Float32Array, y: Float32Array) => void;
};

type ParticleTextProps = {
  lines: string[];
  lineClassName?: string;
  /** Runs on click instead of the burst. */
  onActivate?: (e: MouseEvent) => void;
  ref?: Ref<ParticleTextHandle>;
};

/**
 * Text drawn as dots that part around the cursor and burst when clicked. The
 * real text stays in the page, invisible, so it keeps its layout and stays
 * readable to screen readers; the dots are sampled from where its glyphs sit.
 */
export function ParticleText({ lines, lineClassName, onActivate, ref }: ParticleTextProps) {
  const reduce = useReducedMotion() ?? false;
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const controls = useRef<ParticleTextHandle | null>(null);
  const activate = useRef(onActivate);
  // Outlives the drawing effect, so a re-run of it while the dots are out stays blank.
  const lentRef = useRef(false);
  const text = lines.join('\n');

  useEffect(() => {
    activate.current = onActivate;
  });

  useImperativeHandle(
    ref,
    () => ({
      lend: () => controls.current?.lend() ?? null,
      restore: (x, y) => controls.current?.restore(x, y),
    }),
    [],
  );

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!wrap || !canvas || !ctx) return;

    // Flat typed arrays keep the per-frame loop allocation free.
    let count = 0;
    let homeX = new Float32Array(0);
    let homeY = new Float32Array(0);
    let px = new Float32Array(0);
    let py = new Float32Array(0);
    let vx = new Float32Array(0);
    let vy = new Float32Array(0);
    let stiff = new Float32Array(0);
    let alpha = new Float32Array(0);

    let width = 0;
    let height = 0;
    let pointer: { x: number; y: number } | null = null;
    let frameId = 0;
    let pending = 0;
    let then = 0;
    let inView = true;
    let visible = true;
    let alive = true;

    // Draws each character of the real text at its own layout box on an
    // offscreen canvas, then keeps one particle per filled grid cell.
    const sample = () => {
      const dpr = window.devicePixelRatio || 1;
      const off = document.createElement('canvas');
      off.width = Math.round(width * dpr);
      off.height = Math.round(height * dpr);
      const o = off.getContext('2d', { willReadFrequently: true });
      if (!o || !off.width || !off.height) return;
      o.scale(dpr, dpr);
      o.fillStyle = '#fff';
      o.textAlign = 'center';
      o.textBaseline = 'middle';
      const origin = canvas.getBoundingClientRect();
      const range = document.createRange();
      for (const line of wrap.querySelectorAll<HTMLElement>('.particle-text__line')) {
        const node = line.firstChild;
        const chars = node?.textContent ?? '';
        if (!node) continue;
        const style = getComputedStyle(line);
        o.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        for (let i = 0; i < chars.length; i++) {
          if (!chars[i].trim()) continue;
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const box = range.getBoundingClientRect();
          o.fillText(
            chars[i],
            box.left - origin.left + box.width / 2,
            box.top - origin.top + box.height / 2,
          );
        }
      }
      const data = o.getImageData(0, 0, off.width, off.height).data;

      const xs: number[] = [];
      const ys: number[] = [];
      let pitch = PITCH;
      // Wider pitch until it fits the cap; one pass for short text.
      for (;;) {
        xs.length = 0;
        ys.length = 0;
        // Each cell totals the ink inside it, so a hairline thinner than the
        // grid still earns dots, and each dot sits on the ink's centre, so the
        // dots follow the stroke instead of the grid.
        const cell = pitch * dpr;
        const cols = Math.ceil(off.width / cell);
        const ink = new Float32Array(cols * Math.ceil(off.height / cell));
        const sumX = new Float32Array(ink.length);
        const sumY = new Float32Array(ink.length);
        for (let y = 0; y < off.height; y++) {
          const row = Math.floor(y / cell) * cols;
          for (let x = 0; x < off.width; x++) {
            const a = data[(y * off.width + x) * 4 + 3];
            if (!a) continue;
            const c = row + Math.floor(x / cell);
            ink[c] += a;
            sumX[c] += a * (x + 0.5);
            sumY[c] += a * (y + 0.5);
          }
        }
        const enough = 255 * cell * cell * MIN_INK;
        for (let c = 0; c < ink.length; c++) {
          if (ink[c] < enough) continue;
          xs.push(sumX[c] / ink[c] / dpr);
          ys.push(sumY[c] / ink[c] / dpr);
        }
        if (xs.length <= MAX_PARTICLES) break;
        pitch *= 1.15;
      }

      const next = xs.length;
      const keep = Math.min(count, next);
      const nx = new Float32Array(next);
      const ny = new Float32Array(next);
      const nvx = new Float32Array(next);
      const nvy = new Float32Array(next);
      // Existing particles keep their position and fly to their new home;
      // new ones start at home so a first paint is already the text.
      for (let i = 0; i < next; i++) {
        nx[i] = i < keep ? px[i] : xs[i];
        ny[i] = i < keep ? py[i] : ys[i];
        nvx[i] = i < keep ? vx[i] : 0;
        nvy[i] = i < keep ? vy[i] : 0;
      }
      homeX = Float32Array.from(xs);
      homeY = Float32Array.from(ys);
      px = nx;
      py = ny;
      vx = nvx;
      vy = nvy;
      stiff = new Float32Array(next);
      alpha = new Float32Array(next).fill(1);
      for (let i = 0; i < next; i++) {
        stiff[i] = STIFFNESS * (1 - JITTER + Math.random() * JITTER * 2);
      }
      count = next;
    };

    const layout = () => {
      const dpr = window.devicePixelRatio || 1;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sample();
    };

    const color = getComputedStyle(canvas).color;
    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      if (lentRef.current) return;
      ctx.fillStyle = color;
      if (reduce) {
        // Grouped into four alpha bands, so it's still four fills, not thousands.
        for (let band = 0; band < BANDS; band++) {
          ctx.globalAlpha = DIM + ((1 - DIM) * (band + 1)) / BANDS;
          ctx.beginPath();
          for (let i = 0; i < count; i++) {
            if (bandOf(alpha[i]) !== band) continue;
            ctx.moveTo(px[i] + DOT, py[i]);
            ctx.arc(px[i], py[i], DOT, 0, Math.PI * 2);
          }
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        return;
      }
      // One batched path for all the text.
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        ctx.moveTo(px[i] + DOT, py[i]);
        ctx.arc(px[i], py[i], DOT, 0, Math.PI * 2);
      }
      ctx.fill();
    };

    const step = (now: number) => {
      // Clamped so a dropped frame can't kick the springs into orbit.
      const dt = Math.min((now - then) / 1000, 1 / 30);
      then = now;
      let moving = false;
      const p = pointer;
      for (let i = 0; i < count; i++) {
        const k = stiff[i];
        const c = 2 * DAMPING_RATIO * Math.sqrt(k);
        let ax = k * (homeX[i] - px[i]) - c * vx[i];
        let ay = k * (homeY[i] - py[i]) - c * vy[i];
        if (p) {
          const dx = px[i] - p.x;
          const dy = py[i] - p.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < FIELD * FIELD && d2 > 0.01) {
            const d = Math.sqrt(d2);
            // Squared falloff: a soft edge, a firm centre.
            const f = PUSH * (1 - d / FIELD) ** 2;
            ax += (dx / d) * f;
            ay += (dy / d) * f;
          }
        }
        vx[i] += ax * dt;
        vy[i] += ay * dt;
        px[i] += vx[i] * dt;
        py[i] += vy[i] * dt;
        // With a cursor resting inside, pushed particles settle into balance
        // away from home, so only speed counts; without one, they must be home.
        if (
          !moving &&
          (Math.abs(vx[i]) > REST ||
            Math.abs(vy[i]) > REST ||
            (!p && (Math.abs(homeX[i] - px[i]) > REST || Math.abs(homeY[i] - py[i]) > REST)))
        ) {
          moving = true;
        }
      }
      draw();
      // Sleeps once everything is still, and wakes on the next pointer event.
      frameId = moving && visible ? requestAnimationFrame(step) : 0;
    };

    const wake = () => {
      if (frameId || !visible || reduce || !alive || lentRef.current) return;
      then = performance.now();
      frameId = requestAnimationFrame(step);
    };

    // Reduced motion: nothing moves; particles near the pointer fade a little.
    const fade = () => {
      for (let i = 0; i < count; i++) {
        let a = 1;
        if (pointer) {
          const d = Math.hypot(px[i] - pointer.x, py[i] - pointer.y);
          a = d < FIELD ? DIM + (1 - DIM) * (d / FIELD) : 1;
        }
        alpha[i] = a;
      }
      draw();
    };
    const fadeSoon = () => {
      if (pending) return;
      // One draw per frame at most; pointermove can fire far faster.
      pending = requestAnimationFrame(() => {
        pending = 0;
        fade();
      });
    };
    const settle = () => {
      if (reduce) fadeSoon();
      else wake();
    };

    const release = () => {
      if (!pointer) return;
      pointer = null;
      settle();
    };

    // The canvas lets pointers through to the page, so the pointer is tracked
    // on the window and only counts while it is over the canvas.
    const onMove = (e: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      const x = e.clientX - box.left;
      const y = e.clientY - box.top;
      if (x < 0 || y < 0 || x > box.width || y > box.height) {
        release();
        return;
      }
      pointer = { x, y };
      settle();
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') release();
    };
    const onOut = (e: PointerEvent) => {
      if (!e.relatedTarget) release();
    };

    const burst = (e: MouseEvent) => {
      if (reduce) return;
      const box = canvas.getBoundingClientRect();
      const cx = e.clientX - box.left;
      const cy = e.clientY - box.top;
      for (let i = 0; i < count; i++) {
        const dx = px[i] - cx;
        const dy = py[i] - cy;
        const d = Math.hypot(dx, dy) || 1;
        // Added to the current velocity, so a second click mid-burst adds
        // energy instead of resetting it.
        const speed = BURST_MIN + Math.random() * (BURST_MAX - BURST_MIN);
        // A little sideways scatter keeps it from looking like a clean ring.
        const spread = (Math.random() - 0.5) * 0.6;
        vx[i] += ((dx / d) * Math.cos(spread) - (dy / d) * Math.sin(spread)) * speed;
        vy[i] += ((dx / d) * Math.sin(spread) + (dy / d) * Math.cos(spread)) * speed;
      }
      wake();
    };

    const lend = (): LentDots | null => {
      if (lentRef.current || !count) return null;
      const box = canvas.getBoundingClientRect();
      const shift = (values: Float32Array, by: number) => values.map((v) => v + by);
      lentRef.current = true;
      cancelAnimationFrame(frameId);
      frameId = 0;
      draw();
      return {
        x: shift(px, box.left),
        y: shift(py, box.top),
        homeX: shift(homeX, box.left),
        homeY: shift(homeY, box.top),
        color,
        dot: DOT,
      };
    };
    const restore = (x: Float32Array, y: Float32Array) => {
      if (!lentRef.current) return;
      const box = canvas.getBoundingClientRect();
      for (let i = 0; i < Math.min(count, x.length); i++) {
        px[i] = x[i] - box.left;
        py[i] = y[i] - box.top;
        vx[i] = 0;
        vy[i] = 0;
      }
      lentRef.current = false;
      wake();
      if (!frameId) draw();
    };
    controls.current = { lend, restore };
    const onClick = (e: MouseEvent) => (activate.current ? activate.current(e) : burst(e));

    const relayout = () => {
      layout();
      if (reduce) fade();
      else wake();
      if (!frameId) draw();
    };

    layout();
    draw();
    // The text is sampled from the page font; resample once it has loaded,
    // or the first paint would be the fallback face.
    document.fonts.ready.then(() => {
      if (alive) relayout();
    });

    const resize = new ResizeObserver(relayout);
    resize.observe(wrap);

    // Zooming changes the pixel ratio without resizing the box.
    let dprQuery: MediaQueryList | null = null;
    const onDpr = () => {
      layout();
      draw();
      watchDpr();
    };
    const watchDpr = () => {
      dprQuery?.removeEventListener('change', onDpr);
      dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      dprQuery.addEventListener('change', onDpr);
    };
    watchDpr();

    // Offscreen or in a hidden tab, the loop stops entirely.
    const sync = () => {
      const was = visible;
      visible = inView && !document.hidden;
      if (visible && !was) wake();
      else if (!visible && frameId) {
        cancelAnimationFrame(frameId);
        frameId = 0;
      }
    };
    const seen = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      sync();
    });
    seen.observe(wrap);
    document.addEventListener('visibilitychange', sync);

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', release);
    window.addEventListener('pointerout', onOut);
    wrap.addEventListener('click', onClick);

    return () => {
      alive = false;
      cancelAnimationFrame(frameId);
      cancelAnimationFrame(pending);
      resize.disconnect();
      seen.disconnect();
      dprQuery?.removeEventListener('change', onDpr);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('pointerout', onOut);
      wrap.removeEventListener('click', onClick);
      controls.current = null;
    };
  }, [reduce, text]);

  return (
    <div ref={wrapRef} className="particle-text">
      {lines.map((line, index) => (
        <p key={index} className={cn('particle-text__line', lineClassName)}>
          {line}
        </p>
      ))}
      <canvas ref={canvasRef} aria-hidden="true" className="particle-text__canvas" />
    </div>
  );
}

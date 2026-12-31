import type { MapOnScreen } from '../arrival';
import { createDust } from './dust';
import { createHolotable } from './holotable';
import { createHyperspace } from './hyperspace';
import type { Order, Report } from './messages';
import type { GL, Scene } from './program';

/** The part of a worker that this one needs. The page's own types do not know it. */
const page = self as unknown as {
  postMessage: (report: Report) => void;
  onmessage: (event: MessageEvent<Order>) => void;
};

/** The browser can refuse to draw for a moment while it is still starting. */
const TRIES = 10;
const AGAIN_MS = 50;
/** A frame that takes longer than this is slow. After a few of them the picture gets coarser. */
const SLOW_MS = 26;
const SLOW_FRAMES = 6;
const COARSER = 0.7;
const COARSEST = 0.45;

type Start = Extract<Order, { type: 'start' }>;
let start: Start;
let gl: GL | null = null;
let scene: Scene & { arrive?: (map: MapOnScreen) => void };
let arrived: { map: MapOnScreen | null } | undefined;

function fit() {
  const { canvas, width, height, ratio } = start;
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
}

function run() {
  let began = 0;
  let before = 0;
  let thereAt = 0;
  let leftAt = 0;
  let slow = 0;
  const frame = (now: number) => {
    if (!gl || gl.isContextLost()) return page.postMessage('failed');
    if (!began) began = now;
    else slow = now - before > SLOW_MS ? slow + 1 : Math.max(0, slow - 1);
    before = now;
    if (slow >= SLOW_FRAMES && start.ratio > COARSEST) {
      slow = 0;
      start.ratio = Math.max(COARSEST, start.ratio * COARSER);
      fit();
    }
    const time = (now - began) / 1000;
    if (arrived && !thereAt && time >= scene.least) thereAt = now;
    if (thereAt && !leftAt && now - thereAt >= scene.pause * 1000) {
      leftAt = now;
      page.postMessage('leaving');
    }
    const ending = leftAt ? Math.min(1, (now - leftAt) / 1000 / scene.ending) : 0;
    const { width, height } = start.canvas;
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    scene.draw({
      time,
      ending,
      arrived: thereAt ? (now - thereAt) / 1000 : -1,
      size: [width, height],
      ratio: start.ratio,
    });
    if (time === 0) page.postMessage('drawn');
    if (ending === 1) return page.postMessage('done');
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function begin(tries = 0) {
  // Without a graphics card this would take the time the map needs, so then it is left alone.
  gl = start.canvas.getContext('webgl2', {
    antialias: false,
    failIfMajorPerformanceCaveat: true,
  }) as GL | null;
  if (!gl) {
    if (tries < TRIES) setTimeout(begin, AGAIN_MS, tries + 1);
    else page.postMessage('failed');
    return;
  }
  if (start.scene === 'hyperspace') scene = createHyperspace(gl);
  else if (start.scene === 'holotable') scene = createHolotable(gl);
  else scene = createDust(gl, start.heading ?? [1, 0, 0]);
  if (arrived?.map) scene.arrive?.(arrived.map);
  run();
}

page.onmessage = ({ data }) => {
  if (data.type === 'start') {
    start = data;
    fit();
    begin();
  } else if (data.type === 'resize') {
    Object.assign(start, { width: data.width, height: data.height });
    fit();
  } else {
    arrived = { map: data.map };
    if (gl && data.map) scene.arrive?.(data.map);
  }
};

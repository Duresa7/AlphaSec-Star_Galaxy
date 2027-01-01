import { describe, expect, it } from 'vitest';
import { labelCollisions, type Box } from '../src/components/map/scene/labelCollisions';
import type { ScreenSpot } from '../src/components/map/scene/markers';

const spot = (x: number, y: number, r: number): ScreenSpot => ({ x, y, r, reach: 13 });

/** The same answers from going through everything, as the map did at first. */
function fullScan(markers: Map<string, ScreenSpot>, taken: Box[]) {
  return {
    clashes(x: number, y: number, w: number, h: number, keeping: boolean) {
      const pad = keeping ? -2 : 3;
      return taken.some(
        ([tx, ty, tw, th]) =>
          x < tx + tw + pad && x + w + pad > tx && y < ty + th + pad && y + h + pad > ty,
      );
    },
    hiddenRadius(id: string, x: number, y: number, w: number, h: number, keeping: boolean) {
      const slack = keeping ? 5 : 0;
      let hides = 0;
      for (const [other, o] of markers) {
        const covered =
          other !== id &&
          o.x + o.r - slack > x &&
          o.x - o.r + slack < x + w &&
          o.y + o.r - slack > y &&
          o.y - o.r + slack < y + h;
        if (covered) hides += o.r;
      }
      return hides;
    },
  };
}

function seeded(seed: number) {
  let state = seed;
  const next = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  return {
    between: (from: number, to: number) => from + next() * (to - from),
    pick: <T>(from: T[]) => from[Math.floor(next() * from.length)],
  };
}

describe('label collisions', () => {
  it('counts each marker once and in map order, even where cells meet', () => {
    const markers = new Map([
      ['a', spot(160, 52, 0.1)],
      ['b', spot(160, 44, 0.2)],
      ['c', spot(160, 48, 0.3)],
      ['self', spot(160, 48, 30)],
    ]);
    const sum = labelCollisions(markers, 1440, 900).hiddenRadius('self', 155, 40, 10, 16, false);
    expect(sum).toBe(0.1 + 0.2 + 0.3);
    expect(sum).not.toBe(0.3 + 0.2 + 0.1);
  });

  it('keeps strict edges and the extra room for a returning label', () => {
    const collisions = labelCollisions(new Map([['other', spot(160, 51, 6)]]), 1440, 900);
    collisions.take([150, 48, 20, 12]);
    for (const keeping of [false, true]) {
      const edge = keeping ? 50 : 45;
      expect(collisions.clashes(155, edge - 10, 10, 10, keeping)).toBe(false);
      expect(collisions.clashes(155, edge - 9.999, 10, 10, keeping)).toBe(true);
      expect(collisions.hiddenRadius('a', 155, edge - 10, 10, 10, keeping)).toBe(0);
      expect(collisions.hiddenRadius('a', 155, edge - 9.999, 10, 10, keeping)).toBe(6);
    }
  });

  it('keeps names apart across the border between two cells', () => {
    const collisions = labelCollisions(new Map(), 1440, 900);
    collisions.take([100, 30, 58, 16]);
    expect(collisions.clashes(100, 48.5, 58, 16, false)).toBe(true);
    expect(collisions.clashes(160.5, 30, 58, 16, false)).toBe(true);
    expect(collisions.clashes(100, 49, 58, 16, false)).toBe(false);
    expect(collisions.clashes(161, 30, 58, 16, false)).toBe(false);
  });

  it.each([
    ['a desktop screen', 1440, 900],
    ['a screen smaller than a cell', 100, 40],
    ['a screen without a size', 0, 0],
    ['a screen of unknown size', NaN, NaN],
    ['a screen of unknown height', 1440, NaN],
  ])('answers like a full scan on %s', (_, width, height) => {
    const [across, down] = [width || 1440, height || 900];
    // Cell borders and whole pixels, where being off by one would show.
    const edges = [-48, 0, 48, 96, 160, 163, 320, across, down, across + 80, down + 40];
    const odd = [NaN, Infinity, -Infinity, 1e7, -1e7];
    let [clashing, hiding] = [0, 0];
    for (let round = 0; round < 40; round++) {
      const { between, pick } = seeded(round + 1);
      const place = (size: number) =>
        pick([
          () => between(-120, size + 120),
          () => pick(edges),
          () => Math.round(between(0, size)),
        ])();
      const markers = new Map<string, ScreenSpot>();
      for (let i = 0; i < 80; i++) {
        const r = pick([0, between(0.1, 9), between(0.1, 9), 48, between(50, 700)]);
        markers.set(`m${i}`, spot(place(across), place(down), r));
      }
      for (const [i, value] of odd.entries()) {
        markers.set(`x${i}`, spot(value, place(down), 5));
        markers.set(`y${i}`, spot(place(across), value, 5));
        markers.set(`r${i}`, spot(place(across), place(down), Math.abs(value)));
      }
      const taken: Box[] = [];
      const collisions = labelCollisions(markers, width, height);
      const expected = fullScan(markers, taken);
      for (const id of markers.keys()) {
        const box: Box = [
          pick([place(across), place(across), place(across), pick(odd)]),
          pick([place(down), place(down), place(down), pick(odd)]),
          pick([0, 48, between(20, 150), between(20, 150), 160, 320, between(300, 1600)]),
          pick([0, 17, 17, 34, 48, 96, between(90, 1000)]),
        ];
        for (const keeping of [false, true]) {
          const [clash, hides] = [
            expected.clashes(...box, keeping),
            expected.hiddenRadius(id, ...box, keeping),
          ];
          if (collisions.clashes(...box, keeping) !== clash)
            throw new Error(`clash, round ${round}: ${box}`);
          if (!Object.is(collisions.hiddenRadius(id, ...box, keeping), hides))
            throw new Error(`hidden, round ${round}: ${box}`);
          clashing += Number(clash);
          hiding += Number(hides > 0);
        }
        // Few enough that there is still room for some.
        if (taken.length < 25) {
          collisions.take(box);
          taken.push(box);
        }
      }
    }
    expect(clashing).toBeGreaterThan(500);
    expect(hiding).toBeGreaterThan(500);
  });
});

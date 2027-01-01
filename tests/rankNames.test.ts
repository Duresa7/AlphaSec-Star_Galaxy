import { describe, expect, it } from 'vitest';
import type { Marker } from '../src/components/map/scene/markers';
import { rankNames } from '../src/components/map/scene/names';

const marker = (i: number, x: number, z: number, more: Partial<Marker> = {}) =>
  ({ id: String(i), kind: 'system', x, z, weight: 1, standing: 0, ...more }) as Marker;

// Independent reference using the original two full scans.
function exhaustive(markers: Marker[]) {
  function nearest(of: Marker, others: Marker[], count = others.length) {
    let least = Infinity;
    for (let i = 0; i < count; i++) {
      const other = others[i];
      if (other !== of) least = Math.min(least, Math.hypot(other.x - of.x, other.z - of.z));
    }
    return least;
  }
  const alone = new Map(markers.map((m) => [m.id, nearest(m, markers)]));
  const ordered = [...markers].sort(
    (a, b) =>
      b.standing - a.standing ||
      Number(b.kind === 'system') - Number(a.kind === 'system') ||
      b.weight - a.weight ||
      alone.get(b.id)! - alone.get(a.id)! ||
      a.id.localeCompare(b.id),
  );
  const room = new Map<string, number>();
  ordered.forEach((m, i) => {
    const own = m.kind === 'system' ? alone.get(m.id)! / 0.5 : 0;
    room.set(m.id, m.standing ? Infinity : Math.max(nearest(m, ordered, i), own));
  });
  return { ordered, room };
}

function check(markers: Marker[]) {
  const input = [...markers];
  const expected = exhaustive(markers);
  const actual = rankNames(markers);
  expect(markers.every((m, i) => m === input[i])).toBe(true);
  expect(actual.ordered).toHaveLength(input.length);
  expect(actual.ordered.every((m, i) => m === expected.ordered[i])).toBe(true);
  expect([...actual.room]).toEqual([...expected.room]);
}

function cloud(size: number, clustered = false) {
  let seed = 17;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  return Array.from({ length: size }, (_, i) => {
    const coordinate = () => (clustered ? (i % 4) * 100 + random() * 1e-9 : random() * 600 - 300);
    return marker(i, coordinate(), coordinate(), {
      kind: i % 5 === 4 ? 'fleet' : 'system',
      standing: i % 17 === 0 ? i % 3 : 0,
      weight: i % 7,
    });
  });
}

describe('rankNames against exhaustive distances', () => {
  it('handles empty, singleton and small maps across the leaf boundary', () => {
    for (let size = 0; size < 20; size++) check(cloud(size));
    check([marker(1, 0, 0, { kind: 'fleet' })]);
  });

  it('keeps tie breaks on a grid and a line, including equal positions and repeated references', () => {
    check(Array.from({ length: 121 }, (_, i) => marker(i, i % 11, Math.floor(i / 11))).reverse());
    const line = Array.from({ length: 101 }, (_, i) => marker(i, 0, i % 20));
    check([...line, line[0], line[0], marker(1, 0, -1)]);
    check(line.map((m) => ({ ...m, kind: 'fleet', z: 1 })));
  });

  it('finds earlier names across clusters even when closer markers rank later', () => {
    check(cloud(513, true));
    check(Array.from({ length: 150 }, (_, i) => marker(i, i * i, 0, { kind: 'fleet', weight: i })));
  });

  it('preserves Math.hypot rounding, subnormals, overflow and non-finite inputs', () => {
    const scales = [0, Number.MIN_VALUE, 1e-200, 1, 1 + Number.EPSILON, 1e200, Number.MAX_VALUE];
    const points = scales.flatMap((x, i) => [marker(i, x, -x), marker(i + 10, -x, x)]);
    check(points);
    check([...points, marker(20, Infinity, 0), marker(21, NaN, 0)]);
  });

  it('matches every rank and room value in a large mixed map', () => {
    check(cloud(5000));
  });

  it('handles a huge stack of markers with the same position', () => {
    const stack = Array.from({ length: 50000 }, (_, i) => marker(100000 + i, 1, 1));
    const { ordered, room } = rankNames([...stack].reverse());
    expect(ordered.every((m, i) => m === stack[i])).toBe(true);
    expect(stack.every((m, i) => room.get(m.id) === (i === 0 ? Infinity : 0))).toBe(true);
  });
});

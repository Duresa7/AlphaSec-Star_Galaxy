import * as THREE from 'three';

/** How the rings lie around a planet. The same as on one without relief. */
export const RING_TILT = new THREE.Euler(-Math.PI / 2 + 0.18, 0, 0.12);

const made = new Map<number, THREE.BufferGeometry>();

/** A ball of six even grids, a unit wide, which any height can be laid over without a seam. */
export function evenBall(across: number) {
  const known = made.get(across);
  if (known) return known;
  const side = across + 1;
  const position = new Float32Array(6 * side * side * 3);
  const index = new Uint32Array(6 * across * across * 6);
  const point = new THREE.Vector3();
  let p = 0;
  let q = 0;
  for (let face = 0; face < 6; face++) {
    const first = p / 3;
    for (let j = 0; j < side; j++) {
      for (let i = 0; i < side; i++) {
        // Spread by angle, so that squares in the middle of a face are no larger than at its edge.
        const s = Math.tan(((i / across) * 2 - 1) * (Math.PI / 4));
        const t = Math.tan(((j / across) * 2 - 1) * (Math.PI / 4));
        if (face === 0) point.set(1, -t, -s);
        else if (face === 1) point.set(-1, -t, s);
        else if (face === 2) point.set(s, 1, t);
        else if (face === 3) point.set(s, -1, -t);
        else if (face === 4) point.set(s, -t, 1);
        else point.set(-s, -t, -1);
        point.normalize().toArray(position, p);
        p += 3;
      }
    }
    for (let j = 0; j < across; j++) {
      for (let i = 0; i < across; i++) {
        const a = first + j * side + i;
        index.set([a, a + side, a + 1, a + 1, a + side, a + side + 1], q);
        q += 6;
      }
    }
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.BufferAttribute(position, 3));
  shape.setIndex(new THREE.BufferAttribute(index, 1));
  shape.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.4);
  made.set(across, shape);
  return shape;
}

/** A colour and a light for every corner, which is all these shapes are painted with. */
function painted(shape: THREE.BufferGeometry, color: THREE.ColorRepresentation, lamp = 0) {
  const { count } = shape.getAttribute('position');
  const { r, g, b } = new THREE.Color(color);
  const paint = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) paint.set([r, g, b], i * 3);
  shape.setAttribute('paint', new THREE.BufferAttribute(paint, 3));
  shape.setAttribute('lamp', new THREE.BufferAttribute(new Float32Array(count).fill(lamp), 1));
  shape.deleteAttribute('uv');
  return shape;
}

function repeatable(seed: number) {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

let rock: THREE.BufferGeometry | undefined;
/** A boulder with flat sides. */
export function rockShape() {
  if (rock) return rock;
  const shape = new THREE.IcosahedronGeometry(1, 1);
  const position = shape.getAttribute('position');
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    // By place, not by number, so that corners at the same spot stay together.
    const wave =
      Math.sin(point.x * 5.1 + 1) * Math.sin(point.y * 4.3 + 2) * Math.sin(point.z * 6.7);
    point.multiplyScalar(0.8 + 0.45 * wave);
    position.setXYZ(i, point.x, point.y, point.z);
  }
  shape.computeVertexNormals();
  rock = painted(shape, '#6d6468');
  return rock;
}

const MOONS = ['#a59c93', '#8f8a94', '#a88f74'];
const moons: THREE.BufferGeometry[] = [];
/** A small world of its own, pitted with craters. */
export function moonShape(which: number) {
  if (moons[which]) return moons[which];
  const next = repeatable(911 + which * 77);
  const pits = Array.from({ length: 46 }, () => ({
    at: new THREE.Vector3(next() - 0.5, next() - 0.5, next() - 0.5).normalize(),
    size: 0.08 + 0.34 * next() ** 3,
  }));
  const shape = evenBall(36).clone();
  const position = shape.getAttribute('position');
  const paint = new Float32Array(position.count * 3);
  const base = new THREE.Color(MOONS[which % MOONS.length]);
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    let high = 0;
    for (const { at, size } of pits) {
      const x = point.distanceTo(at) / size;
      if (x < 1) high += (x * x - 1) * size * 0.3 + 0.05 * size;
      else if (x < 1.7) high += 0.05 * size * (1.7 - x) * 1.4;
    }
    const sea =
      Math.sin(point.x * 3 + which) * Math.sin(point.y * 2.6 + 1) * Math.sin(point.z * 3.4 + 2);
    const shade = 0.75 + high * 2.4 + sea * 0.35;
    paint.set([base.r * shade, base.g * shade, base.b * shade], i * 3);
    point.multiplyScalar(1 + high);
    position.setXYZ(i, point.x, point.y, point.z);
  }
  shape.computeVertexNormals();
  shape.setAttribute('paint', new THREE.BufferAttribute(paint, 3));
  shape.setAttribute('lamp', new THREE.BufferAttribute(new Float32Array(position.count), 1));
  moons[which] = shape;
  return shape;
}

let station: THREE.BufferGeometry | undefined;
/** A wheel on a long spindle, with its windows lit. A unit across, more or less. */
export function stationShape() {
  if (station) return station;
  const parts: THREE.BufferGeometry[] = [];
  const add = (shape: THREE.BufferGeometry, color: string, lamp = 0) =>
    parts.push(painted(shape.index ? shape.toNonIndexed() : shape, color, lamp));
  const hull = '#9aa0a8';
  const dark = '#4c5058';
  add(new THREE.CylinderGeometry(0.16, 0.2, 0.5, 12), hull);
  add(new THREE.CylinderGeometry(0.07, 0.1, 1.1, 8).translate(0, 0.6, 0), dark);
  add(new THREE.CylinderGeometry(0.1, 0.015, 1.0, 8).translate(0, -0.7, 0), dark);
  add(new THREE.CylinderGeometry(0.3, 0.3, 0.09, 16).translate(0, 0.32, 0), hull);
  add(new THREE.TorusGeometry(0.86, 0.085, 6, 40).rotateX(Math.PI / 2), hull);
  add(new THREE.TorusGeometry(0.86, 0.03, 4, 40).rotateX(Math.PI / 2).translate(0, 0.085, 0), dark);
  for (let i = 0; i < 6; i++) {
    add(
      new THREE.BoxGeometry(0.72, 0.055, 0.075).translate(0.5, 0, 0).rotateY((i / 6) * Math.PI * 2),
      dark,
    );
    add(
      new THREE.BoxGeometry(0.2, 0.16, 0.26)
        .translate(0.88, 0, 0)
        .rotateY(((i + 0.5) / 6) * Math.PI * 2),
      hull,
    );
  }
  for (let i = 0; i < 44; i++) {
    const turn = (i / 44) * Math.PI * 2;
    if (i % 4 === 3) continue;
    add(
      new THREE.BoxGeometry(0.02, 0.028, 0.055).translate(0.948, 0, 0).rotateY(turn),
      '#000',
      1.5,
    );
  }
  for (const y of [0.18, 0, -0.16]) {
    for (let i = 0; i < 9; i++) {
      add(
        new THREE.BoxGeometry(0.02, 0.03, 0.05)
          .translate(0.188, y, 0)
          .rotateY((i / 9) * Math.PI * 2),
        '#000',
        1.5,
      );
    }
  }
  station = joined(parts);
  parts.forEach((part) => part.dispose());
  return station;
}

function joined(parts: THREE.BufferGeometry[]) {
  const shape = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'paint', 'lamp']) {
    const lists = parts.map((part) => part.getAttribute(name));
    const width = lists[0].itemSize;
    const all = new Float32Array(lists.reduce((sum, list) => sum + list.count * width, 0));
    let at = 0;
    for (const list of lists) {
      all.set(list.array, at);
      at += list.count * width;
    }
    shape.setAttribute(name, new THREE.BufferAttribute(all, width));
  }
  return shape;
}

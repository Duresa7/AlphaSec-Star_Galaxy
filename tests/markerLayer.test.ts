import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: null, supabaseConfigured: false }));

import { stepAsides, forgetAsides } from '../src/components/map/scene/berths';
import { markerBefore, noteCloseUp } from '../src/components/map/scene/continuity';
import { createMarkerLayer, type Scene } from '../src/components/map/scene/markerLayer';
import { base, chevron, disc, ring, sheet } from '../src/components/map/scene/markerShapes';
import {
  createDrawing,
  markerMaterial,
  PART,
  PICTURES,
  shapesFor,
  type Drawn,
} from '../src/components/map/scene/markerDrawing';
import { screenSpots, type Marker } from '../src/components/map/scene/markers';
import { MAP_FOV, mapView, wholeGalaxy } from '../src/components/map/scene/mapView';
import { hangPicture, nextSitting } from '../src/components/map/scene/pictureStore';
import { strongOf } from '../src/components/map/upclose/light';
import { createRest, isResized, watchView } from '../src/components/map/scene/stillness';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';
import type { StarSystem } from '../src/types';

const FRAME = 1 / 60;
const FAR = 220;
const NEAR = 40;

/** Pictures are kept for a while, so each test has its own. */
let roll = 0;
const keyOf = (id: string) => `${id} of ${roll}`;
/** Hands in the picture of a marker, in the size that markers have at this height. */
const develop = (id: string) =>
  hangPicture(`${keyOf(id)} small`, new THREE.Texture(), () => undefined);
/** Who of this test waits for a picture. */
const sitting = () => nextSitting(({ key }) => key.includes(` of ${roll}`));

const marker = (id: string, more: Partial<Marker> = {}): Marker => ({
  id,
  kind: 'system',
  name: id,
  detail: '',
  color: '#ff8800',
  size: 1.2,
  x: 0,
  z: 0,
  custom: false,
  weight: 1,
  standing: 0,
  contested: false,
  designed: false,
  picture: { from: 'design', key: keyOf(id), appearance: {} as never, reach: 1.2 },
  ...more,
});

function cameraAt(height: number, x = 0, z = 0) {
  const camera = new THREE.PerspectiveCamera(MAP_FOV, mapView.width / mapView.height, 0.1, 3200);
  // As OrbitControls leaves it: not quite straight above.
  camera.position.set(x, height, z + height * 0.001);
  camera.lookAt(x, 0, z);
  camera.updateMatrixWorld();
  return camera;
}

let root: THREE.Group;
let layer: ReturnType<typeof createMarkerLayer>;
let scene: Scene;
const frame = (camera: THREE.Camera, more: Partial<Scene> = {}, times = 1) => {
  scene = { ...scene, ...more };
  for (let i = 0; i < times; i++) layer.step(camera, FRAME, scene);
};

type Sheet = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
/** Each draw with its corners and pictures, in the order three makes them. */
const drawsOf = (from: THREE.Object3D) =>
  (from.children[0].children as Sheet[])
    .slice()
    .sort((a, b) => a.renderOrder - b.renderOrder)
    .map((mesh) => {
      mesh.onBeforeRender(...([] as unknown as Parameters<THREE.Mesh['onBeforeRender']>));
      const { drawRange, index, attributes } = mesh.geometry;
      const corners = Array.from({ length: drawRange.count }, (_, i) =>
        index!.getX(drawRange.start + i),
      ).map((corner) => new THREE.Vector3().fromBufferAttribute(attributes.position, corner));
      const pictures = mesh.material.uniforms.uPictures.value as Array<THREE.Texture | null>;
      return { corners, pictures };
    });
const draws = () => drawsOf(root);
/** The marker in a slot: first all planets, and after some room all fleets. */
const nameIn = (slot: number) => {
  const of = (kind: string) => scene.markers.filter((m) => m.kind === kind);
  return (of('system')[slot] ?? of('fleet')[slot - 64]).id;
};
/** Everything that is drawn from the bottom to the top: whose it is, and which parts. */
const stack = () => {
  const list: Array<[string, number]> = [];
  let last = -1;
  for (const { corners } of draws()) {
    for (const { z: piece } of corners) {
      if (piece === last) continue;
      const [id, bit] = [nameIn(Math.floor(piece / 8)), 1 << (piece % 8)];
      const top = list[list.length - 1];
      if (last >= 0 && top[0] === id) top[1] |= bit;
      else list.push([id, bit]);
      last = piece;
    }
  }
  return list;
};
const SIGN = PART.back | PART.face;
const REAL = PART.backing | PART.band | PART.face | PART.well | PART.real;
const signs = (...ids: string[]) => ids.map((id) => [id, SIGN]);
const table = () => {
  const { value } = markerMaterial().uniforms.uTable;
  return value as THREE.DataTexture;
};
/** The numbers of one marker, as the chip reads them. */
const row = (slot: number) => {
  draws();
  const data = table().image.data as unknown as Float32Array;
  const n = [...data.slice(slot * 20, slot * 20 + 20)];
  return {
    at: n.slice(0, 3),
    size: n[3],
    color: n.slice(4, 7),
    alpha: n[7],
    strong: n.slice(8, 11),
    share: n[11],
    edge: n[12],
    edgeAlpha: n[16],
    backing: n[17],
    well: n[18],
    haloAlpha: n[19],
  };
};
/** The picture that each marker shows, as the chip looks it up. */
const shownBy = () => {
  const found = new Map<string, THREE.Texture | null>();
  const all = draws();
  const data = table().image.data as unknown as Float32Array;
  for (const { corners, pictures } of all) {
    for (const { z: piece } of corners) {
      const slot = Math.floor(piece / 8);
      if (1 << (piece % 8) === PART.real) found.set(nameIn(slot), pictures[data[slot * 20 + 15]]);
    }
  }
  return found;
};
const version = () => {
  draws();
  return table().version;
};
const onScreen = (...markers: Marker[]) => {
  for (const { id } of markers) screenSpots.set(id, { x: 700, y: 450, r: 10, reach: 15 });
};

beforeEach(() => {
  roll += 1;
  Object.assign(mapView, { width: 1440, height: 900 });
  root = new THREE.Group();
  layer = createMarkerLayer(root);
  scene = { markers: [], plain: false, searchQuery: '', hoveredId: null, ratio: 1 };
});
afterEach(() => {
  layer.dispose();
  screenSpots.clear();
  forgetAsides();
});

describe('signs drawn together', () => {
  const ALL = 255;
  const SHAPES = {
    system: [
      disc,
      base.planet.backing,
      base.planet.band,
      disc,
      base.planet.gaps,
      disc,
      sheet,
      ring,
    ],
    fleet: [chevron, base.fleet.backing, base.fleet.band, chevron, null, chevron, sheet, null],
  };

  it('have every corner of all their shapes, one marker after the other', () => {
    const drawing = createDrawing(root);
    const own = root.children[root.children.length - 1];
    const kinds = ['system', 'fleet', 'system'] as const;
    const slots = drawing.slotsFor([...kinds]);
    const picture = new THREE.Texture();
    drawing.show(slots.map((slot) => ({ slot, parts: ALL, picture })));
    const [{ corners }, ...more] = drawsOf({ children: [own] } as unknown as THREE.Object3D);
    expect(more).toEqual([]);
    const expected = kinds.flatMap((kind, i) =>
      SHAPES[kind].flatMap((shape, part) =>
        Array.from(shape?.index!.array ?? [], (corner) =>
          new THREE.Vector3()
            .fromBufferAttribute(shape!.attributes.position, corner)
            .setZ(slots[i] * 8 + part),
        ),
      ),
    );
    expect(corners.length).toBe(expected.length);
    expect(corners.every((corner, i) => corner.equals(expected[i]))).toBe(true);
    drawing.dispose();
  });

  it('are told apart exactly, also when there are thousands', () => {
    const corners = shapesFor(3000, 1000);
    expect(corners[corners.length - 1]).toBe(3999 * 8 + 6);
    expect(Math.fround(3999 * 8 + 6)).toBe(3999 * 8 + 6);
  });

  it('hand over their pictures a few at a time, and each picture once', () => {
    const own = new THREE.Group();
    const drawing = createDrawing(own);
    const pictures = Array.from({ length: PICTURES + 2 }, () => new THREE.Texture());
    const all = [...pictures, pictures[PICTURES + 1], pictures[PICTURES]];
    const slots = drawing.slotsFor(all.map(() => 'system'));
    const drawn: Drawn[] = all.map((picture, i) => ({ slot: slots[i], parts: REAL, picture }));
    // One that is only a sign needs none.
    drawn[1].parts = SIGN;
    drawing.show(drawn);
    const made = drawsOf(own);
    expect(made.map((draw) => draw.pictures.filter(Boolean))).toEqual([
      [pictures[0], ...pictures.slice(2, PICTURES + 1)],
      [pictures[PICTURES + 1], pictures[PICTURES]],
    ]);
    const data = table().image.data as unknown as Float32Array;
    expect(slots.slice(-3).map((slot) => data[slot * 20 + 15])).toEqual([0, 0, 1]);
    const order = made.flatMap((draw) => draw.corners.map(({ z }) => Math.floor(z / 8)));
    expect([...new Set(order)]).toEqual(slots);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    drawing.show([drawn[1]]);
    expect(drawsOf(own)).toHaveLength(1);
    drawing.show([]);
    expect(own.children[0].children).toHaveLength(0);
    drawing.dispose();
  });

  it('are where a shape that faces the camera would be', () => {
    const markers = [
      marker('a', { x: -131.7, z: 88.2, size: 3.5 }),
      marker('f', { kind: 'fleet', x: 12.25, z: -40.5, size: 0.9 }),
    ];
    const camera = cameraAt(FAR, 17.3, -9.1);
    frame(camera, { markers });
    markers.forEach(({ x, z, size }, slot) => {
      const mesh = new THREE.Mesh();
      mesh.position.set(x, 0, z);
      mesh.quaternion.copy(camera.quaternion);
      mesh.scale.setScalar(size);
      mesh.updateMatrixWorld();
      const seen = new THREE.Matrix4().multiplyMatrices(
        camera.matrixWorldInverse,
        mesh.matrixWorld,
      ).elements;
      const sign = row(slot ? 64 : 0);
      expect(sign.at).toEqual([seen[12], seen[13], seen[14]].map(Math.fround));
      expect(sign.size).toBe(Math.fround(seen[0]));
      expect(sign.edge).toBe(Math.fround(size * 1.22));
      for (const i of [1, 2, 4, 6, 8, 9]) expect(Math.abs(seen[i])).toBeLessThan(1e-12);
    });
  });

  it('have the colours and the shine they always had', () => {
    frame(cameraAt(FAR), { markers: [marker('a', { custom: true })] });
    const sign = row(0);
    expect(sign.color).toEqual(new THREE.Color('#ff8800').toArray().map(Math.fround));
    expect(sign).toMatchObject({
      alpha: 1,
      edgeAlpha: Math.fround(0.7),
      haloAlpha: Math.fround(0.55),
    });
    expect(markerMaterial().toneMapped).toBe(true);
    expect(markerMaterial()).toMatchObject({ transparent: true, depthWrite: false });
  });

  // No chip here to ask, so this holds on to the lines that say so.
  it('hand over each colour as strong as it is to be seen, which is how it is laid on', () => {
    const { vertexShader, fragmentShader, ...material } = markerMaterial();
    expect(material.blending).toBe(THREE.CustomBlending);
    expect(material.blendSrc).toBe(THREE.OneFactor);
    expect(material.blendDst).toBe(THREE.OneMinusSrcAlphaFactor);
    expect(fragmentShader).toMatch(
      /#include <colorspace_fragment>\s+gl_FragColor\.rgb \*= gl_FragColor\.a;/,
    );
    const branch = (part: number) =>
      new RegExp(`part == ${part}\\) \\{([^}]*)\\}`).exec(vertexShader)![1];
    expect(branch(PART.back)).toContain('vPaint.a = shares.x;');
    expect(branch(PART.backing)).toContain('vPaint.a = shares.y;');
    expect(branch(PART.well)).toContain('vPaint.a = shares.z;');
    expect(branch(PART.halo)).toContain('vPaint = vec4(color.rgb, shares.w);');
    expect(branch(PART.face)).toContain('vPaint = color;');
    expect(branch(PART.band)).toContain('vPaint = strong;');
  });

  it('leave out only what is off the screen', () => {
    const markers = [-400, -20, 0, 20, 400].map((x, i) => marker(`m${i}`, { x }));
    frame(cameraAt(60), { markers });
    expect(stack()).toEqual(signs('m1', 'm2', 'm3'));
    frame(cameraAt(60, 400), {});
    expect(stack()).toEqual(signs('m4'));
  });
});

describe('a map that nobody touches', () => {
  const markers = Array.from({ length: 30 }, (_, i) => marker(`m${i}`, { x: i * 4 - 60 }));
  const quiet = (camera: THREE.Camera) => {
    frame(camera, {}, 2);
    const before = version();
    frame(camera, {}, 10);
    return version() === before;
  };

  it('is left as it is, however much the camera trembles', () => {
    const camera = cameraAt(FAR);
    frame(camera, { markers });
    expect(quiet(camera)).toBe(true);
    const before = version();
    for (let i = 0; i < 10; i++) {
      camera.position.x += i % 2 ? 1e-13 : -1e-13;
      camera.updateMatrixWorld();
      frame(camera);
    }
    expect(version()).toBe(before);
  });

  it('is looked at again every second all the same', () => {
    const camera = cameraAt(FAR);
    frame(camera, { markers });
    const before = version();
    frame(camera, {}, 70);
    expect(version()).toBeGreaterThan(before);
  });

  it('follows at once whatever changes', () => {
    const camera = cameraAt(FAR);
    frame(camera, { markers });
    const changes: Array<() => void> = [
      () => frame(cameraAt(FAR, 1)),
      () => frame(camera, { markers: markers.map((m) => ({ ...m, x: m.x + 1 })) }),
      () => frame(camera, { markers: markers.slice(1) }),
      () => frame(camera, { searchQuery: 'm12' }),
      () => frame(camera, { hoveredId: 'm3' }),
      () => frame(camera, { plain: true }),
      () => frame(camera, { ratio: 2 }),
    ];
    for (const change of changes) {
      frame(camera, {}, 200);
      const before = version();
      change();
      expect(version()).not.toBe(before);
    }
  });

  it('grows what is pointed at, and ends at exactly that size', () => {
    const camera = cameraAt(FAR);
    frame(camera, { markers });
    const { size } = row(3);
    frame(camera, { hoveredId: 'm3' });
    expect(row(3).size).toBeGreaterThan(size);
    expect(row(3).size).toBeLessThan(size * 1.18);
    expect(row(4).size).toBe(size);
    frame(camera, {}, 90);
    expect(row(3).size).toBeCloseTo(size * 1.18, 6);
    frame(camera, { hoveredId: null }, 90);
    expect(row(3).size).toBe(size);
  });

  it('dims what is not searched for, and only that', () => {
    frame(cameraAt(FAR), { markers, searchQuery: 'm12' });
    expect(row(12).alpha).toBe(1);
    expect(row(13)).toMatchObject({
      alpha: Math.fround(0.14),
      edgeAlpha: Math.fround(0.14 * 0.7),
      haloAlpha: Math.fround(0.14 * 0.55),
    });
    frame(cameraAt(FAR), { searchQuery: '' });
    expect(row(13).alpha).toBe(1);
  });

  it('follows a fleet that steps aside', () => {
    const fleet = marker('f', { kind: 'fleet' });
    const camera = cameraAt(FAR);
    frame(camera, { markers: [fleet] });
    expect(quiet(camera)).toBe(true);
    const before = row(64).at;
    const berth = { fleet, around: [marker('p')] };
    stepAsides([berth], NEAR, () => 1, { dt: FRAME, carried: null, still: true });
    frame(camera);
    expect(row(64).at).not.toEqual(before);
  });

  it('takes on new colours, places and neighbours', () => {
    const camera = cameraAt(FAR);
    frame(camera, { markers });
    const blue = { ...markers[5], color: '#0000ff' };
    frame(camera, { markers: [marker('new', { custom: true }), blue, markers[2]] });
    expect(stack()).toEqual([['new', SIGN | PART.halo], ...signs('m5', 'm2')]);
    expect(row(1).color).toEqual([0, 0, 1]);
    expect(row(2).color).toEqual(new THREE.Color('#ff8800').toArray().map(Math.fround));
    frame(camera, { markers: [] });
    expect(stack()).toEqual([]);
  });

  it('draws two that share an ID by mistake, and lets go of both', () => {
    const camera = cameraAt(FAR);
    const twins = () => [marker('a'), marker('a', { x: 9 })];
    frame(camera, { markers: twins(), hoveredId: 'a' }, 90);
    const grown = row(0).size;
    frame(camera, { markers: twins() });
    expect([row(0).size, row(1).size]).toEqual([grown, grown]);
    frame(camera, { markers: twins(), hoveredId: null }, 90);
    expect(stack()).toEqual([['a', SIGN]]);
    expect(row(1).at[0]).toBeCloseTo(9);
    frame(camera, { markers: [marker('a')] });
    expect(stack()).toEqual(signs('a'));
  });
});

describe('markers close by', () => {
  let markers: Marker[];
  beforeEach(() => {
    markers = ['a', 'b', 'c', 'd'].map((id, i) => marker(id, { x: i * 3 - 4 }));
  });
  /** Brings them close, with a picture for some of them. */
  const closeBy = (pictured: string[], more: Partial<Scene> = {}) => {
    onScreen(...markers);
    const camera = cameraAt(NEAR);
    frame(camera, { markers, ...more });
    for (const id of pictured) develop(id);
    return camera;
  };

  it('lie between the ones below and above them, and no frame is without them', () => {
    const camera = closeBy(['b']);
    expect(stack()).toEqual(signs('a', 'b', 'c', 'd'));
    frame(camera);
    const [a, c, d] = signs('a', 'c', 'd');
    expect(stack()).toEqual([a, ['b', REAL | PART.back], c, d]);
    frame(camera, {}, 120);
    expect(stack()).toEqual([a, ['b', REAL], c, d]);
    frame(camera, { searchQuery: 'nothing' }, 120);
    expect(stack()).toEqual(signs('a', 'b', 'c', 'd'));
  });

  it('fade from the sign into the thing itself', () => {
    const camera = closeBy(['b']);
    frame(camera);
    const share = 1 - Math.exp(-FRAME * 11);
    const fading = row(1);
    expect(fading.alpha).toBe(1);
    expect(fading.share).toBeCloseTo(share);
    expect(fading.edgeAlpha).toBeCloseTo(0.7 * (1 - share));
    expect(fading.haloAlpha).toBeCloseTo(0.55 * (1 - share));
    expect(fading.backing).toBeCloseTo(0.7 * share);
    expect(fading.well).toBeCloseTo(share);
    frame(camera, {}, 120);
    expect(row(1)).toMatchObject({ share: 1, edgeAlpha: 0, haloAlpha: 0, well: 1 });
  });

  it('trade their picture for a sharper one once it is there, and let go of the small one', () => {
    vi.useFakeTimers();
    const big = marker('big', { size: 4 });
    onScreen(big);
    const pictures = { small: new THREE.Texture(), large: new THREE.Texture() };
    const freed: string[] = [];
    const sit = () => {
      const { key, size } = sitting()!;
      hangPicture(key, pictures[size], () => void freed.push(size));
      return size;
    };
    frame(cameraAt(110), { markers: [big] });
    expect(sit()).toBe('small');
    frame(cameraAt(20), { ratio: 2 }, 60);
    expect(shownBy().get('big')).toBe(pictures.small);
    expect(sit()).toBe('large');
    frame(cameraAt(20));
    expect(shownBy().get('big')).toBe(pictures.large);
    vi.advanceTimersByTime(11_000);
    expect(freed).toEqual(['small']);
    frame(cameraAt(20), { markers: [] });
    vi.advanceTimersByTime(11_000);
    expect(freed).toEqual(['small', 'large']);
  });

  it('keep their own picture, whoever comes and goes around them', () => {
    vi.useFakeTimers();
    const all = Array.from({ length: 90 }, (_, i) =>
      marker(`m${i}`, { x: (i % 15) - 7, z: Math.floor(i / 15) - 3 }),
    );
    onScreen(...all);
    const own = new Map(all.map(({ id }) => [id, new THREE.Texture()]));
    let freed = 0;
    for (let round = 0; round < 12; round++) {
      // Each round another few of them, in another order.
      const some = all.map((_, i) => all[(i * 37 + round * 11) % 90]).slice(0, 15 + round * 6);
      const now = some.map((m) => ({ ...m }));
      frame(cameraAt(NEAR), { markers: now });
      for (const { id } of now) {
        hangPicture(`${keyOf(id)} small`, own.get(id)!, () => void freed++);
      }
      frame(cameraAt(NEAR), {}, 2);
      expect(shownBy()).toEqual(new Map(now.map(({ id }) => [id, own.get(id)!])));
    }
    frame(cameraAt(NEAR), { markers: [] });
    vi.advanceTimersByTime(11_000);
    expect(freed).toBe(90);
    expect(sitting()).toBeNull();
  });

  it('have gaps where contested and a ring if added, and fleets have neither', () => {
    const special = [
      marker('p', { contested: true, custom: true }),
      marker('f', { kind: 'fleet', contested: true, custom: true }),
    ];
    onScreen(...special);
    const camera = cameraAt(NEAR);
    frame(camera, { markers: special });
    for (const { id } of special) develop(id);
    frame(camera);
    expect(stack()).toEqual([
      ['p', 255],
      ['f', REAL | PART.back],
    ]);
    frame(camera, {}, 120);
    expect(stack()).toEqual([
      ['p', REAL | PART.gaps],
      ['f', REAL],
    ]);
    expect(row(64).well).toBe(Math.fround(0.72));
  });

  it('wear the strong colour of a new side at once', () => {
    const camera = closeBy(['a']);
    frame(camera, {}, 60);
    expect(row(0).strong).toEqual(strongOf('#ff8800').toArray().map(Math.fround));
    frame(camera, { markers: markers.map((m) => ({ ...m, color: '#004400' })) });
    expect(row(0).strong).toEqual(strongOf('#004400').toArray().map(Math.fround));
    expect(row(0).color).toEqual(new THREE.Color('#004400').toArray().map(Math.fround));
  });

  it('stay signs on a phone, except for a planet that was designed', () => {
    const designed = markers.map((m) => ({ ...m, designed: m.id === 'c' }));
    onScreen(...designed);
    const camera = cameraAt(NEAR);
    frame(camera, { markers: designed, plain: true });
    for (const { id } of designed) develop(id);
    frame(camera, {}, 120);
    const [a, b, d] = signs('a', 'b', 'd');
    expect(stack()).toEqual([a, b, ['c', REAL], d]);
  });

  it('start at the size of the close-up someone comes back from, and settle', () => {
    closeBy(['b']);
    layer.dispose();
    layer = createMarkerLayer(root);
    const camera = cameraAt(NEAR);
    noteCloseUp('b', 20);
    frame(camera, { markers });
    const first = row(1).size;
    expect(stack()[1]).toEqual(['b', REAL]);
    frame(camera, {}, 300);
    expect(first).toBeGreaterThan(row(1).size * 2);
  });

  it('can be opened after the map has been still for long', () => {
    vi.useFakeTimers();
    const camera = cameraAt(FAR);
    frame(camera, { markers }, 3);
    vi.advanceTimersByTime(700);
    frame(camera);
    layer.dispose();
    expect(markerBefore('b')).toMatchObject({ id: 'b', size: 1.2 });
    vi.advanceTimersByTime(1000);
    expect(markerBefore('b')).toBeNull();
    layer = createMarkerLayer(root);
  });
});

describe('knowing that nothing moves', () => {
  it('takes two seconds of quiet, and ends with any change', () => {
    const rests = createRest();
    const camera = cameraAt(FAR);
    const run = (times: number, ...goesBy: unknown[]) =>
      Array.from({ length: times }, () => rests(camera, FRAME, goesBy)).filter(Boolean).length;
    expect(run(119, 'a')).toBe(0);
    expect(run(60, 'a')).toBeGreaterThan(50);
    expect(run(1, 'b')).toBe(0);
    expect(run(100, 'b')).toBe(0);
    run(60, 'b');
    camera.position.x += 0.01;
    camera.updateMatrixWorld();
    expect(run(100, 'b')).toBe(0);
  });

  it('still looks once a second', () => {
    const rests = createRest();
    const camera = cameraAt(FAR);
    const frames = Array.from({ length: 600 }, () => rests(camera, FRAME, []));
    const looked = frames.slice(200).filter((still) => !still).length;
    expect(looked).toBeGreaterThanOrEqual(6);
    expect(looked).toBeLessThanOrEqual(7);
  });

  it('does not take a pause for quiet', () => {
    const rests = createRest();
    const camera = cameraAt(FAR);
    rests(camera, FRAME, []);
    expect(rests(camera, 60, [])).toBe(false);
  });

  it('hears of every way the view can change', () => {
    const changed = watchView();
    const camera = cameraAt(FAR);
    expect(changed(camera)).toBe(true);
    expect(changed(camera)).toBe(false);
    camera.setViewOffset(1440, 900, 3, 0, 1440, 900);
    expect(changed(camera)).toBe(true);
    camera.rotateZ(1e-4);
    camera.updateMatrixWorld();
    expect(changed(camera)).toBe(true);
    mapView.height = 800;
    expect(changed(camera)).toBe(true);
    expect(changed(camera)).toBe(false);
  });
});

describe('a name that changes its size by itself', () => {
  const name = (width: number, height: number) => {
    const el = document.createElement('div');
    Object.defineProperties(el, {
      offsetWidth: { value: width, writable: true },
      offsetHeight: { value: height, writable: true },
    });
    return el;
  };

  it('is noticed, as when its font arrives or the page is translated', () => {
    const el = name(80, 20);
    const names = new Map([
      ['a', el],
      ['never shown', name(5, 5)],
    ]);
    const places = new Map([
      ['a', { w: 80, h: 20 }],
      ['removed', { w: 9, h: 9 }],
    ]);
    expect(isResized(places, names)).toBe(false);
    Object.assign(el, { offsetWidth: 91 });
    expect(isResized(places, names)).toBe(true);
    Object.assign(el, { offsetWidth: 80, offsetHeight: 34 });
    expect(isResized(places, names)).toBe(true);
  });
});

describe('the whole galaxy', () => {
  it('is measured again when something was moved, added or removed', () => {
    const before = useGalaxyDataStore.getState();
    const at = (id: string, x: number) =>
      ({ id, position: new THREE.Vector3(x, 0, 0), planets: [] }) as unknown as StarSystem;
    useGalaxyDataStore.setState({ systems: [at('a', -100), at('b', 100)], fleets: [] });
    expect(wholeGalaxy().target.x).toBe(0);
    useGalaxyDataStore.setState({ systems: [at('a', -100), at('b', 140)] });
    expect(wholeGalaxy().target.x).toBe(20);
    mapView.width = 700;
    const narrow = wholeGalaxy().distance;
    mapView.width = 1440;
    expect(wholeGalaxy().distance).toBeLessThan(narrow);
    useGalaxyDataStore.setState({ systems: before.systems, fleets: before.fleets });
  });
});

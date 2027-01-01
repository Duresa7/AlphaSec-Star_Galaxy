import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: null, supabaseConfigured: false }));

import { stepAsides, forgetAsides } from '../src/components/map/scene/berths';
import { markerBefore, noteCloseUp } from '../src/components/map/scene/continuity';
import { createMarkerLayer, type Scene } from '../src/components/map/scene/markerLayer';
import { base, chevron, disc, ring } from '../src/components/map/scene/markerShapes';
import {
  createSigns,
  EDGE,
  mergeSigns,
  signMaterial,
} from '../src/components/map/scene/markerSigns';
import { screenSpots, type Marker } from '../src/components/map/scene/markers';
import { MAP_FOV, mapView, wholeGalaxy } from '../src/components/map/scene/mapView';
import { hangPicture } from '../src/components/map/scene/pictureStore';
import { createRest, watchView } from '../src/components/map/scene/stillness';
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

/** What is drawn, in the order three would draw it. */
const stack = () => {
  const groups = [...root.children].sort((a, b) => a.renderOrder - b.renderOrder);
  return groups.map((group) => {
    const mesh = group.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    if (mesh.material !== signMaterial()) return { close: group.renderOrder - 1 };
    mesh.onBeforeRender(...([] as unknown as Parameters<THREE.Mesh['onBeforeRender']>));
    const { start, count } = mesh.geometry.drawRange;
    const position = mesh.geometry.attributes.position;
    const index = mesh.geometry.index!;
    const slots = new Set<number>();
    for (let i = start; i < start + count; i++) {
      slots.add(Math.floor(position.getZ(index.getX(i)) / 3));
    }
    return { signs: [...slots] };
  });
};
const table = () => signMaterial().uniforms.uSigns.value as THREE.DataTexture;
/** The numbers of one sign, as the chip reads them. */
const row = (slot: number) => {
  stack();
  const data = table().image.data as unknown as Float32Array;
  const n = [...data.slice(slot * 12, slot * 12 + 12)];
  return {
    at: n.slice(0, 3),
    size: n[3],
    color: n.slice(4, 7),
    alpha: n[7],
    edge: n[8],
    edgeAlpha: n[9],
    haloAlpha: n[10],
  };
};
const version = () => {
  stack();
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
  it('have every corner of their shapes, one sign after the other', () => {
    const shapes = [
      { fleet: false, halo: true },
      { fleet: true, halo: false },
      { fleet: false, halo: false },
    ];
    const { position, index, starts } = mergeSigns(shapes);
    const parts = [
      [disc, disc, ring],
      [chevron, chevron],
      [disc, disc],
    ];
    let step = 0;
    parts.forEach((list, slot) => {
      expect(starts[slot]).toBe(step);
      list.forEach((shape, part) => {
        for (let i = 0; i < shape.index!.count; i++, step++) {
          const from = shape.index!.getX(i);
          const to = index[step];
          expect(position[to * 3]).toBe(shape.attributes.position.getX(from));
          expect(position[to * 3 + 1]).toBe(shape.attributes.position.getY(from));
          expect(position[to * 3 + 2]).toBe(slot * 3 + part);
        }
      });
    });
    expect(starts[3]).toBe(step);
    expect(index.length).toBe(step);
  });

  it('keep the numbers of thousands of signs apart', () => {
    const signs = createSigns(new THREE.Group());
    signs.lay(Array.from({ length: 3000 }, () => ({ fleet: false, halo: false })));
    for (let i = 0; i < 3000; i++) signs.place(i, i, 0, 0, 1, 1);
    signs.dispose();
    // The last corner of the last sign, which has to be exact in the numbers of the chip.
    const last = mergeSigns(Array.from({ length: 3000 }, () => ({ fleet: false, halo: true })));
    expect(last.position[last.position.length - 1]).toBe(2999 * 3 + 2);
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
      const sign = row(slot);
      expect(sign.at).toEqual([seen[12], seen[13], seen[14]].map(Math.fround));
      expect(sign.size).toBe(Math.fround(seen[0]));
      expect(sign.edge).toBe(Math.fround(size * EDGE));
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
    expect(signMaterial().toneMapped).toBe(true);
    expect(signMaterial()).toMatchObject({ transparent: true, depthWrite: false });
  });

  it('leave out only what is off the screen', () => {
    const markers = [-400, -20, 0, 20, 400].map((x, i) => marker(`m${i}`, { x }));
    frame(cameraAt(60), { markers });
    expect(stack()).toEqual([{ signs: [1, 2, 3] }]);
    frame(cameraAt(60, 400), {});
    expect(stack()).toEqual([{ signs: [4] }]);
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
    const before = row(0).at;
    const berth = { fleet, around: [marker('p')] };
    stepAsides([berth], NEAR, () => 1, { dt: FRAME, carried: null, still: true });
    frame(camera);
    expect(row(0).at).not.toEqual(before);
  });

  it('takes on new colours, places and neighbours', () => {
    const camera = cameraAt(FAR);
    frame(camera, { markers });
    const blue = { ...markers[5], color: '#0000ff' };
    frame(camera, { markers: [marker('new', { custom: true }), blue, markers[2]] });
    expect(stack()).toEqual([{ signs: [0, 1, 2] }]);
    expect(row(1).color).toEqual([0, 0, 1]);
    expect(row(2).color).toEqual(new THREE.Color('#ff8800').toArray().map(Math.fround));
    frame(camera, { markers: [] });
    expect(stack()).toEqual([]);
  });

  it('draws two that share an ID by mistake, and lets go of both', () => {
    const camera = cameraAt(FAR);
    frame(camera, { markers: [marker('a'), marker('a', { x: 9 })] });
    expect(stack()).toEqual([{ signs: [0, 1] }]);
    frame(camera, { markers: [marker('a')] });
    expect(stack()).toEqual([{ signs: [0] }]);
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
  const closeOf = (slot: number) =>
    root.children.find((g) => g.renderOrder === slot + 1 && g.children.length > 1)!;
  const parts = (slot: number) =>
    closeOf(slot).children.filter((p) => p.visible) as THREE.Mesh<
      THREE.BufferGeometry,
      THREE.MeshBasicMaterial
    >[];

  it('lie between the signs below and above them, and no frame is without them', () => {
    const camera = closeBy(['b']);
    expect(stack()).toEqual([{ signs: [0, 1, 2, 3] }]);
    frame(camera);
    expect(stack()).toEqual([{ signs: [0] }, { close: 1 }, { signs: [2, 3] }]);
    frame(camera, { searchQuery: 'nothing' }, 120);
    expect(stack()).toEqual([{ signs: [0, 1, 2, 3] }]);
  });

  it('fade from the sign into the thing itself', () => {
    const camera = closeBy(['b']);
    frame(camera);
    const opacity = () =>
      parts(1).map(({ renderOrder, material }) => [renderOrder, material.opacity]);
    const share = 1 - Math.exp(-FRAME * 11);
    const fading = new Map(opacity() as [number, number][]);
    expect(fading.get(1)).toBeCloseTo(0.7 * (1 - share));
    expect(fading.get(2)).toBeCloseTo(0.7 * share);
    expect(fading.get(3)).toBeCloseTo(share);
    expect(fading.get(4)).toBe(1);
    frame(camera, {}, 120);
    expect(
      parts(1)
        .map((p) => p.renderOrder)
        .sort(),
    ).toEqual([2, 3, 4, 6, 7]);
  });

  it('are built from the shapes of their kind, with gaps where contested and a ring if added', () => {
    const special = [
      marker('p', { contested: true, custom: true }),
      marker('f', { kind: 'fleet', contested: true, custom: true }),
    ];
    onScreen(...special);
    const camera = cameraAt(NEAR);
    frame(camera, { markers: special });
    for (const { id } of special) develop(id);
    frame(camera);
    const shapes = (slot: number) =>
      new Map(parts(slot).map(({ renderOrder, geometry }) => [renderOrder, geometry]));
    expect([...shapes(0).keys()].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(shapes(0).get(5)).toBe(base.planet.gaps);
    expect(shapes(0).get(8)).toBe(ring);
    expect([...shapes(1).keys()].sort()).toEqual([1, 2, 3, 4, 6, 7]);
    expect(shapes(1).get(4)).toBe(chevron);
    expect(shapes(1).get(3)).toBe(base.fleet.band);
  });

  it('wear the right colours when they are used for another one', () => {
    const camera = closeBy(['a']);
    frame(camera, {}, 60);
    frame(camera, { searchQuery: 'nothing' }, 120);
    const other = [marker('z', { kind: 'fleet', color: '#00ff00' })];
    onScreen(...other);
    frame(camera, { markers: other, searchQuery: '' });
    develop('z');
    frame(camera);
    const face = parts(0).find((p) => p.renderOrder === 4)!;
    expect(face.geometry).toBe(chevron);
    expect(face.material.color.getHexString()).toBe('00ff00');
  });

  it('stay signs on a phone, except for a planet that was designed', () => {
    const designed = markers.map((m) => ({ ...m, designed: m.id === 'c' }));
    onScreen(...designed);
    const camera = cameraAt(NEAR);
    frame(camera, { markers: designed, plain: true });
    develop('c');
    frame(camera);
    expect(stack()).toEqual([{ signs: [0, 1] }, { close: 2 }, { signs: [3] }]);
  });

  it('start at the size of the close-up someone comes back from, and settle', () => {
    onScreen(...markers);
    closeBy(['b']);
    layer.dispose();
    layer = createMarkerLayer(root);
    const camera = cameraAt(NEAR);
    noteCloseUp('b', 20);
    frame(camera, { markers });
    const first = closeOf(1).scale.x;
    expect(
      parts(1)
        .map((p) => p.renderOrder)
        .sort(),
    ).toEqual([2, 3, 4, 6, 7]);
    frame(camera, {}, 300);
    expect(first).toBeGreaterThan(closeOf(1).scale.x * 2);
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

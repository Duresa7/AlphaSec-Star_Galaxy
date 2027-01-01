import * as THREE from 'three';
import { BACKING, chevron, disc, ring } from './markerShapes';

/*
 * The plain signs of all markers in one shape, one after the other as they lie on top of each
 * other, so that a thousand of them are drawn at once. Where each is, how large and in which
 * colour is in a small table that the graphics chip looks up, so the shape stays as it is while
 * the map moves.
 */

/** What a sign is made of, from the bottom up. */
const PART = { back: 0, face: 1, halo: 2 } as const;
const PARTS = 3;
/** How far the dark edge reaches beyond the sign. */
export const EDGE = 1.22;
/** How much of the face is in the parts around it. */
export const SHARE = { back: 0.7, halo: 0.55 } as const;

/** When a marker is drawn. Everything else on the map comes at zero, before the first one. */
export const rankOf = (slot: number) => slot + 1;

/** Signs in a row of the table, and entries of four numbers for each. */
const PER_ROW = 256;
const ENTRIES = 3;
const NUMBERS = ENTRIES * 4;

export interface SignShape {
  fleet: boolean;
  /** Places that someone added have a ring around them. */
  halo: boolean;
}

export const hasHalo = ({ kind, custom }: { kind: string; custom: boolean }) =>
  custom && kind !== 'fleet';

type Part = [shape: THREE.BufferGeometry, part: number];

function partsOf({ fleet, halo }: SignShape): Part[] {
  const shape = fleet ? chevron : disc;
  const sign: Part[] = [
    [shape, PART.back],
    [shape, PART.face],
  ];
  return halo ? [...sign, [ring, PART.halo]] : sign;
}

/** All signs as one shape. The height of a corner, which is not needed, tells whose it is. */
export function mergeSigns(shapes: SignShape[]) {
  const all = shapes.map(partsOf);
  let corners = 0;
  let steps = 0;
  for (const parts of all) {
    for (const [{ attributes, index }] of parts) {
      corners += attributes.position.count;
      steps += index!.count;
    }
  }
  const position = new Float32Array(corners * 3);
  const index = new Uint32Array(steps);
  /** Where each sign begins in the index, and where the last one ends. */
  const starts = new Uint32Array(shapes.length + 1);
  let corner = 0;
  let step = 0;
  all.forEach((parts, slot) => {
    for (const [geometry, part] of parts) {
      const from = geometry.attributes.position.array;
      const order = geometry.index!.array;
      const first = corner;
      for (let i = 0; i < from.length; i += 3, corner++) {
        position[corner * 3] = from[i];
        position[corner * 3 + 1] = from[i + 1];
        position[corner * 3 + 2] = slot * PARTS + part;
      }
      for (let i = 0; i < order.length; i++) index[step++] = first + order[i];
    }
    starts[slot + 1] = step;
  });
  return { position, index, starts };
}

/** The same sums as for a mesh that faces the camera with the plain material of three. */
const createSignMaterial = () =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uSigns: { value: null }, uBacking: { value: BACKING } },
    vertexShader: /* glsl */ `
      uniform sampler2D uSigns;
      uniform vec3 uBacking;
      flat varying vec4 vPaint;
      void main() {
        int piece = int(position.z);
        int slot = piece / ${PARTS};
        int part = piece % ${PARTS};
        ivec2 at = ivec2((slot % ${PER_ROW}) * ${ENTRIES}, slot / ${PER_ROW});
        vec4 place = texelFetch(uSigns, at, 0);
        vec4 paint = texelFetch(uSigns, at + ivec2(1, 0), 0);
        vec4 more = texelFetch(uSigns, at + ivec2(2, 0), 0);
        float size = part == ${PART.back} ? more.x : place.w;
        vPaint = part == ${PART.back}
          ? vec4(uBacking, more.y)
          : vec4(paint.rgb, part == ${PART.halo} ? more.z : paint.a);
        mat4 view = mat4(
          size, 0.0, 0.0, 0.0,
          0.0, size, 0.0, 0.0,
          0.0, 0.0, size, 0.0,
          place.xyz, 1.0
        );
        vec4 seen = view * vec4(position.xy, 0.0, 1.0);
        gl_Position = projectionMatrix * seen;
      }
    `,
    fragmentShader: /* glsl */ `
      flat varying vec4 vPaint;
      void main() {
        gl_FragColor = vPaint;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

// Kept for as long as the page lives, so that coming back to the map is no work.
let shared: THREE.ShaderMaterial | undefined;
export const signMaterial = () => (shared ??= createSignMaterial());

/** The shape of some signs and the table that goes with it, still empty. */
function build(shapes: SignShape[]) {
  const { position, index, starts } = mergeSigns(shapes);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  // Asked for when things are sorted by distance, and signs have an order of their own.
  geometry.boundingSphere = new THREE.Sphere();
  const rows = Math.max(1, Math.ceil(shapes.length / PER_ROW));
  const numbers = new Float32Array(NUMBERS * PER_ROW * rows);
  const table = new THREE.DataTexture(
    numbers,
    ENTRIES * PER_ROW,
    rows,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  return { shapes, geometry, starts, numbers, table };
}

/** Signs next to each other in the stack, from one to just before another. */
export type Run = [from: number, to: number];

/**
 * Draws signs as part of something. A sign is known by its place in the stack, starting at zero,
 * and that is also the order in which it is drawn among everything else there.
 */
export function createSigns(root: THREE.Object3D) {
  const material = signMaterial();
  const drawn: Array<{ group: THREE.Group; mesh: THREE.Mesh; run: Run }> = [];
  let all = build([]);

  const letGo = () => {
    all.geometry.dispose();
    all.table.dispose();
  };

  const addRun = () => {
    const run: Run = [0, 0];
    const mesh = new THREE.Mesh(all.geometry, material);
    mesh.frustumCulled = false;
    // All runs share one shape, and each draws its own piece of it.
    mesh.onBeforeRender = () => {
      const from = all.starts[run[0]];
      all.geometry.setDrawRange(from, all.starts[run[1]] - from);
      material.uniforms.uSigns.value = all.table;
    };
    const group = new THREE.Group();
    group.add(mesh);
    group.matrixAutoUpdate = mesh.matrixAutoUpdate = false;
    const entry = { group, mesh, run };
    drawn.push(entry);
    return entry;
  };

  return {
    /** Takes on other signs. True if all of them have to be painted and placed again. */
    lay(shapes: SignShape[]) {
      const same =
        shapes.length === all.shapes.length &&
        shapes.every(
          ({ fleet, halo }, i) => fleet === all.shapes[i].fleet && halo === all.shapes[i].halo,
        );
      if (same) return false;
      letGo();
      all = build(shapes);
      for (const { mesh } of drawn) mesh.geometry = all.geometry;
      return true;
    },
    paint(slot: number, { r, g, b }: THREE.Color) {
      const at = slot * NUMBERS + 4;
      all.numbers[at] = r;
      all.numbers[at + 1] = g;
      all.numbers[at + 2] = b;
      all.table.needsUpdate = true;
    },
    /** Puts a sign where it is as seen from the camera. */
    place(slot: number, x: number, y: number, z: number, size: number, alpha: number) {
      const { numbers } = all;
      const at = slot * NUMBERS;
      numbers[at] = x;
      numbers[at + 1] = y;
      numbers[at + 2] = z;
      numbers[at + 3] = size;
      numbers[at + 7] = alpha;
      numbers[at + 8] = size * EDGE;
      numbers[at + 9] = alpha * SHARE.back;
      numbers[at + 10] = alpha * SHARE.halo;
      all.table.needsUpdate = true;
    },
    /** Which signs are drawn. Whatever lies between two runs in the stack is drawn between them. */
    show(runs: Run[]) {
      runs.forEach(([from, to], i) => {
        const { group, run } = drawn[i] ?? addRun();
        run[0] = from;
        run[1] = to;
        group.renderOrder = rankOf(from);
        if (!group.parent) root.add(group);
      });
      for (let i = runs.length; i < drawn.length; i++) drawn[i].group.removeFromParent();
    },
    dispose() {
      letGo();
      for (const { group } of drawn) group.removeFromParent();
    },
  };
}

export type Signs = ReturnType<typeof createSigns>;

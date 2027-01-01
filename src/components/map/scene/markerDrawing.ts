import * as THREE from 'three';
import { BACKING, base, chevron, disc, ring, sheet } from './markerShapes';

/*
 * All markers in one drawing. Their shapes lie in one buffer, and a list says which of them are
 * drawn, from the bottom of the stack to the top. Where each marker is, how large and in which
 * colours is in a small table that the graphics chip looks up, so a thousand markers move without
 * a word about any one of them. Pictures are handed over a few at a time, which is all that
 * divides the drawing into more than one.
 */

/** What a marker is made of, from the bottom up, as bits. */
export const PART = {
  back: 1,
  backing: 2,
  band: 4,
  face: 8,
  gaps: 16,
  well: 32,
  real: 64,
  halo: 128,
} as const;

const { planet, fleet } = base;
/** The shape of each part in that order. A fleet has neither gaps nor a halo. */
const SHAPES: Record<'system' | 'fleet', Array<THREE.BufferGeometry | null>> = {
  system: [disc, planet.backing, planet.band, disc, planet.gaps, planet.well, sheet, ring],
  fleet: [chevron, fleet.backing, fleet.band, chevron, fleet.gaps, fleet.well, sheet, null],
};
const PARTS = SHAPES.system.length;

/** Markers in a row of the table, and entries of four numbers for each. */
const PER_ROW = 128;
const ENTRIES = 5;
const NUMBERS = ENTRIES * 4;
/** Every chip can hold twice as many pictures at once, and the table needs a place as well. */
export const PICTURES = 8;

/** One kind of marker: its corners, and for each part the order in which they make triangles. */
function templateOf(shapes: Array<THREE.BufferGeometry | null>) {
  const corners: number[] = [];
  const steps = shapes.map((shape, part) => {
    if (!shape) return [];
    const first = corners.length / 3;
    const { position } = shape.attributes;
    // All shapes are flat. What would be the height of a corner tells which part it belongs to.
    for (let i = 0; i < position.count; i++) corners.push(position.getX(i), position.getY(i), part);
    return Array.from(shape.index!.array, (corner) => first + corner);
  });
  return { corners: Float32Array.from(corners), count: corners.length / 3, steps };
}
const TEMPLATES = { system: templateOf(SHAPES.system), fleet: templateOf(SHAPES.fleet) };

/** Shapes for so many of each kind, planets first. Each corner also knows whose it is. */
export function shapesFor(planets: number, fleets: number) {
  const { system, fleet } = TEMPLATES;
  const corners = new Float32Array((planets * system.count + fleets * fleet.count) * 3);
  let at = 0;
  for (let slot = 0; slot < planets + fleets; slot++) {
    const { corners: own } = slot < planets ? system : fleet;
    corners.set(own, at);
    for (let i = 2; i < own.length; i += 3) corners[at + i] += slot * PARTS;
    at += own.length;
  }
  return corners;
}

/*
 * What the corners tell the pixels is the same at all corners of a triangle, and would suit `flat`.
 * But that makes Safari, and Chrome on a Mac, write the whole list anew for it. So it is blended
 * like anything else, and whole numbers are rounded.
 */
const createMaterial = () =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    // The colours that come out are already as strong as they are to be seen, as in the pictures.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uTable: { value: null },
      uBacking: { value: BACKING },
      uPictures: { value: Array.from({ length: PICTURES }, () => null) },
    },
    vertexShader: /* glsl */ `
      uniform sampler2D uTable;
      uniform vec3 uBacking;
      varying vec4 vPaint;
      varying vec2 vKind;
      varying vec2 vUv;
      void main() {
        int piece = int(position.z);
        int slot = piece / ${PARTS};
        ivec2 at = ivec2((slot % ${PER_ROW}) * ${ENTRIES}, slot / ${PER_ROW});
        vec4 place = texelFetch(uTable, at, 0);
        vec4 color = texelFetch(uTable, at + ivec2(1, 0), 0);
        vec4 strong = texelFetch(uTable, at + ivec2(2, 0), 0);
        vec4 sizes = texelFetch(uTable, at + ivec2(3, 0), 0);
        vec4 shares = texelFetch(uTable, at + ivec2(4, 0), 0);
        int part = 1 << (piece % ${PARTS});
        vKind = vec2(part, sizes.w);
        vUv = position.xy * 0.5 + 0.5;
        float size = place.w;
        vPaint = vec4(uBacking, strong.a);
        if (part == ${PART.back}) {
          size = sizes.x;
          vPaint.a = shares.x;
        } else if (part == ${PART.backing}) {
          vPaint.a = shares.y;
        } else if (part == ${PART.band}) {
          vPaint = strong;
        } else if (part == ${PART.face}) {
          vPaint = color;
        } else if (part == ${PART.well}) {
          size = sizes.y;
          vPaint.a = shares.z;
        } else if (part == ${PART.real}) {
          size = sizes.z;
        } else if (part == ${PART.halo}) {
          vPaint = vec4(color.rgb, shares.w);
        }
        // Everything faces the camera, so all that is left of how it is seen is where it is.
        gl_Position = projectionMatrix * vec4(size * position.xy + place.xy, place.z, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPictures[${PICTURES}];
      varying vec4 vPaint;
      varying vec2 vKind;
      varying vec2 vUv;
      vec4 picture(int place, vec2 dx, vec2 dy) {
        ${Array.from(
          { length: PICTURES },
          (_, i) => `if (place == ${i}) return textureGrad(uPictures[${i}], vUv, dx, dy);`,
        ).join('\n        ')}
        return vec4(0.0);
      }
      void main() {
        vec2 dx = dFdx(vUv);
        vec2 dy = dFdy(vUv);
        int part = int(vKind.x + 0.5);
        if (part == ${PART.real}) {
          gl_FragColor = picture(int(vKind.y + 0.5), dx, dy) * vPaint.a;
          return;
        }
        gl_FragColor = vPaint;
        // The band keeps its colour exactly as strong as it is.
        if (part != ${PART.band}) {
          #include <tonemapping_fragment>
        }
        #include <colorspace_fragment>
        gl_FragColor.rgb *= gl_FragColor.a;
      }
    `,
  });

// Kept for as long as the page lives, so that coming back to the map is no work.
let shared: THREE.ShaderMaterial | undefined;
export const markerMaterial = () => (shared ??= createMaterial());

/** How a marker looks in this frame, as seen from the camera. */
export interface Look {
  x: number;
  y: number;
  z: number;
  size: number;
  color: THREE.Color;
  /** The colour of the band. */
  strong: THREE.Color;
  /** The radius left inside the band, and that of the picture, for a sign with a radius of one. */
  room: number;
  reach: number;
  /** How much there is to see of it, and of the thing itself instead of the sign. */
  alpha: number;
  share: number;
  well: number;
}

/** Something in the stack. */
export interface Drawn {
  slot: number;
  /** Which of its parts there are, as bits of `PART`. None while it is off the screen. */
  parts: number;
  picture: THREE.Texture | null;
}

/** How far the dark edge reaches beyond the sign. */
const EDGE = 1.22;
/** Room for some more markers, so that adding one does not mean making everything again. */
const roomFor = (count: number) => Math.ceil((count + 1) / 64) * 64;

interface Batch {
  from: number;
  count: number;
  pictures: Array<THREE.Texture | null>;
}

/** Draws markers as part of something, above whatever there has no order of its own. */
export function createDrawing(root: THREE.Object3D) {
  const material = markerMaterial();
  const group = new THREE.Group();
  group.renderOrder = 1;
  group.matrixAutoUpdate = false;
  root.add(group);
  const geometry = new THREE.BufferGeometry();
  // Asked for when things are sorted by distance, and markers have an order of their own.
  geometry.boundingSphere = new THREE.Sphere();
  const meshes: THREE.Mesh[] = [];
  let batches: Batch[] = [];
  let planets = 0;
  let fleets = 0;
  let list = new Uint32Array();
  let numbers = new Float32Array();
  let table: THREE.DataTexture | null = null;
  /** What the list was made for: slots with their parts, and the picture of each. */
  let known: number[] = [];
  const pictured: Array<THREE.Texture | null> = [];

  const makeRoom = (morePlanets: number, moreFleets: number) => {
    planets = roomFor(morePlanets);
    fleets = roomFor(moreFleets);
    // Lets go of what the chip has. It is handed the new ones when they are drawn.
    geometry.dispose();
    geometry.setAttribute('position', new THREE.BufferAttribute(shapesFor(planets, fleets), 3));
    table?.dispose();
    const rows = Math.ceil((planets + fleets) / PER_ROW);
    numbers = new Float32Array(rows * PER_ROW * NUMBERS);
    table = new THREE.DataTexture(
      numbers,
      PER_ROW * ENTRIES,
      rows,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    known = [];
  };

  const write = (drawn: Drawn[]) => {
    let steps = 0;
    for (const { slot, parts } of drawn) {
      const template = slot < planets ? TEMPLATES.system : TEMPLATES.fleet;
      for (let part = 0; part < PARTS; part++) {
        if (parts & (1 << part)) steps += template.steps[part].length;
      }
    }
    if (steps > list.length) {
      geometry.dispose();
      list = new Uint32Array(Math.ceil(steps * 1.5));
      geometry.setIndex(new THREE.BufferAttribute(list, 1).setUsage(THREE.DynamicDrawUsage));
    }
    batches = [];
    let batch: Batch | null = null;
    let step = 0;
    for (const { slot, parts, picture } of drawn) {
      if (!parts) continue;
      if (!batch) batches.push((batch = { from: step, count: 0, pictures: [] }));
      if (parts & PART.real) {
        let place = batch.pictures.indexOf(picture);
        if (place < 0) {
          if (batch.pictures.length === PICTURES) {
            batches.push((batch = { from: step, count: 0, pictures: [] }));
          }
          place = batch.pictures.push(picture) - 1;
        }
        numbers[slot * NUMBERS + 15] = place;
      }
      const { system, fleet } = TEMPLATES;
      const template = slot < planets ? system : fleet;
      const first =
        slot < planets
          ? slot * system.count
          : planets * system.count + (slot - planets) * fleet.count;
      for (let part = 0; part < PARTS; part++) {
        if (!(parts & (1 << part))) continue;
        const order = template.steps[part];
        for (let i = 0; i < order.length; i++) list[step++] = first + order[i];
      }
      batch.count = step - batch.from;
    }
    for (const batch of batches) {
      while (batch.pictures.length < PICTURES) batch.pictures.push(null);
    }
    if (table) table.needsUpdate = true;
    if (!geometry.index || !step) return;
    geometry.index.clearUpdateRanges();
    geometry.index.addUpdateRange(0, step);
    geometry.index.needsUpdate = true;
  };

  const addMesh = (i: number) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = i;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    // All share one list, and each draws its own piece of it with its own pictures.
    mesh.onBeforeRender = () => {
      const { from, count, pictures } = batches[i];
      geometry.setDrawRange(from, count);
      material.uniforms.uTable.value = table;
      material.uniforms.uPictures.value = pictures;
      material.uniformsNeedUpdate = true;
    };
    meshes.push(mesh);
    return mesh;
  };

  return {
    /** Gives each marker a slot in the table. All of them have to be set again after this. */
    slotsFor(kinds: Array<'system' | 'fleet'>) {
      const count = kinds.filter((kind) => kind === 'system').length;
      if (count > planets || kinds.length - count > fleets) makeRoom(count, kinds.length - count);
      let planet = 0;
      let fleet = planets;
      return kinds.map((kind) => (kind === 'system' ? planet++ : fleet++));
    },
    set(slot: number, look: Look) {
      const { x, y, z, size, color, strong, room, reach, alpha, share, well } = look;
      const at = slot * NUMBERS;
      numbers[at] = x;
      numbers[at + 1] = y;
      numbers[at + 2] = z;
      numbers[at + 3] = size;
      numbers[at + 4] = color.r;
      numbers[at + 5] = color.g;
      numbers[at + 6] = color.b;
      numbers[at + 7] = alpha;
      numbers[at + 8] = strong.r;
      numbers[at + 9] = strong.g;
      numbers[at + 10] = strong.b;
      numbers[at + 11] = share;
      numbers[at + 12] = size * EDGE;
      numbers[at + 13] = size * room;
      numbers[at + 14] = size * reach;
      numbers[at + 16] = alpha * 0.7 * (1 - share);
      numbers[at + 17] = 0.7 * share;
      numbers[at + 18] = well * share;
      numbers[at + 19] = alpha * 0.55 * (1 - share);
      if (table) table.needsUpdate = true;
    },
    /** What is drawn, from the bottom of the stack to the top. */
    show(drawn: Drawn[]) {
      let same = drawn.length === known.length;
      drawn.forEach(({ slot, parts, picture }, i) => {
        const own = (slot << 8) | parts;
        const print = parts & PART.real ? picture : null;
        same &&= known[i] === own && pictured[i] === print;
        known[i] = own;
        pictured[i] = print;
      });
      if (same) return;
      known.length = pictured.length = drawn.length;
      write(drawn);
      batches.forEach((_, i) => group.add(meshes[i] ?? addMesh(i)));
      for (let i = batches.length; i < meshes.length; i++) meshes[i].removeFromParent();
    },
    dispose() {
      group.removeFromParent();
      geometry.dispose();
      table?.dispose();
    },
  };
}

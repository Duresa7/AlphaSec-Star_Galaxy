import * as THREE from 'three';
import { WORLD_WORDS, type WorldKind } from '@/config/worlds';
import type { PlanetAppearance } from '@/types';
import { buildAhead } from '@/components/three/buildAhead';
import { seedOffset } from '@/components/three/proceduralPlanetMaterial';
import { CLOUD_SHADER, colorShader, COPY_SHADER, FILL_VERTEX, landShader } from './landShaders';

/**
 * Makes the pictures a detailed planet is drawn with. Everything is worked out by the graphics chip,
 * a small piece a frame, so that nothing on the page waits for it. A rough version comes first.
 */

export type Detailed = PlanetAppearance & { world: NonNullable<PlanetAppearance['world']> };

/** Whether a planet is drawn with real relief. As a schematic, all of them are drawn alike. */
export const isDetailed = (look: PlanetAppearance): look is Detailed =>
  look.world !== undefined && look.renderStyle !== 'holo';

export interface Pictures {
  height: THREE.CubeTexture;
  color: THREE.CubeTexture;
  normal: THREE.CubeTexture;
  cloud: THREE.CubeTexture;
  /** Pixels along each side of a face of the height. */
  heightSide: number;
}

/** How far the land of each kind reaches out, for a planet with a radius of one. */
export const RELIEF: Record<WorldKind, { relief: number; level: number }> = {
  canyon: { relief: 0.2, level: 0.38 },
  badlands: { relief: 0.2, level: 0.4 },
  jungle: { relief: 0.17, level: 0.31 },
  city: { relief: 0.17, level: 0.42 },
  sprawl: { relief: 0.19, level: 0.38 },
  forest: { relief: 0.17, level: 0.31 },
  swamp: { relief: 0.18, level: 0.31 },
  ice: { relief: 0.19, level: 0.38 },
  lava: { relief: 0.19, level: 0.4 },
  islands: { relief: 0.16, level: 0.31 },
  crystal: { relief: 0.21, level: 0.38 },
  broken: { relief: 0.46, level: 0.7 },
  gas: { relief: 0.022, level: 0.5 },
};

const quad = new THREE.BufferGeometry().setAttribute(
  'position',
  new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
);
const flat = new THREE.OrthographicCamera();

type Uniforms = Record<string, THREE.IUniform>;
interface Tool {
  scene: THREE.Scene;
  uniforms: Uniforms;
  material: THREE.RawShaderMaterial;
}

function tool(fragmentShader: string, uniforms: Uniforms): Tool {
  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FILL_VERTEX,
    fragmentShader,
    uniforms: { uFace: { value: 0 }, ...uniforms },
    depthTest: false,
    depthWrite: false,
  });
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(quad, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  return { scene, uniforms: material.uniforms, material };
}

const value = <T>(initial: T) => ({ value: initial });
const settings = () => ({
  uSeed: value(new THREE.Vector3()),
  uMountains: value(0),
  uCanyons: value(0),
  uCraters: value(0),
  uRocks: value(0),
  uWater: value(0),
});

interface KindTools {
  land: Tool;
  color: Tool;
}

function cube(side: number, type: THREE.TextureDataType, format: THREE.PixelFormat, mips: boolean) {
  return new THREE.WebGLCubeRenderTarget(side, {
    type,
    format,
    depthBuffer: false,
    generateMipmaps: mips,
    magFilter: THREE.LinearFilter,
    minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
  });
}

/** Lets go of a target, unless its renderer has gone already and has taken everything with it. */
function letGo(gl: THREE.WebGLRenderer, target: THREE.WebGLCubeRenderTarget | null) {
  if (!target) return;
  const { __webglFramebuffer } = gl.properties.get(target) as { __webglFramebuffer?: unknown };
  if (__webglFramebuffer) target.dispose();
}

/** Between building one thing and the next, so that the page can go on in the meantime. */
const BREATHER_MS = 60;

/** The tools of one renderer. Building them is slow, so each is built once and in the background. */
class Workshop {
  private kinds = new Map<WorldKind, KindTools>();
  private shared = {
    copy: tool(COPY_SHADER, { uLand: value(null) }),
    cloud: tool(CLOUD_SHADER, {
      uSeed: value(new THREE.Vector3()),
      uClouds: value(0),
      uStorms: value(0),
      uBanded: value(0),
    }),
  };
  private ready = new Map<string, Promise<void> | true>();
  /** Two of the tools are the same for every kind, and are built only with the first. */
  private built = new Set<Tool>();
  /** The kind a planet cannot be shown without just now. */
  private wanted?: WorldKind;
  table: THREE.WebGLCubeRenderTarget | null = null;
  private atTable: object | null = null;
  private clearing?: number;
  private asked = -1;

  constructor(readonly gl: THREE.WebGLRenderer) {}

  /**
   * Whether everything for a kind of land has been built. Asking for it starts the work, which takes
   * no breaks while a planet is waiting for it.
   */
  isReady(kind: WorldKind, waiting = false) {
    if (this.ready.get(kind) === true) return true;
    if (waiting) this.wanted = kind;
    if (!this.ready.has(kind)) this.ready.set(kind, this.build(kind));
    return false;
  }

  /** Whether it has been, without asking for it. */
  wasBuilt(kind: WorldKind) {
    return this.ready.get(kind) === true;
  }

  private async build(kind: WorldKind) {
    const { land, color, copy, cloud } = this.tools(kind);
    const { HalfFloatType, UnsignedByteType, RGBAFormat, RedFormat } = THREE;
    for (const [tool, type, format] of [
      [copy, HalfFloatType, RedFormat],
      [cloud, UnsignedByteType, RGBAFormat],
      [land, HalfFloatType, RGBAFormat],
      [color, UnsignedByteType, RGBAFormat],
    ] as const) {
      if (this.built.has(tool)) continue;
      const { scene, material } = tool;
      await buildAhead(this.gl, scene, flat);
      const { currentProgram } = this.gl.properties.get(material) as {
        currentProgram?: { getUniforms: () => unknown };
      };
      // The first use asks the chip how it went, which is quick only once it has finished.
      if (!currentProgram) return;
      currentProgram.getUniforms();
      // Many chips only really build it once something is drawn, so one dot is.
      const dot = cube(1, type, format, false);
      this.draw(tool, dot, 0, { x: 0, y: 0, side: 1 }, false);
      letGo(this.gl, dot);
      this.built.add(tool);
      if (this.wanted !== kind) await new Promise((done) => window.setTimeout(done, BREATHER_MS));
    }
    this.ready.set(kind, true);
  }

  tools(kind: WorldKind) {
    let tools = this.kinds.get(kind);
    if (!tools) {
      tools = {
        land: tool(landShader(kind), settings()),
        color: tool(colorShader(kind), {
          ...settings(),
          uLand: value(null),
          uTexel: value(0),
          uRelief: value(0),
          uLow: value(new THREE.Color()),
          uMid: value(new THREE.Color()),
          uHigh: value(new THREE.Color()),
          uIce: value(0),
          uGloss: value(0),
          uPart: value(0),
          uLit: value(Boolean(WORLD_WORDS[kind].light)),
        }),
      };
      this.kinds.set(kind, tools);
    }
    return { ...tools, ...this.shared };
  }

  /**
   * The table heights are worked out on before they are read. There is one, so planets take turns.
   * It is large, and goes a while after the last one has left.
   */
  takeTable(who: object, side: number) {
    if (this.atTable && this.atTable !== who) return false;
    this.atTable = who;
    window.clearTimeout(this.clearing);
    if (this.table?.width !== side) {
      letGo(this.gl, this.table);
      this.table = cube(side, THREE.HalfFloatType, THREE.RGBAFormat, false);
    }
    return true;
  }

  /** Whether nobody has asked this yet in the frame that is being drawn. */
  isFirstNow() {
    const { frame } = this.gl.info.render;
    if (frame === this.asked) return false;
    this.asked = frame;
    return true;
  }

  /** Whether somebody is working at it. */
  get isBusy() {
    return this.atTable !== null;
  }

  leaveTable(who: object) {
    if (this.atTable !== who) return;
    this.atTable = null;
    this.clearing = window.setTimeout(() => {
      letGo(this.gl, this.table);
      this.table = null;
    }, 1500);
  }

  /** Draws one square piece of one face. */
  draw(
    { scene, uniforms }: Tool,
    target: THREE.WebGLCubeRenderTarget,
    face: number,
    piece: { x: number; y: number; side: number },
    finish: boolean,
  ) {
    const { gl } = this;
    const before = gl.getRenderTarget();
    const beforeFace = gl.getActiveCubeFace();
    const beforeLevel = gl.getActiveMipmapLevel();
    const { autoClear } = gl;
    uniforms.uFace.value = face;
    target.scissorTest = true;
    target.scissor.set(piece.x, piece.y, piece.side, piece.side);
    const { generateMipmaps } = target.texture;
    if (!finish) target.texture.generateMipmaps = false;
    gl.autoClear = false;
    gl.setRenderTarget(target, face);
    gl.render(scene, flat);
    target.texture.generateMipmaps = generateMipmaps;
    gl.autoClear = autoClear;
    gl.setRenderTarget(before, beforeFace, beforeLevel);
  }
}

const workshops = new WeakMap<THREE.WebGLRenderer, Workshop>();
export function workshopOf(gl: THREE.WebGLRenderer) {
  let shop = workshops.get(gl);
  if (!shop) workshops.set(gl, (shop = new Workshop(gl)));
  return shop;
}

/** Whether this browser can hold heights. Nearly all can, and the others get the plain planet. */
export const canBake = (gl: THREE.WebGLRenderer) =>
  gl.extensions.has('EXT_color_buffer_float') && gl.extensions.has('OES_texture_float_linear');

function apply({ uniforms: u }: Tool, { world, seed, waterLevel }: Detailed) {
  u.uSeed.value.copy(seedOffset(seed));
  u.uMountains.value = world.mountains;
  u.uCanyons.value = world.canyons;
  u.uCraters.value = world.craters;
  u.uRocks.value = world.rocks;
  u.uWater.value = waterLevel;
}

/** What a pixel of each picture takes the chip, next to one of the land itself. */
const EFFORT = { land: 1, copy: 0.03, color: 0.37, normal: 0.05, lit: 0.32, cloud: 0.47 };

/** A planet's pictures at one size, worked on piece by piece. */
export class Bake {
  readonly pictures: Pictures;
  private targets: Record<'height' | 'color' | 'normal' | 'cloud', THREE.WebGLCubeRenderTarget>;
  private jobs: Array<{ run: () => void; effort: number }> = [];
  done = false;

  constructor(
    private shop: Workshop,
    look: Detailed,
    private side: number,
    /** Pieces along each side of a face. More of them hold up a frame for less long. */
    private pieces: number,
  ) {
    const heightSide = Math.min(side, 512);
    this.targets = {
      height: cube(heightSide, THREE.HalfFloatType, THREE.RedFormat, true),
      color: cube(side, THREE.UnsignedByteType, THREE.RGBAFormat, true),
      normal: cube(side, THREE.UnsignedByteType, THREE.RGBAFormat, true),
      cloud: cube(heightSide, THREE.UnsignedByteType, THREE.RGBAFormat, true),
    };
    const { height, color, normal, cloud } = this.targets;
    this.pictures = {
      height: height.texture,
      color: color.texture,
      normal: normal.texture,
      cloud: cloud.texture,
      heightSide,
    };
    this.begin(look);
  }

  /** Starts on another planet, over the pictures of the one before. */
  begin(look: Detailed) {
    this.rest();
    this.done = false;
    const { shop, side, pieces } = this;
    const { height, color, normal, cloud } = this.targets;
    const { heightSide } = this.pictures;
    const { world } = look;
    const tools = shop.tools(world.kind);
    const table = () => shop.table!;
    const { relief } = RELIEF[world.kind];
    const lit = Boolean(WORLD_WORDS[world.kind].light);

    this.plan(tools.land, table, side, pieces, EFFORT.land, () => apply(tools.land, look));
    this.plan(
      tools.copy,
      () => height,
      heightSide,
      1,
      EFFORT.copy,
      () => {
        tools.copy.uniforms.uLand.value = table().texture;
      },
    );
    for (const [part, target] of [color, normal].entries()) {
      this.plan(
        tools.color,
        () => target,
        side,
        pieces,
        !part ? EFFORT.color : lit ? EFFORT.lit : EFFORT.normal,
        () => {
          const u = tools.color.uniforms;
          apply(tools.color, look);
          u.uLand.value = table().texture;
          u.uTexel.value = 2 / side;
          u.uRelief.value = relief;
          u.uLow.value.set(look.colorLow);
          u.uMid.value.set(look.colorMid);
          u.uHigh.value.set(look.colorHigh);
          u.uIce.value = look.iceCaps;
          u.uGloss.value = 1.15 - look.roughness * 0.6;
          u.uPart.value = part;
        },
      );
    }
    this.plan(
      tools.cloud,
      () => cloud,
      heightSide,
      Math.ceil(pieces / 2),
      EFFORT.cloud,
      () => {
        const u = tools.cloud.uniforms;
        u.uSeed.value.copy(seedOffset(look.seed + 977));
        u.uClouds.value = look.clouds;
        u.uStorms.value = world.storms;
        u.uBanded.value = 0;
      },
    );
  }

  private plan(
    tool: Tool,
    target: () => THREE.WebGLCubeRenderTarget,
    side: number,
    pieces: number,
    perPixel: number,
    prepare: () => void,
  ) {
    const size = Math.ceil(side / pieces);
    const effort = perPixel * size * size;
    for (let face = 0; face < 6; face++) {
      for (let i = 0; i < pieces * pieces; i++) {
        const x = (i % pieces) * size;
        const y = Math.floor(i / pieces) * size;
        const last = face === 5 && i === pieces * pieces - 1;
        const run = () => {
          prepare();
          this.shop.draw(tool, target(), face, { x, y, side: size }, last);
        };
        this.jobs.push({ run, effort });
      }
    }
  }

  /** Works on up to so many pieces, once it is its turn. Says whether it is finished. */
  work(count: number) {
    if (this.done) return true;
    if (!this.shop.takeTable(this, this.side)) return false;
    for (const { run } of this.jobs.splice(0, count)) run();
    this.done = !this.jobs.length;
    if (this.done) this.shop.leaveTable(this);
    return this.done;
  }

  /** How many of the next pieces come to about this much effort, in pixels of land. At least one. */
  piecesFor(effort: number) {
    let count = 0;
    for (let left = effort; count < this.jobs.length; count++) {
      left -= this.jobs[count].effort;
      if (left < 0) break;
    }
    return Math.max(1, count);
  }

  /** Puts the work down, and lets others at the table. */
  rest() {
    this.jobs = [];
    this.shop.leaveTable(this);
  }

  dispose() {
    this.rest();
    for (const target of Object.values(this.targets)) letGo(this.shop.gl, target);
  }
}

/** What the pictures depend on. Everything else about a planet can change without new ones. */
export const pictureKey = ({ world, ...look }: Detailed) =>
  JSON.stringify([
    world.kind,
    look.seed,
    world.mountains,
    world.canyons,
    world.craters,
    world.rocks,
    look.waterLevel,
    look.colorLow,
    look.colorMid,
    look.colorHigh,
    look.iceCaps,
    look.roughness,
    look.clouds,
    world.storms,
  ]);

interface Shelved {
  bake: Bake;
  users: number;
  since: number;
}
/** Finished pictures nobody uses just now, for whoever comes back. The oldest go first. */
const SHELF = 3;
const shelves = new WeakMap<THREE.WebGLRenderer, Map<string, Shelved>>();

const nameOf = (look: Detailed, side: number) => `${side} ${pictureKey(look)}`;

/** Whether they are there at once. */
export const isShelved = (gl: THREE.WebGLRenderer, look: Detailed, side: number) =>
  Boolean(shelves.get(gl)?.get(nameOf(look, side))?.bake.done);

/** Pictures at one size, shared by all who show the same planet. Give them back when done. */
export function borrowBake(gl: THREE.WebGLRenderer, look: Detailed, side: number, pieces: number) {
  let shelf = shelves.get(gl);
  if (!shelf) shelves.set(gl, (shelf = new Map()));
  const key = nameOf(look, side);
  let entry = shelf.get(key);
  if (!entry) {
    entry = { bake: new Bake(workshopOf(gl), look, side, pieces), users: 0, since: 0 };
    shelf.set(key, entry);
  }
  entry.users += 1;
  const held = entry;
  let back = false;
  const giveBack = () => {
    if (back) return;
    back = true;
    held.users -= 1;
    held.since = performance.now();
    const idle = [...shelf].filter(([, { users }]) => !users);
    // Unfinished ones are of no use to anybody.
    const kept = idle.filter(([, { bake }]) => bake.done).sort(([, a], [, b]) => b.since - a.since);
    for (const [name, { bake }] of idle) {
      if (kept.slice(0, SHELF).some(([other]) => other === name)) continue;
      shelf.delete(name);
      bake.dispose();
    }
  };
  return { bake: held.bake, giveBack };
}

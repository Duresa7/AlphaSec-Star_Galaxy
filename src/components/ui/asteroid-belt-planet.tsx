// Adapted from the "asteroid-belt-planet" component on 21st.dev.
import * as React from 'react';
import * as THREE from 'three';

/**
 * Asteroid Belt Planet — a pale, cratered planet with a dense, tilted belt of
 * tumbling rocks and dust revolving around it, printed in a monochrome
 * stipple. Built as a hero visual.
 *
 * Real 3D in one three.js scene:
 * - Thousands of irregular rocks (displaced, chipped icospheres, never
 *   spheres) orbit in the vertex shader. Inner rocks orbit faster (Kepler), and
 *   each rock tumbles on its own axis.
 * - One depth buffer sorts the belt in front of and behind the planet.
 * - The planet's craters are baked once into a height map on the GPU and lit
 *   per pixel. The belt casts a shadow band on the planet, and the planet
 *   shadows the rocks behind it.
 * - A post pass prints the frame as a dither or halftone stipple, or leaves it
 *   smooth.
 *
 * Move the pointer for a slight camera tilt. Pauses off-screen and in hidden
 * tabs. Honours prefers-reduced-motion with one still frame.
 */

type Hex = string;

export type StippleMode = 'dither' | 'halftone' | 'none';

/** "cratered" is a grey moon; "canyons" is a desert world of mesas, cliffs and winding canyons. */
export type PlanetSurface = 'cratered' | 'canyons';

/** A dark lane in the belt: [where, as a fraction across the belt; width; depth, 0..1]. */
export type BeltGap = [number, number, number];

export type BeltPlanetParams = {
  // ---- palette ------------------------------------------------------------
  /** The light colour: lit rock, dust and stars. */
  ink: Hex;
  /** Deep space. */
  background: Hex;

  // ---- framing --------------------------------------------------------------
  /** Where the planet sits, as fractions of the box: [x, y] from top-left. */
  center: [number, number];
  /** Belt diameter as a fraction of the box's shorter side. */
  size: number;

  // ---- planet ----------------------------------------------------------------
  /** What the ground looks like. */
  surface: PlanetSurface;
  /** Crater count. 0 is a smooth ball, 2 is saturated. */
  craters: number;
  /** Depth of the crater relief in the lighting. */
  relief: number;
  /** Dark plains (maria). 0 is a uniform grey, 1 is heavily mottled. */
  maria: number;
  /** Planet spin, as a multiplier. */
  spin: number;
  /** Where the light comes from on screen, degrees: 0 right, 90 up, 135 upper-left. */
  lightAngle: number;
  /** How far the light sits in front of the scene: 0 is side-lit with a deep terminator, 1 is nearly full. */
  lightFront: number;
  /** Hazy glow along the planet's sunlit edge. 0 is airless. */
  atmosphere: number;

  // ---- belt ------------------------------------------------------------------
  /** Inner edge of the belt, in planet radii. */
  beltInner: number;
  /** Outer edge of the belt, in planet radii. */
  beltOuter: number;
  /** Vertical scatter of the belt, in planet radii. */
  thickness: number;
  /** How far the belt opens toward the viewer, degrees. */
  tilt: number;
  /** Counter-clockwise roll of the belt on screen, degrees. */
  roll: number;
  /** Number of rocks. */
  rocks: number;
  /** Multiplier on every rock's size. */
  rockSize: number;
  /** Dust grains, as a multiplier on the default count. */
  dust: number;
  /** The diffuse haze along the belt. */
  haze: number;
  /** How strongly the belt shadows the planet. */
  beltShadow: number;
  /** Dark lanes across the belt, at most six. */
  gaps: BeltGap[];
  /** Fine banding into many thin ringlets. 0 is a smooth belt, 1 is strongly banded. */
  ringlets: number;

  // ---- motion ----------------------------------------------------------------
  /** Global time scale. 0 freezes the orbit. */
  speed: number;

  // ---- print -----------------------------------------------------------------
  /** Stipple treatment. "none" is a smooth monochrome render. */
  stipple: StippleMode;
  /** Dither grain or halftone pitch, in CSS pixels. */
  stippleSize: number;
  /** Tone levels in the dither. 2 is pure one-bit. */
  levels: number;
  /** Star field density. */
  stars: number;
  /** Speckle in the black, and grain in the smooth mode. */
  grain: number;
  /** Overall exposure. */
  exposure: number;
  /** Seed for the rocks and the planet surface. */
  seed: number;
};

export type AsteroidBeltPlanetProps = {
  /**
   * Explicit height: a number in px, or any CSS length. The canvas fills this
   * box, so it must be definite. "100%" only works if every ancestor also has
   * a height, which an installed page usually does not.
   */
  height?: number | string;
  /** Any subset of the parameters, layered over the defaults. */
  params?: Partial<BeltPlanetParams>;
  /**
   * Pointer play: the camera tilts toward the pointer; grab a rock to drag and
   * throw it; drag empty space to fling the belt round and tip it open.
   */
  interactive?: boolean;
  /**
   * Text inside `children` marked `data-shatter` breaks when a thrown rock hits
   * it. Its glyphs become grains and small rocks that drift back into the belt.
   */
  shatter?: boolean;
  /** Milliseconds before shattered text fades back in. 0 keeps it gone. */
  reform?: number;
  /** Freeze the scene at this time in seconds (for stills and captures). */
  time?: number;
  /** Drawing-buffer scale on top of devicePixelRatio. The piece lowers it by itself if frames run long. */
  renderScale?: number;
  /** Content laid over the scene, such as a headline. */
  children?: React.ReactNode;
  className?: string;
  'aria-label'?: string;
};

const BELT_PLANET_DEFAULTS: BeltPlanetParams = {
  ink: '#f2f0ea',
  background: '#000000',

  center: [0.66, 0.47],
  size: 0.94,

  surface: 'cratered',
  craters: 1,
  relief: 1,
  maria: 0.6,
  spin: 1,
  lightAngle: 140,
  lightFront: 0.22,
  atmosphere: 0,

  beltInner: 1.22,
  beltOuter: 2.45,
  thickness: 0.13,
  tilt: 22,
  roll: 30,
  rocks: 5200,
  rockSize: 1,
  dust: 1,
  haze: 1,
  beltShadow: 0.85,
  gaps: [
    [0.38, 0.035, 0.45],
    [0.63, 0.02, 0.3],
  ],
  ringlets: 0,

  speed: 1,

  stipple: 'dither',
  stippleSize: 1,
  levels: 4,
  stars: 1,
  grain: 1,
  exposure: 1,
  seed: 7,
};

// #region logic
/** "#rgb" / "#rrggbb" → [r, g, b] in 0..1. Anything unparseable is black. */
function hexToRgb(hex: string): [number, number, number] {
  let h = String(hex).trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.replace(/./g, (c) => c + c);
  if (!/^[0-9a-f]{6}$/i.test(h)) return [0, 0, 0];
  const n = parseInt(h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Frame-rate independent ease toward a target; never overshoots. */
function approach(current: number, target: number, dt: number, rate: number) {
  const k = 1 - Math.exp(-Math.max(dt, 0) * rate);
  return current + (target - current) * k;
}

/** Pointer inside a rect → tilt in -1..1 on both axes, y up. */
function pointerToParallax(
  x: number,
  y: number,
  rect: { left: number; top: number; width: number; height: number },
): [number, number] {
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  const w = Math.max(rect.width, 1);
  const h = Math.max(rect.height, 1);
  return [clamp(((x - rect.left) / w) * 2 - 1), clamp(1 - ((y - rect.top) / h) * 2)];
}

/** The slow drift that stands in for a pointer when nobody is touching it. */
function idleDrift(t: number): [number, number] {
  return [
    0.35 * Math.sin(t * 0.11) + 0.12 * Math.sin(t * 0.27 + 1.7),
    0.25 * Math.sin(t * 0.15 + 0.6),
  ];
}

/** Seeded PRNG (mulberry32), so a seed always builds the same belt. */
function rng(seed: number) {
  let a = Math.floor(seed * 9973 + 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Orbital rate constant: rad/s at radius r is ORBIT_K * r^-1.5 (Kepler), so the inside laps the outside. */
const ORBIT_K = 0.24;

const MAX_GAPS = 6;
const RINGLET_FREQ = 34;

function smoothstep(a: number, b: number, x: number) {
  const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
}

function hash11(n: number) {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

/** 0 or 1 in bands across the belt, from smoothed 1D noise: where the ringlets thin out. */
function ringletBand(t: number) {
  const x = t * RINGLET_FREQ;
  const i = Math.floor(x);
  const f = x - i;
  const n = hash11(i) + (hash11(i + 1) - hash11(i)) * f * f * (3 - 2 * f);
  return smoothstep(0.45, 0.62, n);
}

/** Radial density of the belt, 0..1: soft edges, dark gaps and ringlets. The shader uses the same curve. */
function beltDensity(r: number, p: BeltPlanetParams) {
  const t = (r - p.beltInner) / Math.max(p.beltOuter - p.beltInner, 1e-3);
  if (t < 0 || t > 1) return 0;
  let e = smoothstep(0, 0.12, t) * (1 - smoothstep(0.72, 1, t));
  for (const [at, width, depth] of p.gaps) e *= 1 - depth * Math.exp(-(((t - at) / width) ** 2));
  return e * (1 - p.ringlets * ringletBand(t));
}

/** Truncated power law: many small rocks, a handful of big ones. u in [0, 1). */
function rockSize(u: number, min = 0.006, max = 0.13, slope = 1.55) {
  const k = 1 - Math.pow(max / min, -slope);
  return min * Math.pow(1 - u * k, -1 / slope);
}

/** Camera distance so the belt's diameter spans `size` of the shorter side. */
function cameraDistance(
  width: number,
  height: number,
  size: number,
  outer: number,
  fovDeg: number,
) {
  const w = Math.max(width, 1);
  const h = Math.max(height, 1);
  const tan = Math.tan((fovDeg * Math.PI) / 360);
  return (outer * h) / (tan * Math.max(size, 0.05) * Math.min(w, h));
}

/** Where the planet lands: portrait boxes pull it to the middle, and the belt never leaves the box sideways. */
function frameCenter(
  center: [number, number],
  width: number,
  height: number,
  size: number,
): [number, number] {
  const w = Math.max(width, 1);
  const h = Math.max(height, 1);
  const aspect = w / h;
  const pull = Math.max(0, Math.min(1, (aspect - 0.75) / 0.6));
  let x = 0.5 + (center[0] - 0.5) * pull;
  const half = (size * Math.min(w, h) * 0.5) / w;
  if (half < 0.5) x = Math.max(half, Math.min(1 - half, x));
  else x = 0.5;
  return [x, center[1]];
}

/** One pointer-drag step: px moved → [fling, tiltOffset]. Fling is extra orbit seconds per second. */
const FLING_MAX = 60;
const TILT_SWING = 16;
function dragStep(dx: number, dy: number, fling: number, tiltOffset: number): [number, number] {
  const f = Number.isFinite(dx) ? fling + dx * 0.35 : fling;
  const t = Number.isFinite(dy) ? tiltOffset + dy * 0.09 : tiltOffset;
  return [
    Math.max(-FLING_MAX, Math.min(FLING_MAX, f)),
    Math.max(-TILT_SWING, Math.min(TILT_SWING, t)),
  ];
}

const STIPPLES: StippleMode[] = ['dither', 'halftone', 'none'];
const SURFACES: PlanetSurface[] = ['cratered', 'canyons'];

/** Keep every numeric parameter in a range the shaders are tuned for. */
function sanitize(p: BeltPlanetParams): BeltPlanetParams {
  const c = (v: number, lo: number, hi: number, d: number) =>
    Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d;
  const D = BELT_PLANET_DEFAULTS;
  const inner = c(p.beltInner, 1.05, 4, D.beltInner);
  return {
    ...p,
    center: [c(p.center?.[0], -0.5, 1.5, D.center[0]), c(p.center?.[1], -0.5, 1.5, D.center[1])],
    size: c(p.size, 0.2, 2, D.size),
    surface: SURFACES.includes(p.surface) ? p.surface : D.surface,
    craters: c(p.craters, 0, 2, D.craters),
    relief: c(p.relief, 0, 3, D.relief),
    maria: c(p.maria, 0, 1, D.maria),
    spin: c(p.spin, -10, 10, D.spin),
    lightAngle: c(p.lightAngle, -360, 360, D.lightAngle),
    lightFront: c(p.lightFront, 0, 2, D.lightFront),
    atmosphere: c(p.atmosphere, 0, 3, D.atmosphere),
    beltInner: inner,
    beltOuter: c(p.beltOuter, inner + 0.2, 6, Math.max(D.beltOuter, inner + 0.2)),
    thickness: c(p.thickness, 0, 0.6, D.thickness),
    tilt: c(p.tilt, 2, 80, D.tilt),
    roll: c(p.roll, -180, 180, D.roll),
    rocks: Math.round(c(p.rocks, 0, 20000, D.rocks)),
    rockSize: c(p.rockSize, 0.2, 3, D.rockSize),
    dust: c(p.dust, 0, 3, D.dust),
    haze: c(p.haze, 0, 3, D.haze),
    beltShadow: c(p.beltShadow, 0, 1, D.beltShadow),
    gaps: (Array.isArray(p.gaps) ? p.gaps : D.gaps)
      .slice(0, MAX_GAPS)
      .map(([at, width, depth]) => [
        c(at, 0, 1, 0.5),
        c(width, 0.002, 0.5, 0.02),
        c(depth, 0, 1, 0),
      ]),
    ringlets: c(p.ringlets, 0, 1, D.ringlets),
    speed: c(p.speed, 0, 20, D.speed),
    stipple: STIPPLES.includes(p.stipple) ? p.stipple : D.stipple,
    stippleSize: c(p.stippleSize, 1, 12, D.stippleSize),
    levels: Math.round(c(p.levels, 2, 8, D.levels)),
    stars: c(p.stars, 0, 4, D.stars),
    grain: c(p.grain, 0, 3, D.grain),
    exposure: c(p.exposure, 0.1, 5, D.exposure),
    seed: c(p.seed, 0, 1e6, D.seed),
  };
}
// #endregion

// ---------------------------------------------------------------------------
// Rock geometry: an indexed icosphere, displaced by seeded noise and chipped
// by random planes, so every base shape is an irregular rock.

function icosphere(detail: number) {
  const t = (1 + Math.sqrt(5)) / 2;
  const verts: number[][] = [
    [-1, t, 0],
    [1, t, 0],
    [-1, -t, 0],
    [1, -t, 0],
    [0, -1, t],
    [0, 1, t],
    [0, -1, -t],
    [0, 1, -t],
    [t, 0, -1],
    [t, 0, 1],
    [-t, 0, -1],
    [-t, 0, 1],
  ].map(([x, y, z]) => {
    const l = Math.hypot(x, y, z);
    return [x / l, y / l, z / l];
  });
  let faces = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];
  for (let d = 0; d < detail; d++) {
    const cache = new Map<string, number>();
    const mid = (a: number, b: number) => {
      const key = a < b ? a + '_' + b : b + '_' + a;
      const hit = cache.get(key);
      if (hit !== undefined) return hit;
      const [x, y, z] = [0, 1, 2].map((i) => (verts[a][i] + verts[b][i]) / 2);
      const l = Math.hypot(x, y, z);
      verts.push([x / l, y / l, z / l]);
      cache.set(key, verts.length - 1);
      return verts.length - 1;
    };
    const next: number[][] = [];
    for (const [a, b, c] of faces) {
      const ab = mid(a, b);
      const bc = mid(b, c);
      const ca = mid(c, a);
      next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = next;
  }
  return { verts, faces };
}

function valueNoise3(seed: number) {
  const h = (x: number, y: number, z: number) => {
    let n = (x * 374761393 + y * 668265263 + z * 1274126177 + seed * 69069) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const s = (u: number) => u * u * (3 - 2 * u);
  return (x: number, y: number, z: number) => {
    const X = Math.floor(x),
      Y = Math.floor(y),
      Z = Math.floor(z);
    const u = s(x - X),
      v = s(y - Y),
      w = s(z - Z);
    const l = (a: number, b: number, k: number) => a + (b - a) * k;
    return l(
      l(l(h(X, Y, Z), h(X + 1, Y, Z), u), l(h(X, Y + 1, Z), h(X + 1, Y + 1, Z), u), v),
      l(
        l(h(X, Y, Z + 1), h(X + 1, Y, Z + 1), u),
        l(h(X, Y + 1, Z + 1), h(X + 1, Y + 1, Z + 1), u),
        v,
      ),
      w,
    );
  };
}

function rockGeometry(detail: number, shapeSeed: number) {
  const { verts, faces } = icosphere(detail);
  const noise = valueNoise3(shapeSeed * 131 + 17);
  const rand = rng(shapeSeed * 7.31 + 3);
  const planes: [number, number, number, number][] = [];
  const chips = 4 + Math.floor(rand() * 4);
  for (let i = 0; i < chips; i++) {
    const z = rand() * 2 - 1;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    planes.push([r * Math.cos(a), r * Math.sin(a), z, 0.62 + rand() * 0.28]);
  }
  const pos = new Float32Array(verts.length * 3);
  verts.forEach(([x, y, z], i) => {
    const f = (k: number, o: number) => noise(x * k + o, y * k + o * 1.7, z * k - o);
    const d = 1 + 0.42 * (f(1.1, 3) - 0.5) + 0.2 * (f(2.6, 9) - 0.5) + 0.08 * (f(6, 21) - 0.5);
    let px = x * d,
      py = y * d,
      pz = z * d;
    for (const [nx, ny, nz, off] of planes) {
      const s = px * nx + py * ny + pz * nz;
      if (s > off) {
        const k = (s - off) * 0.92;
        px -= nx * k;
        py -= ny * k;
        pz -= nz * k;
      }
    }
    pos[i * 3] = px;
    pos[i * 3 + 1] = py;
    pos[i * 3 + 2] = pz;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(faces.flat());
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------
// Shaders. Every number is in planet radii; the planet sits at the origin.

const COMMON = /* glsl */ `
uniform vec3 uLight;
uniform float uIn;
uniform float uOut;
uniform vec3 uGaps[${MAX_GAPS}];
uniform float uRinglets;
float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float a = mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), u.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), u.x), u.y);
  float b = mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), u.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), u.x), u.y);
  return mix(a, b, u.z);
}
float hash11(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float ringletBand(float t) {
  float x = t * ${RINGLET_FREQ.toFixed(1)};
  float i = floor(x), f = fract(x);
  float n = mix(hash11(i), hash11(i + 1.0), f * f * (3.0 - 2.0 * f));
  return smoothstep(0.45, 0.62, n);
}
float beltDensity(float r) {
  float t = (r - uIn) / (uOut - uIn);
  if (t < 0.0 || t > 1.0) return 0.0;
  float e = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.72, 1.0, t));
  for (int i = 0; i < ${MAX_GAPS}; i++) {
    float k = (t - uGaps[i].x) / max(uGaps[i].y, 1e-4);
    e *= 1.0 - uGaps[i].z * exp(-k * k);
  }
  return e * (1.0 - uRinglets * ringletBand(t));
}
// 1 in sunlight, 0 in the planet's shadow (soft at the edge).
float planetShadow(vec3 p) {
  float b = dot(p, uLight);
  if (b > 0.0) return 1.0;
  float d = sqrt(max(dot(p, p) - b * b, 0.0));
  return smoothstep(0.96, 1.04, d);
}
`;

const ROCK_VERT = /* glsl */ `
attribute vec4 aOrbit;
attribute vec4 aSpin;
attribute vec4 aShape;
uniform float uTime;
uniform float uOmega;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
varying float vTone;
varying float vSize;
mat3 axisAngle(vec3 a, float t) {
  float c = cos(t), s = sin(t), k = 1.0 - c;
  return mat3(
    c + a.x * a.x * k, a.y * a.x * k + a.z * s, a.z * a.x * k - a.y * s,
    a.x * a.y * k - a.z * s, c + a.y * a.y * k, a.z * a.y * k + a.x * s,
    a.x * a.z * k + a.y * s, a.y * a.z * k - a.x * s, c + a.z * a.z * k);
}
void main() {
  float r = aOrbit.x;
  float ang = aOrbit.y + uTime * uOmega * pow(r, -1.5);
  vec3 c = vec3(cos(ang) * r, aOrbit.z, -sin(ang) * r);
  mat3 R = axisAngle(normalize(aSpin.xyz), aSpin.w * uTime + aOrbit.y * 7.0);
  vec3 lp = R * (position * aShape.xyz) * aOrbit.w;
  vec3 ln = normalize(R * (normal / aShape.xyz));
  vec4 world = modelMatrix * vec4(c + lp, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * ln);
  vLocal = position * aShape.xyz * 2.2 + aOrbit.y * 13.0;
  vTone = aShape.w;
  vSize = aOrbit.w;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const ROCK_FRAG = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
varying float vTone;
varying float vSize;
void main() {
  vec3 n = normalize(vNormal);
  // Grit: a bump from object-space noise, applied without tangents.
  float h = (noise3(vLocal * 3.0) * 0.6 + noise3(vLocal * 8.0) * 0.4) * vSize * 0.14;
  vec3 dpx = dFdx(vWorld), dpy = dFdy(vWorld);
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  n = normalize(abs(det) * n - grad);
  float ndl = dot(n, uLight);
  float sun = planetShadow(vWorld);
  float lit = max(ndl, 0.0) * sun;
  // Planetshine: the lit planet throws a little light back onto the rocks.
  vec3 toPlanet = normalize(-vWorld);
  float shine = max(dot(n, toPlanet), 0.0) * max(dot(-toPlanet, uLight), 0.0) * 0.06;
  float lum = vTone * (1.7 * lit + 0.02 + shine);
  gl_FragColor = vec4(vec3(lum), 1.0);
}
`;

const PLANET_VERT = /* glsl */ `
varying vec3 vObj;
varying vec3 vWorld;
void main() {
  vObj = position;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const PLANET_FRAG = /* glsl */ `
uniform sampler2D uSurf;
uniform vec3 uBeltN;
uniform float uRelief;
uniform float uBeltShadow;
uniform float uAtmos;
uniform mat3 uRot;
varying vec3 vObj;
varying vec3 vWorld;
const float PI = 3.14159265;
vec4 surf(vec3 d) {
  vec2 uv = vec2(atan(d.z, d.x) / (2.0 * PI) + 0.5, asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5);
  return texture2D(uSurf, uv);
}
void main() {
  vec3 d = normalize(vObj);
  vec3 a = abs(d.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 t1 = normalize(cross(a, d));
  vec3 t2 = cross(d, t1);
  float e = 0.0024;
  vec4 s0 = surf(d);
  float h1 = surf(normalize(d + t1 * e)).r;
  float h2 = surf(normalize(d + t2 * e)).r;
  vec3 g = ((h1 - s0.r) * t1 + (h2 - s0.r) * t2) / e;
  mat3 M = uRot;
  vec3 n = normalize(M * normalize(d - uRelief * g));
  vec3 ng = normalize(M * d);
  vec3 V = normalize(cameraPosition - vWorld);
  float cosi = max(dot(n, uLight), 0.0);
  float cosg = dot(ng, uLight);
  // The geometric terminator wins, so relief never lights the night side.
  cosi *= smoothstep(-0.06, 0.16, cosg);
  float coso = max(dot(ng, V), 0.0);
  float ls = 2.0 * cosi / (cosi + coso + 0.05);
  float lit = mix(cosi, 0.5 * ls, 0.3);
  // Shadow band: where the ray to the light crosses the belt plane.
  float shade = 1.0;
  float den = dot(uLight, uBeltN);
  if (abs(den) > 1e-3) {
    float t = -dot(vWorld, uBeltN) / den;
    if (t > 0.0) {
      vec3 q = vWorld + uLight * t;
      float rr = length(q);
      float grit = 0.55 + 0.45 * noise3(q * 9.0);
      shade = 1.0 - uBeltShadow * beltDensity(rr) * grit;
    }
  }
  float albedo = s0.g;
  // Atmosphere: haze thickens toward the limb, lit only on the day side.
  float rim = pow(1.0 - coso, 3.0) * smoothstep(-0.25, 0.35, cosg);
  float lum = albedo * (1.45 * lit * shade + 0.012) + uAtmos * 0.32 * rim * shade;
  gl_FragColor = vec4(vec3(lum), 1.0);
}
`;

// The haze past the limb: a slightly larger shell, seen from inside, that
// glows where the view grazes it on the sunlit side.
const HALO_FRAG = /* glsl */ `
uniform float uAtmos;
varying vec3 vObj;
varying vec3 vWorld;
void main() {
  vec3 n = normalize(vWorld);
  vec3 V = normalize(cameraPosition - vWorld);
  float graze = clamp(dot(n, -V), 0.0, 1.0);
  float glow = pow(smoothstep(0.0, 0.34, graze), 3.0) * smoothstep(-0.3, 0.45, dot(n, uLight));
  gl_FragColor = vec4(vec3(uAtmos * 0.13 * glow), 1.0);
}
`;

// Baked once: height (r) and albedo (g) over an equirectangular map.
const BAKE_FRAG = /* glsl */ `
uniform vec2 uSize;
uniform float uSeed;
uniform float uCraters;
uniform float uMaria;
const float PI = 3.14159265;
vec4 hash43(vec3 p) {
  vec4 p4 = fract(vec4(p.xyzx) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p4 += dot(p4, p4.wzxy + 33.33);
  return fract((p4.xxyz + p4.yzzw) * p4.zywx);
}
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
float craterLayer(vec3 p, float scale, float dens, float seed) {
  vec3 g = p * scale + seed;
  vec3 i = floor(g), f = g - i;
  float h = 0.0;
  for (int z = -1; z <= 1; z++)
  for (int y = -1; y <= 1; y++)
  for (int x = -1; x <= 1; x++) {
    vec3 o = vec3(float(x), float(y), float(z));
    vec4 rnd = hash43(i + o + seed * 1.37);
    if (rnd.w > dens) continue;
    float rad = 0.16 + 0.3 * fract(rnd.w * 91.7 + rnd.x * 3.1);
    vec3 c = o + 0.15 + rnd.xyz * 0.7;
    float q = length(f - c) / rad;
    if (q > 1.9) continue;
    float cav = q * q - 1.0;
    float rimX = min(q - 1.75, 0.0);
    float age = fract(rnd.x * 17.3 + rnd.y * 5.1);
    float rim = (0.18 + 0.3 * age) * rimX * rimX;
    float s = smax(cav, -0.3 - 0.2 * age, 0.3);
    s = smin(s, rim, 0.32);
    h += s * rad * (0.35 + 0.65 * age);
  }
  return h / scale;
}
float fbm(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * noise3(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return s;
}
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  float lon = (uv.x - 0.5) * 2.0 * PI;
  float lat = (uv.y - 0.5) * PI;
  vec3 d = vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon));
  vec3 p = d + uSeed * 0.731;
#ifdef CANYONS
  // Mesas and canyons: warped terrain stepped into flat-topped terraces,
  // cut by winding channels, with a scatter of impact craters.
  vec3 w = p + 0.45 * vec3(fbm(p * 1.7 + 1.3), fbm(p * 1.7 + 5.1), fbm(p * 1.7 + 9.7));
  float base = fbm(w * 2.2);
  float x = base * 6.0;
  float terrace = (floor(x) + smoothstep(0.62, 0.9, fract(x))) / 6.0;
  float chan = 1.0 - abs(fbm(w * 3.4 + 4.0) * 2.0 - 1.0);
  float canyon = smoothstep(0.84, 0.97, chan);
  float k = uCraters;
  float cr = craterLayer(d, 6.0, 0.22 * k, uSeed + 7.0)
           + craterLayer(d, 13.0, 0.3 * k, uSeed + 13.0)
           + craterLayer(d, 29.0, 0.35 * k, uSeed + 29.0) * 0.9;
  float h = terrace * 0.12 - canyon * 0.035 + (fbm(p * 20.0) - 0.5) * 0.008 + cr * 0.35;
  // Rock strata banded by height, and wind streaks across the lowlands.
  float strata = 0.5 + 0.5 * sin(base * 70.0);
  float streak = fbm(vec3(p.x * 2.0, p.y * 16.0, p.z * 2.0));
  float albedo = 0.6 + 0.22 * terrace - 0.3 * canyon + 0.08 * strata
               + 0.12 * (1.0 - terrace) * (streak - 0.5) + 0.06 * (fbm(p * 9.0) - 0.5)
               + 0.6 * clamp(-cr, 0.0, 0.05);
#else
  float mare = smoothstep(0.47, 0.6, fbm(p * 1.4 + 3.0)) * uMaria;
  float ridge = 1.0 - abs(fbm(p * 2.2 + 7.0) * 2.0 - 1.0);
  float terrain = (fbm(p * 4.0) - 0.5) * 0.07 + ridge * ridge * 0.035 + (fbm(p * 16.0) - 0.5) * 0.012;
  float k = uCraters;
  float cr = craterLayer(d, 2.6, 0.22 * k, uSeed) * 1.3
           + craterLayer(d, 6.0, 0.36 * k, uSeed + 7.0)
           + craterLayer(d, 13.0, 0.45 * k, uSeed + 13.0)
           + craterLayer(d, 29.0, 0.5 * k, uSeed + 29.0) * 0.9;
  float h = terrain * (1.0 - 0.7 * mare) + cr * (1.0 - 0.45 * mare) * 0.5;
  float albedo = 0.86 - 0.32 * mare + 0.1 * (fbm(p * 9.0) - 0.5) + 0.6 * clamp(-cr, 0.0, 0.05);
#endif
  gl_FragColor = vec4(h, clamp(albedo, 0.2, 1.0), 0.0, 1.0);
}
`;

const DUST_VERT = /* glsl */ `
attribute vec4 aOrbit;
attribute float aTone;
uniform float uTime;
uniform float uOmega;
uniform float uPx;
varying float vLum;
void main() {
  float r = aOrbit.x;
  float ang = aOrbit.y + uTime * uOmega * pow(r, -1.5);
  vec4 world = modelMatrix * vec4(cos(ang) * r, aOrbit.z, -sin(ang) * r, 1.0);
  vec4 mv = viewMatrix * world;
  float px = aOrbit.w * uPx / -mv.z;
  // Sub-pixel grains fade by area instead of fattening to one pixel.
  vLum = aTone * planetShadow(world.xyz) * min(px * px, 1.0);
  gl_PointSize = max(px, 1.0);
  gl_Position = projectionMatrix * mv;
}
`;

const DUST_FRAG = /* glsl */ `
varying float vLum;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.2, length(c));
  gl_FragColor = vec4(vec3(vLum * a), 1.0);
}
`;

const HAZE_VERT = /* glsl */ `
varying vec3 vLocal;
varying vec3 vWorld;
void main() {
  vLocal = position;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const HAZE_FRAG = /* glsl */ `
uniform float uTime;
uniform float uOmega;
uniform float uHaze;
uniform float uLayer;
varying vec3 vLocal;
varying vec3 vWorld;
void main() {
  float r = length(vLocal.xz);
  float ang = atan(-vLocal.z, vLocal.x) - uTime * uOmega * 0.3;
  vec3 q = vec3(cos(ang) * r, sin(ang) * r, uLayer) * 2.2;
  float n = noise3(q) * 0.6 + noise3(q * 2.7 + 5.0) * 0.4;
  float d = beltDensity(r) * smoothstep(0.22, 0.85, n);
  float lum = d * uHaze * 0.13 * (0.12 + 0.88 * planetShadow(vWorld));
  gl_FragColor = vec4(vec3(lum), 1.0);
}
`;

// A rock lifted out of the belt, or a chunk of shattered text: same look as
// the belt rocks, but placed by an instance matrix the CPU writes.
const DEBRIS_VERT = /* glsl */ `
attribute vec4 aShape;
attribute vec2 aPh;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
varying float vTone;
varying float vSize;
void main() {
  mat4 M = modelMatrix * instanceMatrix;
  vec4 world = M * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(transpose(inverse(mat3(M))) * normal);
  vLocal = position * aShape.xyz * 2.2 + aPh.x * 13.0;
  vTone = aShape.w;
  vSize = aPh.y;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

// Loose grains in world space (shattered text on its way back to the belt).
const SHARD_VERT = /* glsl */ `
attribute float aSize;
attribute float aTone;
uniform float uPx;
varying float vLum;
void main() {
  vec4 mv = viewMatrix * vec4(position, 1.0);
  float px = aSize * uPx / -mv.z;
  vLum = aTone * planetShadow(position) * min(px * px, 1.0) * 1.3;
  gl_PointSize = max(px, 1.0);
  gl_Position = projectionMatrix * mv;
}
`;

const STAR_VERT = /* glsl */ `
attribute vec2 aStar;
uniform float uDpr;
varying float vLum;
void main() {
  vLum = aStar.y;
  gl_PointSize = aStar.x * uDpr;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const STAR_FRAG = /* glsl */ `
varying float vLum;
void main() {
  float a = smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5));
  gl_FragColor = vec4(vec3(vLum * a), 1.0);
}
`;

const POST_VERT = /* glsl */ `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const POST_FRAG = /* glsl */ `
uniform sampler2D uScene;
uniform vec2 uRes;
uniform float uCell;
uniform float uMode;
uniform float uLevels;
uniform float uExposure;
uniform float uGrain;
uniform vec3 uInk;
uniform vec3 uBg;
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float tone(vec2 uv) {
  float x = texture2D(uScene, uv).r;
  float l = 1.0 - exp(-x * uExposure * 2.6);
  return pow(clamp(l, 0.0, 1.0), 1.2);
}
void main() {
  vec2 fc = gl_FragCoord.xy;
  float v;
  if (uMode < 0.5) {
    // Dither: one tone per grain cell, thresholded against blue-ish noise.
    vec2 cell = floor(fc / uCell);
    float L = tone((cell + 0.5) * uCell / uRes);
    L += uGrain * 0.012 * step(0.985, hash12(cell + 3.1));
    float thr = mix(ign(cell), hash12(cell), 0.45);
    float n = uLevels - 1.0;
    v = clamp(floor(L * n + thr) / n, 0.0, 1.0);
  } else if (uMode < 1.5) {
    // Halftone: a 45-degree dot screen, dot area follows the tone.
    float p = uCell * 2.4;
    mat2 R = mat2(0.7071, 0.7071, -0.7071, 0.7071);
    vec2 g = R * fc / p;
    vec2 id = floor(g) + 0.5;
    vec2 ctr = transpose(R) * (id * p);
    float L = tone(ctr / uRes);
    float rad = sqrt(L) * 0.72;
    float dist = length(g - id);
    float aa = 0.7 / p;
    v = smoothstep(rad + aa, rad - aa, dist);
  } else {
    float L = tone(fc / uRes);
    v = clamp(L + uGrain * 0.03 * (hash12(fc) - 0.5), 0.0, 1.0);
  }
  gl_FragColor = vec4(mix(uBg, uInk, v), 1.0);
}
`;

const INTERACTIVE = 'a,button,input,textarea,select,label,summary,[role=button],[contenteditable]';

/**
 * The inked pixels of an element's text, as CSS points relative to `origin`.
 * Each character is drawn into an offscreen canvas at its own layout box, so
 * letter-spacing, wrapping and mixed fonts all come out where they are.
 */
function glyphPoints(el: HTMLElement, origin: { left: number; top: number }, budget: number) {
  const box = el.getBoundingClientRect();
  const W = Math.ceil(box.width) + 4;
  const H = Math.ceil(box.height) + 4;
  const out: number[] = [];
  if (W < 3 || H < 3) return out;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return out;
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n.textContent || '';
    const host = n.parentElement;
    if (!host) continue;
    const cs = getComputedStyle(host);
    g.font = cs.font || cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    for (let i = 0; i < text.length; i++) {
      if (!text[i].trim()) continue;
      range.setStart(n, i);
      range.setEnd(n, i + 1);
      const b = range.getBoundingClientRect();
      if (!b.width) continue;
      g.fillText(text[i], b.left - box.left + b.width / 2 + 2, b.top - box.top + b.height / 2 + 2);
    }
  }
  const d = g.getImageData(0, 0, W, H).data;
  let ink = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 110) ink++;
  const stepPx = Math.max(1.5, Math.sqrt(ink / budget));
  for (let y = 0; y < H; y += stepPx) {
    for (let x = 0; x < W; x += stepPx) {
      const jx = x + Math.random() * stepPx * 0.8;
      const jy = y + Math.random() * stepPx * 0.8;
      if (
        d[(Math.min(H - 1, Math.floor(jy)) * W + Math.min(W - 1, Math.floor(jx))) * 4 + 3] > 110
      ) {
        out.push(box.left - origin.left + jx - 2, box.top - origin.top + jy - 2);
      }
    }
  }
  return out;
}
const FOV = 28;
const BAKE_W = 1536;
const BAKE_H = 768;

// What the scene needs rebuilt when it changes (everything else is a uniform).
function buildKey(p: BeltPlanetParams) {
  return [
    p.seed,
    p.rocks,
    p.rockSize,
    p.dust,
    p.beltInner,
    p.beltOuter,
    p.thickness,
    p.stars,
    p.craters,
    p.maria,
    p.surface,
    JSON.stringify(p.gaps),
    p.ringlets,
  ].join('|');
}

type Scene = {
  render: (o: {
    time: number;
    width: number;
    height: number;
    dpr: number;
    par: [number, number];
    quality: number;
    tiltOffset: number;
  }) => void;
  dispose: () => void;
  /** Lift the rock under a CSS point out of the belt. False if there is none. */
  grab: (x: number, y: number, w: number, h: number) => boolean;
  /** Move the held rock to a CSS point. */
  drag: (x: number, y: number, w: number, h: number, dt: number) => void;
  /** Let go: the rock keeps the throw's velocity, steered into the planet if aimed at it. */
  release: (w: number, h: number) => void;
  /** Advance the loose rock, the regrowth and the shards. */
  step: (dt: number, w: number, h: number) => void;
  /** The loose rock as a circle in CSS px, for hit tests. */
  rockCircle: (w: number, h: number) => { x: number; y: number; r: number } | null;
  /** Break CSS points (sampled glyphs) into grains that drift back into the belt. */
  burstScreen: (pts: number[], hitX: number, hitY: number, w: number, h: number) => void;
};

function buildScene(
  renderer: THREE.WebGLRenderer,
  P: BeltPlanetParams,
  paramsRef: { current: BeltPlanetParams },
): Scene {
  const disposables: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(x: T) => {
    disposables.push(x);
    return x;
  };
  const rand = rng(P.seed);
  const gauss = () => {
    const u = Math.max(rand(), 1e-6);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
  };

  const shared = {
    uLight: { value: new THREE.Vector3(-0.6, 0.55, 0.6).normalize() },
    uIn: { value: P.beltInner },
    uOut: { value: P.beltOuter },
    uTime: { value: 0 },
    uOmega: { value: ORBIT_K },
    uGaps: {
      value: Array.from({ length: MAX_GAPS }, (_, i) =>
        new THREE.Vector3().fromArray(P.gaps[i] ?? [0, 1, 0]),
      ),
    },
    uRinglets: { value: P.ringlets },
  };
  const material = (
    vertexShader: string,
    fragmentShader: string,
    extra: Record<string, { value: unknown }>,
    opts: THREE.ShaderMaterialParameters = {},
  ) =>
    keep(
      new THREE.ShaderMaterial({
        uniforms: { ...shared, ...extra },
        vertexShader: COMMON + vertexShader,
        fragmentShader: COMMON + fragmentShader,
        ...opts,
      }),
    );

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 400);

  // ---- planet surface, baked once ------------------------------------------
  const bakeTarget = keep(
    new THREE.WebGLRenderTarget(BAKE_W, BAKE_H, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      generateMipmaps: false,
      depthBuffer: false,
    }),
  );
  const quadGeo = keep(new THREE.BufferGeometry());
  quadGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
  );
  const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  {
    const bakeMat = new THREE.ShaderMaterial({
      uniforms: {
        uSize: { value: new THREE.Vector2(BAKE_W, BAKE_H) },
        uSeed: { value: (P.seed % 97) * 1.618 },
        uCraters: { value: P.craters },
        uMaria: { value: P.maria },
        uIn: { value: 0 },
        uOut: { value: 1 },
        uLight: { value: new THREE.Vector3() },
      },
      defines: P.surface === 'canyons' ? { CANYONS: '' } : {},
      vertexShader: POST_VERT,
      fragmentShader: COMMON + BAKE_FRAG,
    });
    const bakeScene = new THREE.Scene();
    const tri = new THREE.Mesh(quadGeo, bakeMat);
    tri.frustumCulled = false;
    bakeScene.add(tri);
    renderer.setRenderTarget(bakeTarget);
    renderer.render(bakeScene, orthoCam);
    renderer.setRenderTarget(null);
    bakeMat.dispose();
  }

  const planetMat = material(PLANET_VERT, PLANET_FRAG, {
    uSurf: { value: bakeTarget.texture },
    uBeltN: { value: new THREE.Vector3(0, 1, 0) },
    uRelief: { value: P.relief },
    uBeltShadow: { value: P.beltShadow },
    uAtmos: { value: P.atmosphere },
    uRot: { value: new THREE.Matrix3() },
  });
  const planetGeo = keep(new THREE.SphereGeometry(1, 192, 128));
  const axis = new THREE.Group();
  axis.rotation.set(-0.25, 0, 0.38);
  const planet = new THREE.Mesh(planetGeo, planetMat);
  axis.add(planet);
  scene.add(axis);

  const haloMat = material(
    PLANET_VERT,
    HALO_FRAG,
    { uAtmos: { value: P.atmosphere } },
    {
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    },
  );
  scene.add(new THREE.Mesh(keep(new THREE.SphereGeometry(1.07, 96, 64)), haloMat));

  // ---- belt frame -------------------------------------------------------------
  const belt = new THREE.Group();
  scene.add(belt);

  // ---- rocks ------------------------------------------------------------------
  type Rock = { r: number; ph: number; y: number; s: number };
  const rocks: Rock[] = [];
  const clumps = Array.from({ length: 26 }, () => {
    let r = 0;
    for (let k = 0; k < 40; k++) {
      r = P.beltInner + rand() * (P.beltOuter - P.beltInner);
      if (rand() < beltDensity(r, P)) break;
    }
    return { r, ph: rand() * Math.PI * 2 };
  });
  for (let i = 0; i < P.rocks; i++) {
    let r = 0;
    let ph = rand() * Math.PI * 2;
    if (rand() < 0.3) {
      const c = clumps[Math.floor(rand() * clumps.length)];
      r = c.r + gauss() * 0.08;
      ph = c.ph + gauss() * 0.22;
    } else {
      for (let k = 0; k < 40; k++) {
        r = P.beltInner + rand() * (P.beltOuter - P.beltInner);
        if (rand() < beltDensity(r, P)) break;
      }
    }
    const t = (r - P.beltInner) / (P.beltOuter - P.beltInner);
    const s = rockSize(rand()) * P.rockSize;
    const y = gauss() * P.thickness * (0.55 + 0.8 * t) * (s > 0.05 ? 0.5 : 1);
    rocks.push({ r, ph, y, s });
  }
  const SHAPES = 6;
  const classes = [
    { detail: 1, test: (s: number) => s < 0.016 },
    { detail: 2, test: (s: number) => s >= 0.016 && s < 0.045 },
    { detail: 3, test: (s: number) => s >= 0.045 },
  ];
  const rockMat = material(ROCK_VERT, ROCK_FRAG, {});
  type Pick = {
    attr: THREE.InstancedBufferAttribute;
    i: number;
    r: number;
    ph: number;
    y: number;
    s: number;
    form: number[];
    spin: number[];
    base: THREE.BufferGeometry;
  };
  const pickables: Pick[] = [];
  const baseGeos: THREE.BufferGeometry[] = [];
  for (const cls of classes) {
    const members = rocks.filter((k) => cls.test(k.s));
    for (let shape = 0; shape < SHAPES; shape++) {
      const list = members.filter((_, i) => i % SHAPES === shape);
      if (!list.length) continue;
      const base = keep(rockGeometry(cls.detail, P.seed * 10 + shape));
      if (cls.detail === 1) baseGeos.push(base);
      const g = keep(new THREE.InstancedBufferGeometry());
      g.index = base.index;
      g.setAttribute('position', base.getAttribute('position'));
      g.setAttribute('normal', base.getAttribute('normal'));
      const orbit = new Float32Array(list.length * 4);
      const spin = new Float32Array(list.length * 4);
      const form = new Float32Array(list.length * 4);
      list.forEach((k, i) => {
        orbit.set([k.r, k.ph, k.y, k.s], i * 4);
        const z = rand() * 2 - 1;
        const a = rand() * Math.PI * 2;
        const q = Math.sqrt(1 - z * z);
        const rate = (0.15 + rand() * 0.9) * (k.s > 0.05 ? 0.35 : 1) * (rand() < 0.5 ? -1 : 1);
        spin.set([q * Math.cos(a), q * Math.sin(a), z, rate], i * 4);
        const flat = 0.55 + rand() * 0.45;
        form.set([1 + rand() * 0.6, flat, 0.75 + rand() * 0.35, 0.5 + rand() * 0.5], i * 4);
      });
      const orbitAttr = new THREE.InstancedBufferAttribute(orbit, 4);
      if (cls.detail > 1) {
        list.forEach((k, i) => {
          pickables.push({
            attr: orbitAttr,
            i,
            r: k.r,
            ph: k.ph,
            y: k.y,
            s: k.s,
            form: Array.from(form.subarray(i * 4, i * 4 + 4)),
            spin: Array.from(spin.subarray(i * 4, i * 4 + 4)),
            base,
          });
        });
      }
      g.setAttribute('aOrbit', orbitAttr);
      g.setAttribute('aSpin', new THREE.InstancedBufferAttribute(spin, 4));
      g.setAttribute('aShape', new THREE.InstancedBufferAttribute(form, 4));
      g.instanceCount = list.length;
      const mesh = new THREE.Mesh(g, rockMat);
      mesh.frustumCulled = false;
      belt.add(mesh);
    }
  }

  const pxU = { value: 500 };

  // ---- dust -------------------------------------------------------------------
  const dustCount = Math.round(42000 * P.dust);
  if (dustCount > 0) {
    const orbit = new Float32Array(dustCount * 4);
    const toneArr = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i++) {
      let r = 0;
      for (let k = 0; k < 40; k++) {
        r = P.beltInner * 0.97 + rand() * (P.beltOuter * 1.06 - P.beltInner * 0.97);
        if (rand() < Math.max(beltDensity(r, P), 0.04)) break;
      }
      const t = (r - P.beltInner) / (P.beltOuter - P.beltInner);
      orbit.set(
        [
          r,
          rand() * Math.PI * 2,
          gauss() * P.thickness * (0.7 + 0.9 * t),
          0.003 + rand() * rand() * 0.012,
        ],
        i * 4,
      );
      toneArr[i] = 0.35 + rand() * 0.65;
    }
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(dustCount * 3), 3));
    g.setAttribute('aOrbit', new THREE.BufferAttribute(orbit, 4));
    g.setAttribute('aTone', new THREE.BufferAttribute(toneArr, 1));
    const m = material(
      DUST_VERT,
      DUST_FRAG,
      { uPx: pxU },
      {
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      },
    );
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false;
    belt.add(pts);
  }

  // ---- haze: three thin sheets through the belt ---------------------------------
  const hazeGeo = keep(new THREE.RingGeometry(P.beltInner * 0.95, P.beltOuter * 1.04, 256, 16));
  hazeGeo.rotateX(-Math.PI / 2);
  const hazeMats: THREE.ShaderMaterial[] = [];
  [-0.55, 0, 0.55].forEach((k, i) => {
    const m = material(
      HAZE_VERT,
      HAZE_FRAG,
      { uHaze: { value: 1 }, uLayer: { value: i * 3.7 } },
      {
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      },
    );
    hazeMats.push(m);
    const mesh = new THREE.Mesh(hazeGeo, m);
    mesh.position.y = k * P.thickness;
    belt.add(mesh);
  });

  // ---- stars --------------------------------------------------------------------
  const starCount = Math.round(700 * P.stars);
  let starMat: THREE.ShaderMaterial | null = null;
  if (starCount > 0) {
    const pos = new Float32Array(starCount * 3);
    const st = new Float32Array(starCount * 2);
    for (let i = 0; i < starCount; i++) {
      const z = rand() * 2 - 1;
      const a = rand() * Math.PI * 2;
      const q = Math.sqrt(1 - z * z);
      pos.set([q * Math.cos(a) * 150, z * 150, q * Math.sin(a) * 150], i * 3);
      const b = Math.pow(rand(), 3);
      st.set([1 + b * 1.6, 0.12 + 0.75 * b], i * 2);
    }
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aStar', new THREE.BufferAttribute(st, 2));
    starMat = material(
      STAR_VERT,
      STAR_FRAG,
      { uDpr: { value: 1 } },
      {
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      },
    );
    const pts = new THREE.Points(g, starMat);
    pts.frustumCulled = false;
    scene.add(pts);
  }

  // ---- post ----------------------------------------------------------------------
  const sceneTarget = keep(
    new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }),
  );
  const postMat = keep(
    new THREE.ShaderMaterial({
      uniforms: {
        uScene: { value: sceneTarget.texture },
        uRes: { value: new THREE.Vector2(1, 1) },
        uCell: { value: 2 },
        uMode: { value: 0 },
        uLevels: { value: 4 },
        uExposure: { value: 1 },
        uGrain: { value: 1 },
        uInk: { value: new THREE.Vector3() },
        uBg: { value: new THREE.Vector3() },
      },
      vertexShader: POST_VERT,
      fragmentShader: POST_FRAG,
      depthTest: false,
      depthWrite: false,
    }),
  );
  const postScene = new THREE.Scene();
  const postTri = new THREE.Mesh(quadGeo, postMat);
  postTri.frustumCulled = false;
  postScene.add(postTri);

  const beltN = new THREE.Vector3();

  // ---- loose rocks and shards ---------------------------------------------------
  const debrisMat = material(DEBRIS_VERT, ROCK_FRAG, {});
  const tmpM = new THREE.Matrix4();
  const tmpV = new THREE.Vector3();
  const tmpW = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();
  const fwd = new THREE.Vector3();
  const tanHalf = Math.tan((FOV * Math.PI) / 360);
  const omega = (r: number) => ORBIT_K * Math.pow(r, -1.5);

  /** World point under a CSS point, on the plane through `through` that faces the camera. */
  const planeHit = (
    x: number,
    y: number,
    w: number,
    h: number,
    through: THREE.Vector3,
    out: THREE.Vector3,
  ) => {
    camera.getWorldDirection(fwd);
    out
      .set((x / w) * 2 - 1, 1 - (y / h) * 2, 0.5)
      .unproject(camera)
      .sub(camera.position)
      .normalize();
    const den = out.dot(fwd);
    const t = Math.abs(den) < 1e-6 ? 0 : tmpV.copy(through).sub(camera.position).dot(fwd) / den;
    return out.multiplyScalar(t).add(camera.position);
  };
  /** World point → CSS px, plus px per world unit at its depth. */
  const toScreen = (p: THREE.Vector3, w: number, h: number) => {
    camera.getWorldDirection(fwd);
    const depth = tmpV.copy(p).sub(camera.position).dot(fwd);
    tmpV.copy(p).project(camera);
    return {
      x: ((tmpV.x + 1) / 2) * w,
      y: ((1 - tmpV.y) / 2) * h,
      ppu: h / (2 * Math.max(depth, 1e-3) * tanHalf),
      front: depth > 0,
    };
  };
  const hiddenByPlanet = (p: THREE.Vector3, s: number) => {
    const d = tmpV.copy(p).sub(camera.position);
    const len = d.length();
    d.divideScalar(len);
    const b = camera.position.dot(d);
    const disc = b * b - (camera.position.lengthSq() - 1);
    if (disc < 0) return false;
    return -b - Math.sqrt(disc) < len - s;
  };

  type Free = {
    pick: Pick;
    mesh: THREE.InstancedMesh;
    geo: THREE.BufferGeometry;
    pos: THREE.Vector3;
    vel: THREE.Vector3;
    quat: THREE.Quaternion;
    scale: THREE.Vector3;
    axis: THREE.Vector3;
    rate: number;
    held: boolean;
    age: number;
    goal: THREE.Vector3;
    offset: THREE.Vector3;
  };
  let free: Free | null = null;
  const regrow: { pick: Pick; t: number }[] = [];

  const retire = () => {
    if (!free) return;
    scene.remove(free.mesh);
    free.mesh.dispose();
    free.geo.dispose();
    regrow.push({ pick: free.pick, t: 0 });
    free = null;
  };

  const grab: Scene['grab'] = (x, y, w, h) => {
    if (free) {
      // Catch the one already flying.
      const c = toScreen(free.pos, w, h);
      if (Math.hypot(c.x - x, c.y - y) < Math.max(free.pick.s * 1.6 * c.ppu, 22)) {
        free.held = true;
        free.offset.copy(free.pos).sub(planeHit(x, y, w, h, free.pos, new THREE.Vector3()));
        free.goal.copy(free.pos);
        free.vel.set(0, 0, 0);
        return true;
      }
      retire();
    }
    const t = shared.uTime.value;
    let best: Pick | null = null;
    let bestScore = Infinity;
    const at = new THREE.Vector3();
    for (const k of pickables) {
      if (k.attr.getW(k.i) < k.s * 0.99) continue;
      const a = k.ph + t * omega(k.r);
      at.set(Math.cos(a) * k.r, k.y, -Math.sin(a) * k.r).applyMatrix4(belt.matrixWorld);
      const c = toScreen(at, w, h);
      if (!c.front) continue;
      const rpx = k.s * 1.3 * c.ppu;
      const d = Math.hypot(c.x - x, c.y - y);
      if (d > Math.max(rpx * 1.4, 14)) continue;
      if (hiddenByPlanet(at, k.s)) continue;
      const score = d / Math.max(rpx, 4) - k.s * 4;
      if (score < bestScore) {
        bestScore = score;
        best = k;
      }
    }
    if (!best) return false;
    const k = best;
    const a = k.ph + t * omega(k.r);
    const pos = new THREE.Vector3(Math.cos(a) * k.r, k.y, -Math.sin(a) * k.r).applyMatrix4(
      belt.matrixWorld,
    );
    // The orientation the vertex shader gave it this frame, so nothing jumps.
    const axis = new THREE.Vector3(k.spin[0], k.spin[1], k.spin[2]).normalize();
    const quat = new THREE.Quaternion()
      .setFromAxisAngle(axis, -(k.spin[3] * t + k.ph * 7))
      .premultiply(belt.quaternion);
    const geo = new THREE.BufferGeometry();
    geo.setIndex(k.base.index);
    geo.setAttribute('position', k.base.getAttribute('position'));
    geo.setAttribute('normal', k.base.getAttribute('normal'));
    geo.setAttribute('aShape', new THREE.InstancedBufferAttribute(new Float32Array(k.form), 4));
    geo.setAttribute('aPh', new THREE.InstancedBufferAttribute(new Float32Array([k.ph, k.s]), 2));
    const mesh = new THREE.InstancedMesh(geo, debrisMat, 1);
    mesh.frustumCulled = false;
    const scale = new THREE.Vector3(k.form[0], k.form[1], k.form[2]).multiplyScalar(k.s);
    mesh.setMatrixAt(0, tmpM.compose(pos, quat, scale));
    scene.add(mesh);
    k.attr.setW(k.i, 0);
    k.attr.needsUpdate = true;
    const offset = pos.clone().sub(planeHit(x, y, w, h, pos, new THREE.Vector3()));
    free = {
      pick: k,
      mesh,
      geo,
      pos,
      vel: new THREE.Vector3(),
      quat,
      scale,
      axis: axis.applyQuaternion(belt.quaternion),
      rate: k.spin[3] * 2.5,
      held: true,
      age: 0,
      goal: pos.clone(),
      offset,
    };
    return true;
  };

  const drag: Scene['drag'] = (x, y, w, h, dt) => {
    if (!free || !free.held) return;
    const before = free.goal.clone();
    planeHit(x, y, w, h, free.pos, free.goal).add(free.offset);
    if (dt > 1e-4) free.vel.lerp(before.sub(free.goal).multiplyScalar(-1 / dt), 0.45);
  };

  // A flick aimed at the planet on screen should hit it wherever the rock sat
  // in depth. Rocks on the near side of the belt sit well in front of the
  // planet, so a throw kept at their own depth sails past it: steer the throw
  // so the rock reaches the planet's depth as it arrives over the disc.
  const aimPoint = new THREE.Vector3();
  const aimAtPlanet = (rock: Free, w: number, h: number) => {
    const from = toScreen(rock.pos, w, h);
    const ahead = toScreen(tmpW.copy(rock.pos).addScaledVector(rock.vel, 0.05), w, h);
    const sx = (ahead.x - from.x) / 0.05;
    const sy = (ahead.y - from.y) / 0.05;
    const speed2 = sx * sx + sy * sy;
    if (speed2 < 40 * 40) return;
    const planet = toScreen(tmpW.set(0, 0, 0), w, h);
    const radius = planet.ppu;
    const arrive = ((planet.x - from.x) * sx + (planet.y - from.y) * sy) / speed2;
    if (arrive <= 0) return;
    const cx = from.x + sx * arrive - planet.x;
    const cy = from.y + sy * arrive - planet.y;
    const miss = Math.hypot(cx, cy);
    if (miss > radius * 1.3) return;
    const pull = Math.min(1, (radius * 0.6) / Math.max(miss, 1e-3));
    const aim = planeHit(
      planet.x + cx * pull,
      planet.y + cy * pull,
      w,
      h,
      tmpW.set(0, 0, 0),
      aimPoint,
    );
    rock.vel.copy(aim).sub(rock.pos).divideScalar(arrive);
  };
  const release: Scene['release'] = (w, h) => {
    if (!free || !free.held) return;
    free.held = false;
    free.age = 0;
    aimAtPlanet(free, w, h);
    if (free.vel.length() > 30) free.vel.setLength(30);
  };

  // ---- shards: grains (points) plus a few small rocks, steered back into orbit ----
  const CAP = 12000;
  const sPos = new Float32Array(CAP * 3);
  const sVel = new Float32Array(CAP * 3);
  const sSize = new Float32Array(CAP);
  const sTone = new Float32Array(CAP);
  const sAge = new Float32Array(CAP);
  const sOrbit = new Float32Array(CAP * 3);
  let sHead = 0;
  let sUsed = 0;
  const shardGeo = keep(new THREE.BufferGeometry());
  const sPosAttr = new THREE.BufferAttribute(sPos, 3).setUsage(THREE.DynamicDrawUsage);
  const sSizeAttr = new THREE.BufferAttribute(sSize, 1).setUsage(THREE.DynamicDrawUsage);
  const sToneAttr = new THREE.BufferAttribute(sTone, 1).setUsage(THREE.DynamicDrawUsage);
  shardGeo.setAttribute('position', sPosAttr);
  shardGeo.setAttribute('aSize', sSizeAttr);
  shardGeo.setAttribute('aTone', sToneAttr);
  shardGeo.setDrawRange(0, 0);
  const shardMat = material(
    SHARD_VERT,
    DUST_FRAG,
    { uPx: pxU },
    { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending },
  );
  const shardPts = new THREE.Points(shardGeo, shardMat);
  shardPts.frustumCulled = false;
  scene.add(shardPts);

  const CHUNKS = 160;
  const chunkBase = baseGeos[0] ?? keep(rockGeometry(1, P.seed * 10));
  const chunkGeo = keep(new THREE.BufferGeometry());
  chunkGeo.setIndex(chunkBase.index);
  chunkGeo.setAttribute('position', chunkBase.getAttribute('position'));
  chunkGeo.setAttribute('normal', chunkBase.getAttribute('normal'));
  const cForm = new Float32Array(CHUNKS * 4);
  const cPh = new Float32Array(CHUNKS * 2);
  for (let i = 0; i < CHUNKS; i++) {
    cForm.set(
      [1 + rand() * 0.6, 0.55 + rand() * 0.45, 0.75 + rand() * 0.35, 0.6 + rand() * 0.4],
      i * 4,
    );
    cPh.set([rand() * 9, 0.02], i * 2);
  }
  chunkGeo.setAttribute('aShape', new THREE.InstancedBufferAttribute(cForm, 4));
  const cPhAttr = new THREE.InstancedBufferAttribute(cPh, 2);
  chunkGeo.setAttribute('aPh', cPhAttr);
  const chunks = keep(new THREE.InstancedMesh(chunkGeo, debrisMat, CHUNKS));
  chunks.frustumCulled = false;
  chunks.count = 0;
  scene.add(chunks);
  const cState = Array.from({ length: CHUNKS }, () => ({
    slot: -1,
    q: new THREE.Quaternion(),
    axis: new THREE.Vector3(0, 1, 0),
    rate: 0,
    s: 0.02,
  }));
  let cHead = 0;

  const goal = new THREE.Vector3();
  const orbitPoint = (r: number, ph: number, y: number, t: number, out: THREE.Vector3) => {
    const a = ph + t * omega(r);
    return out.set(Math.cos(a) * r, y, -Math.sin(a) * r).applyMatrix4(belt.matrixWorld);
  };

  const inv = new THREE.Matrix4();
  const burstWorld = (pts: number[], origin: THREE.Vector3, push: THREE.Vector3) => {
    const t = shared.uTime.value;
    const p = paramsRef.current;
    inv.copy(belt.matrixWorld).invert();
    const n = pts.length / 3;
    const chunkEvery = Math.max(18, Math.floor(n / 50));
    for (let j = 0; j < n; j++) {
      const i = sHead;
      sHead = (sHead + 1) % CAP;
      sUsed = Math.min(CAP, sUsed + 1);
      const x = pts[j * 3],
        y = pts[j * 3 + 1],
        z = pts[j * 3 + 2];
      sPos[i * 3] = x;
      sPos[i * 3 + 1] = y;
      sPos[i * 3 + 2] = z;
      tmpV.set(x - origin.x, y - origin.y, z - origin.z);
      const dist = tmpV.length();
      tmpV.normalize();
      const sp = (0.35 + rand() * 1.1) * Math.exp(-dist * 0.45) + 0.12;
      sVel[i * 3] = tmpV.x * sp + push.x * 0.22 + (rand() - 0.5) * 0.2;
      sVel[i * 3 + 1] = tmpV.y * sp + push.y * 0.22 + (rand() - 0.5) * 0.2;
      sVel[i * 3 + 2] = tmpV.z * sp + push.z * 0.22 + (rand() - 0.5) * 0.2;
      sSize[i] = 0.004 + rand() * rand() * 0.016;
      sTone[i] = 0.55 + rand() * 0.45;
      sAge[i] = 0;
      // Rejoin the belt near where it is now, so it drifts in rather than crossing the planet.
      tmpW.set(x, y, z).applyMatrix4(inv);
      let r = p.beltInner;
      for (let k = 0; k < 30; k++) {
        r = p.beltInner + rand() * (p.beltOuter - p.beltInner);
        if (rand() < beltDensity(r, p)) break;
      }
      sOrbit[i * 3] = r;
      sOrbit[i * 3 + 1] = Math.atan2(-tmpW.z, tmpW.x) - t * omega(r) + gauss() * 0.12;
      sOrbit[i * 3 + 2] = gauss() * p.thickness * 0.8;
      // Every so often a grain is a little rock instead.
      if (j % chunkEvery === chunkEvery - 1) {
        for (const other of cState) if (other.slot === i) other.slot = -1;
        const c = cState[cHead];
        c.slot = i;
        c.s = 0.008 + rand() * 0.02;
        c.axis.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
        c.rate = (rand() - 0.5) * 6;
        c.q.setFromAxisAngle(c.axis, rand() * 6);
        cPh[cHead * 2 + 1] = c.s;
        sSize[i] = 0;
        cHead = (cHead + 1) % CHUNKS;
        chunks.count = Math.min(CHUNKS, chunks.count + 1);
      }
    }
    cPhAttr.needsUpdate = true;
    sSizeAttr.needsUpdate = true;
    sToneAttr.needsUpdate = true;
    shardGeo.setDrawRange(0, sUsed);
  };

  const burstScreen: Scene['burstScreen'] = (pts, hitX, hitY, w, h) => {
    const origin = planeHit(hitX, hitY, w, h, new THREE.Vector3(), new THREE.Vector3());
    const world: number[] = [];
    const o = new THREE.Vector3();
    for (let i = 0; i < pts.length; i += 2) {
      planeHit(pts[i], pts[i + 1], w, h, origin, o);
      world.push(o.x, o.y, o.z);
    }
    burstWorld(world, origin, free ? free.vel.clone() : new THREE.Vector3());
  };

  const step: Scene['step'] = (dt, w, h) => {
    const t = shared.uTime.value;
    if (free) {
      free.age += dt;
      free.quat.premultiply(tmpQ.setFromAxisAngle(free.axis, free.rate * dt));
      if (free.held) {
        free.pos.lerp(free.goal, 1 - Math.exp(-dt * 22));
      } else {
        // A gentle pull toward the planet bends slow throws into it.
        const r2 = Math.max(free.pos.lengthSq(), 0.3);
        free.vel.addScaledVector(free.pos, (-1.2 / (r2 * Math.sqrt(r2))) * dt);
        // Test the whole step against the planet, so a fast rock can't skip
        // through it between frames.
        const from = tmpW.copy(free.pos);
        const move = tmpV.copy(free.vel).multiplyScalar(dt);
        const along = Math.max(0, Math.min(1, -from.dot(move) / Math.max(move.lengthSq(), 1e-9)));
        const nearest = from.addScaledVector(move, along);
        const hit = nearest.length() < 1 + free.pick.s * 0.6;
        if (hit) free.pos.copy(nearest);
        else free.pos.addScaledVector(free.vel, dt);
        const c = toScreen(free.pos, w, h);
        const out = !c.front || c.x < -200 || c.y < -200 || c.x > w + 200 || c.y > h + 200;
        if (hit) {
          // Into the planet: it crumbles, and the grains join the belt.
          const pts: number[] = [];
          for (let i = 0; i < 260; i++) {
            tmpW
              .set(rand() - 0.5, rand() - 0.5, rand() - 0.5)
              .normalize()
              .multiplyScalar(free.pick.s * 1.4 * rand());
            pts.push(free.pos.x + tmpW.x, free.pos.y + tmpW.y, free.pos.z + tmpW.z);
          }
          const bounce = free.vel.clone().reflect(free.pos.clone().normalize()).multiplyScalar(0.3);
          burstWorld(pts, free.pos.clone().multiplyScalar(0.98), bounce);
          retire();
        } else if (out || free.age > 16) retire();
      }
    }
    for (let i = regrow.length - 1; i >= 0; i--) {
      const g = regrow[i];
      g.t += dt;
      const u = Math.max(0, Math.min(1, (g.t - 0.6) / 1.4));
      g.pick.attr.setW(g.pick.i, g.pick.s * u * u * (3 - 2 * u));
      g.pick.attr.needsUpdate = true;
      if (u >= 1) regrow.splice(i, 1);
    }
    if (!sUsed) return;
    for (let i = 0; i < sUsed; i++) {
      const o = i * 3;
      orbitPoint(sOrbit[o], sOrbit[o + 1], sOrbit[o + 2], t, goal);
      const age = (sAge[i] += dt);
      if (age > 30) {
        sPos[o] = goal.x;
        sPos[o + 1] = goal.y;
        sPos[o + 2] = goal.z;
        continue;
      }
      // Burst first, then a spring that eases in: the grains float home.
      const u = Math.max(0, Math.min(1, (age - 0.4) / 4));
      const k = u * u * 0.55;
      const damp = 0.5 + 1.0 * u;
      sVel[o] += ((goal.x - sPos[o]) * k - sVel[o] * damp) * dt;
      sVel[o + 1] += ((goal.y - sPos[o + 1]) * k - sVel[o + 1] * damp) * dt;
      sVel[o + 2] += ((goal.z - sPos[o + 2]) * k - sVel[o + 2] * damp) * dt;
      sPos[o] += sVel[o] * dt;
      sPos[o + 1] += sVel[o + 1] * dt;
      sPos[o + 2] += sVel[o + 2] * dt;
    }
    sPosAttr.needsUpdate = true;
    for (let c = 0; c < chunks.count; c++) {
      const st = cState[c];
      if (st.slot < 0) {
        chunks.setMatrixAt(c, tmpM.makeScale(0, 0, 0));
        continue;
      }
      st.q.premultiply(
        tmpQ.setFromAxisAngle(st.axis, st.rate * dt * Math.max(0.15, 1 - sAge[st.slot] / 10)),
      );
      tmpV.set(sPos[st.slot * 3], sPos[st.slot * 3 + 1], sPos[st.slot * 3 + 2]);
      tmpW.set(cForm[c * 4], cForm[c * 4 + 1], cForm[c * 4 + 2]).multiplyScalar(st.s);
      chunks.setMatrixAt(c, tmpM.compose(tmpV, st.q, tmpW));
    }
    chunks.instanceMatrix.needsUpdate = true;
  };

  const rockCircle: Scene['rockCircle'] = (w, h) => {
    if (!free) return null;
    const c = toScreen(free.pos, w, h);
    if (!c.front) return null;
    return { x: c.x, y: c.y, r: free.pick.s * 1.25 * c.ppu };
  };

  const render: Scene['render'] = ({ time, width, height, dpr, par, quality, tiltOffset }) => {
    const p = paramsRef.current;
    // Scene buffer: capped at 1.5x, below the canvas on dense screens.
    const sceneScale = (Math.min(dpr, 1.5) / dpr) * quality;
    const sw = Math.max(1, Math.round(width * sceneScale));
    const sh = Math.max(1, Math.round(height * sceneScale));
    if (sceneTarget.width !== sw || sceneTarget.height !== sh) sceneTarget.setSize(sw, sh);

    // Light from lightAngle on screen, a little in front.
    const la = (p.lightAngle * Math.PI) / 180;
    shared.uLight.value.set(Math.cos(la) * 0.9, Math.sin(la) * 0.9, p.lightFront).normalize();
    shared.uTime.value = time;
    shared.uOmega.value = ORBIT_K;

    const tilt = Math.max(2, Math.min(80, p.tilt + tiltOffset));
    belt.rotation.set((tilt * Math.PI) / 180, 0, (p.roll * Math.PI) / 180, 'ZXY');
    belt.updateMatrixWorld();
    beltN.set(0, 1, 0).applyQuaternion(belt.quaternion);
    planetMat.uniforms.uBeltN.value.copy(beltN);
    planetMat.uniforms.uRelief.value = p.relief;
    planetMat.uniforms.uBeltShadow.value = p.beltShadow;
    planetMat.uniforms.uAtmos.value = p.atmosphere;
    haloMat.uniforms.uAtmos.value = p.atmosphere;
    planet.rotation.y = time * 0.018 * p.spin;
    planet.updateMatrixWorld(true);
    planetMat.uniforms.uRot.value.setFromMatrix4(planet.matrixWorld);
    for (const m of hazeMats) m.uniforms.uHaze.value = p.haze;
    if (starMat) starMat.uniforms.uDpr.value = dpr * sceneScale;
    pxU.value = sh / (2 * Math.tan((FOV * Math.PI) / 360));
    if (free) {
      free.mesh.setMatrixAt(0, tmpM.compose(free.pos, free.quat, free.scale));
      free.mesh.instanceMatrix.needsUpdate = true;
    }

    // Camera: fit the belt, tilt with the pointer, shift the lens to place the planet.
    const dist = cameraDistance(width, height, p.size, P.beltOuter, FOV);
    const yaw = par[0] * 0.13;
    const pitch = par[1] * 0.08;
    camera.position.set(
      Math.sin(yaw) * Math.cos(pitch) * dist,
      Math.sin(pitch) * dist,
      Math.cos(yaw) * Math.cos(pitch) * dist,
    );
    camera.lookAt(0, 0, 0);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const [cx, cy] = frameCenter(p.center, width, height, p.size);
    camera.projectionMatrix.elements[8] = -(cx - 0.5) * 2;
    camera.projectionMatrix.elements[9] = -(0.5 - cy) * 2;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    renderer.setRenderTarget(sceneTarget);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);

    const u = postMat.uniforms;
    u.uRes.value.set(width, height);
    u.uCell.value = Math.max(1, Math.round(p.stippleSize * dpr));
    u.uMode.value = STIPPLES.indexOf(p.stipple);
    u.uLevels.value = p.levels;
    u.uExposure.value = p.exposure;
    u.uGrain.value = p.grain;
    const [ir, ig, ib] = hexToRgb(p.ink);
    const [br, bg, bb] = hexToRgb(p.background);
    // The post shader writes display values directly, so the hex goes in as is.
    u.uInk.value.set(ir, ig, ib);
    u.uBg.value.set(br, bg, bb);
    renderer.render(postScene, orthoCam);
  };

  return {
    render,
    grab,
    drag,
    release,
    step,
    rockCircle,
    burstScreen,
    dispose: () => {
      if (free) {
        free.mesh.dispose();
        free.geo.dispose();
      }
      for (const d of disposables) d.dispose();
    },
  };
}

export default function AsteroidBeltPlanet({
  height = '100svh',
  params,
  interactive = true,
  shatter = true,
  reform = 9000,
  time: fixedTime,
  renderScale = 1,
  children,
  className = '',
  'aria-label': ariaLabel = 'A cratered planet with a belt of asteroids revolving around it',
}: AsteroidBeltPlanetProps) {
  const rootRef = React.useRef(null as HTMLElement | null);
  const canvasRef = React.useRef(null as HTMLCanvasElement | null);
  const [failed, setFailed] = React.useState(false);
  const [generation, setGeneration] = React.useState(0);
  const [reduced, setReduced] = React.useState(false);

  React.useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const P = React.useMemo(() => sanitize({ ...BELT_PLANET_DEFAULTS, ...(params ?? {}) }), [params]);
  const key = buildKey(P);
  // The loop reads through refs, so retuning a uniform never rebuilds the scene.
  const paramsRef = React.useRef(P);
  paramsRef.current = P;
  const timeRef = React.useRef(fixedTime);
  timeRef.current = fixedTime;
  const frozen = fixedTime !== undefined;
  const repaintRef = React.useRef(() => {});

  React.useEffect(() => {
    repaintRef.current();
  }, [P, fixedTime]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    const root = rootRef.current;
    if (!canvas || !root) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(1);
    renderer.autoClear = true;
    const built = buildScene(renderer, paramsRef.current, paramsRef);
    const still = frozen || reduced;

    // ---- sizing, from the element rather than the window -----------------------
    let quality = 1;
    let width = 1;
    let height = 1;
    let dpr = 1;
    let cssW = 1;
    let cssH = 1;
    const resize = () => {
      cssW = Math.max(1, canvas.clientWidth);
      cssH = Math.max(1, canvas.clientHeight);
      dpr = Math.min(window.devicePixelRatio || 1, 2) * Math.max(0.25, renderScale);
      width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
      height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
      renderer.setSize(width, height, false);
    };
    resize();

    let time = 18; // start mid-orbit
    let clock = 0;
    let par: [number, number] = [0, 0];
    let target: [number, number] | null = null;
    let lastPointer = -Infinity;
    // Drag: horizontal flings the belt round (extra orbit time per second),
    // vertical opens or closes it. Both ease back after release.
    let fling = 0;
    let tiltOffset = 0;
    let drag: { id: number; x: number; y: number; rock: boolean; t: number } | null = null;
    // Shattered text, and when it broke.
    const broken = new Map<HTMLElement, number>();

    const draw = () => {
      built.render({ time: timeRef.current ?? time, width, height, dpr, par, quality, tiltOffset });
    };
    repaintRef.current = () => {
      if (still) draw();
    };

    const observer = new ResizeObserver(() => {
      resize();
      if (still) draw();
    });
    observer.observe(canvas);

    // ---- pointer ---------------------------------------------------------------
    const onMove = (e: PointerEvent) => {
      if (!interactive) return;
      if (drag && e.pointerId === drag.id) {
        if (drag.rock) {
          const r = root.getBoundingClientRect();
          built.drag(
            e.clientX - r.left,
            e.clientY - r.top,
            cssW,
            cssH,
            (e.timeStamp - drag.t) / 1000,
          );
          drag.t = e.timeStamp;
        } else {
          const step = dragStep(e.clientX - drag.x, e.clientY - drag.y, fling, tiltOffset);
          fling = step[0];
          tiltOffset = step[1];
        }
        drag.x = e.clientX;
        drag.y = e.clientY;
      }
      const el = e.target as Element | null;
      if (el && el.closest && el.closest(INTERACTIVE)) return;
      target = pointerToParallax(e.clientX, e.clientY, root.getBoundingClientRect());
      lastPointer = clock;
    };
    const onLeave = () => {
      if (!drag) target = null;
    };
    const onDown = (e: PointerEvent) => {
      if (!interactive || still || e.button > 0) return;
      const el = e.target as Element | null;
      if (el && el.closest && el.closest(INTERACTIVE)) return;
      // No text selection or native image drag while throwing things.
      e.preventDefault();
      const r = root.getBoundingClientRect();
      const rock = built.grab(e.clientX - r.left, e.clientY - r.top, cssW, cssH);
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, rock, t: e.timeStamp };
      root.setPointerCapture(e.pointerId);
      root.style.cursor = 'grabbing';
    };
    const onUp = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (drag.rock) built.release(cssW, cssH);
      drag = null;
      root.style.cursor = '';
      if (root.hasPointerCapture(e.pointerId)) root.releasePointerCapture(e.pointerId);
    };
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerleave', onLeave);
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointerup', onUp);
    root.addEventListener('pointercancel', onUp);

    // ---- context loss: rebuild everything on restore ---------------------------------
    let raf = 0;
    const onLost = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(raf);
      raf = 0;
    };
    const onRestored = () => setGeneration((g) => g + 1);
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);

    // ---- only spend the GPU while it is on screen and the tab is visible -----------
    let onScreen = true;
    const running = () => onScreen && !document.hidden && !still;
    const wake = () => {
      if (running() && !raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    const io = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      wake();
    });
    io.observe(root);
    const onVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf);
        raf = 0;
      } else wake();
    };
    document.addEventListener('visibilitychange', onVisibility);

    let last = performance.now();
    let slowFrames = 0;
    let sampled = 0;
    const frame = (now: number) => {
      raf = 0;
      if (!running()) return;
      const raw = now - last;
      const dt = Math.min(raw / 1000, 0.05);
      last = now;
      clock += dt;
      time += dt * (paramsRef.current.speed + fling);
      fling = approach(fling, 0, dt, drag ? 0.6 : 0.8);
      if (!drag) tiltOffset = approach(tiltOffset, 0, dt, 0.9);
      built.step(dt, cssW, cssH);
      const hit = shatter ? built.rockCircle(cssW, cssH) : null;
      if (hit) {
        const r = root.getBoundingClientRect();
        root.querySelectorAll('[data-shatter]').forEach((node) => {
          const el = node as HTMLElement;
          if (broken.has(el)) return;
          const b = el.getBoundingClientRect();
          const nx = Math.max(b.left - r.left, Math.min(hit.x, b.right - r.left));
          const ny = Math.max(b.top - r.top, Math.min(hit.y, b.bottom - r.top));
          if (Math.hypot(nx - hit.x, ny - hit.y) > hit.r) return;
          built.burstScreen(glyphPoints(el, r, 4500), hit.x, hit.y, cssW, cssH);
          el.style.visibility = 'hidden';
          broken.set(el, clock);
        });
      }
      if (reform > 0) {
        broken.forEach((at, el) => {
          if (clock - at < reform / 1000) return;
          broken.delete(el);
          el.style.visibility = '';
          el.animate(
            [
              { opacity: 0, filter: 'blur(6px)' },
              { opacity: 1, filter: 'blur(0px)' },
            ],
            { duration: 1400, easing: 'ease-out' },
          );
        });
      }

      const idle = clock - lastPointer > 4;
      const goal = target && !idle ? target : idleDrift(clock);
      par = [approach(par[0], goal[0], dt, 1.8), approach(par[1], goal[1], dt, 1.8)];

      // Adaptive resolution: a run of long frames lowers the scene buffer, once.
      if (sampled < 300 && raw < 250) {
        sampled++;
        if (raw > 26) slowFrames++;
        if (sampled % 60 === 0) {
          if (slowFrames > 30 && quality > 0.55) quality *= 0.8;
          slowFrames = 0;
        }
      }

      draw();
      raf = requestAnimationFrame(frame);
    };

    if (still) draw();
    else raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      repaintRef.current = () => {};
      observer.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerleave', onLeave);
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointerup', onUp);
      root.removeEventListener('pointercancel', onUp);
      root.style.cursor = '';
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      broken.forEach((_, el) => (el.style.visibility = ''));
      built.dispose();
      renderer.dispose();
    };
  }, [interactive, shatter, reform, reduced, renderScale, generation, key, frozen]);

  const [ir, ig, ib] = hexToRgb(P.ink).map((v) => Math.round(v * 255));
  const cssHeight = typeof height === 'number' ? height + 'px' : height;

  return (
    <section
      ref={rootRef}
      className={'relative isolate w-full overflow-hidden ' + className}
      style={{
        height: cssHeight,
        backgroundColor: P.background,
        color: P.ink,
        cursor: interactive && !reduced ? 'grab' : undefined,
        touchAction: interactive ? 'pan-y' : undefined,
        userSelect: interactive && !reduced ? 'none' : undefined,
      }}
      aria-label={ariaLabel}
    >
      {failed ? (
        // No WebGL: a still sketch of the same composition beats a black box.
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at ' +
              (P.center[0] * 100 - 3) +
              '% ' +
              (P.center[1] * 100 - 5) +
              '%, rgba(' +
              ir +
              ',' +
              ig +
              ',' +
              ib +
              ',.85), rgba(' +
              ir +
              ',' +
              ig +
              ',' +
              ib +
              ',.25) 14%, transparent 15%),' +
              'radial-gradient(34% 9% at ' +
              P.center[0] * 100 +
              '% ' +
              P.center[1] * 100 +
              '%, rgba(' +
              ir +
              ',' +
              ig +
              ',' +
              ib +
              ',.28), transparent 70%)',
          }}
        />
      ) : (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="absolute inset-0 block"
          style={{ maxWidth: 'none', width: '100%', height: '100%' }}
        />
      )}
      {children ? <div className="absolute inset-0 z-10">{children}</div> : null}
    </section>
  );
}

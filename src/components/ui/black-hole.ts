// The landing title's Easter egg. Clicking "AlphaSec United" blows its dots
// apart and a black hole is born where you clicked. It eases into the middle
// of the page, bending the light around it, tears the page (planet and all)
// into shards that spiral down into its disk, then evaporates in a flash and
// the page flies back out into place.
//
// Three WebGL passes: the page as shards (plus the title's dots and the air
// being pulled in), a ray-traced black hole, and a final pass that lenses the
// first through the second.
import type { ParticleTextHandle } from '@/components/ui/particle-text';
import { blackHoleSound } from '@/components/ui/black-hole-sound';

// Timeline, in seconds from the click.
const BURST = 1.0; // the title's dots fly apart
const BIRTH = 0.5; // the hole appears where you clicked
const BORN = 2.2; // small but stable
const DRIFT_FROM = 1.6;
const DRIFT_TO = 6.6; // eased into the middle of the page
const GROWN = 7.2;
const FEED = 5.4; // the first shards fall
const FEED_SPAN = 3.2; // the last shards fall this much later
const TEAR = 2.2; // a shard cracks loose for this long before it falls
const SWALLOWED = 12.2;
const EVAPORATE = 12.9;
const FLASH = 14.2;
const SETTLED = 16.8;
const END = 17.4;

const DIR = -1; // the disk turns anticlockwise on screen
const ROLL = 0.2; // and rises to the right
const FLAT = 0.2; // how edge-on it looks

// Torn off the page with the backdrop.
const PIECES = [
  '.portfolio-hero__nav-link',
  '.portfolio-hero__social-link',
  '.portfolio-hero__auth-block',
  '.site-footer__link',
  '.site-footer__sep',
  '.site-footer__copy',
].join(', ');

type Point = { x: number; y: number };
type Gl = WebGL2RenderingContext;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (a: number, b: number, x: number) => {
  const u = clamp01((x - a) / (b - a));
  return u * u * (3 - 2 * u);
};
const smoother = (a: number, b: number, x: number) => {
  const u = clamp01((x - a) / (b - a));
  return u * u * u * (u * (u * 6 - 15) + 10);
};
const fallLaw = (u: number) => u * u * (0.35 + 0.65 * u);

let running = false;

// ---- shaders -----------------------------------------------------------------------

const FULLSCREEN = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const SHARD_VERT = `#version 300 es
layout(location = 0) in vec2 aRest;
layout(location = 1) in vec2 aCenter;
layout(location = 2) in vec2 aSeed;
uniform vec2 uView;
uniform vec4 uRect;
uniform float uTime;
uniform vec2 uHole;
uniform vec2 uFocus;
uniform float uReach;
uniform float uFeed;
uniform float uSpan;
uniform float uTear;
uniform float uBack;
uniform float uRoll;
uniform float uFlat;
uniform float uDir;
out vec2 vUv;
out float vHeat;
out float vFade;

mat2 rot(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, s, -s, c);
}

void main() {
  float dist = length(aCenter - uFocus) / uReach;
  float loose = uFeed + uSpan * pow(dist, 0.85) + 0.7 * (aSeed.x - 0.5);
  float e;
  float crack;
  if (uTime < uBack) {
    float u = clamp((uTime - loose) / (2.2 + aSeed.y), 0.0, 1.0);
    e = u * u * (0.35 + 0.65 * u);
    crack = smoothstep(loose - uTear, loose, uTime);
  } else {
    float u = clamp((uTime - uBack - 0.35 * aSeed.x - 0.3 * dist) / (1.3 + 0.5 * aSeed.y), 0.0, 1.0);
    e = pow(1.0 - u, 3.0);
    crack = smoothstep(0.0, 0.3, e);
  }

  // Cracking loose: a nudge toward the hole, a twist and a shiver, so seams open.
  vec2 jolt = vec2(cos(aSeed.x * 40.0), sin(aSeed.x * 40.0));
  vec2 toward = uHole - aCenter;
  toward /= max(length(toward), 1.0);
  vec2 offset = (jolt * 2.0 + toward * 5.0) * crack
              + jolt.yx * sin(uTime * 41.0 + aSeed.y * 60.0) * crack * (1.0 - e);
  vec2 local = rot((aSeed.y - 0.5) * (0.2 * crack + 5.0 * e)) * (aRest - aCenter);

  // Falling: a tightening spiral that flattens into the disk.
  vec2 rel = aCenter + offset - uHole;
  float r = length(rel) * (1.0 - e);
  float phi = atan(rel.y, rel.x) + uDir * 6.2832 * (0.45 + 0.4 * aSeed.y) * pow(e, 1.5);
  rel = r * vec2(cos(phi), sin(phi));
  rel = rot(uRoll) * rel;
  rel.y *= mix(1.0, uFlat, smoothstep(0.15, 0.85, e));
  rel = rot(-uRoll) * rel;

  // Tides pull it out into a streak along its orbit.
  vec2 along = r > 0.5 ? normalize(rel) : vec2(1.0, 0.0);
  vec2 axis = normalize(mix(along, uDir * vec2(-along.y, along.x), 0.75));
  float stretch = 1.0 + 9.0 * e * e;
  float l = dot(local, axis);
  local = (axis * l * stretch + (local - axis * l) / sqrt(stretch)) * mix(1.0, 0.25, e * e * e);

  vec2 pos = uHole + rel + local;
  vUv = (aRest - uRect.xy) / uRect.zw;
  vHeat = e;
  vFade = 1.0 - smoothstep(0.9, 1.0, e);
  gl_Position = vec4(pos.x / uView.x * 2.0 - 1.0, 1.0 - pos.y / uView.y * 2.0, 0.0, 1.0);
}`;

const SHARD_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
in float vHeat;
in float vFade;
uniform sampler2D uSnap;
out vec4 o;
void main() {
  vec3 c = texture(uSnap, clamp(vUv, 0.0, 1.0)).rgb;
  float lum = dot(c, vec3(0.3, 0.5, 0.2));
  vec3 hot = c * vec3(0.85, 0.82, 1.25) * (1.0 + 2.0 * vHeat) + vec3(0.18, 0.1, 0.4) * lum * vHeat;
  o = vec4(mix(c, hot, smoothstep(0.05, 0.8, vHeat)) * vFade, 1.0);
}`;

const POINT_VERT = `#version 300 es
layout(location = 0) in vec3 aPoint;
uniform vec2 uView;
uniform float uSize;
out float vA;
void main() {
  vA = aPoint.z;
  gl_PointSize = uSize;
  gl_Position = vec4(aPoint.x / uView.x * 2.0 - 1.0, 1.0 - aPoint.y / uView.y * 2.0, 0.0, 1.0);
}`;

const POINT_FRAG = `#version 300 es
precision mediump float;
in float vA;
uniform vec3 uColor;
uniform float uRound;
out vec4 o;
void main() {
  float a = vA;
  if (uRound > 0.0) a *= smoothstep(0.5, 0.5 - uRound, length(gl_PointCoord - 0.5));
  o = vec4(uColor * a, 1.0);
}`;

// Rays are bent with the usual Schwarzschild approximation (units of the
// horizon radius), and coloured where they cross the disk plane.
const HOLE_FRAG = `#version 300 es
precision highp float;
uniform vec2 uHole;
uniform float uScale;
uniform float uRoll;
uniform float uDir;
uniform float uSpin;
uniform float uBright;
uniform float uOuter;
uniform float uHeat;
out vec4 o;

const float D = 30.0;
const float ELEV = 0.17;
const float RIN = 2.4;

float hash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}

float fbm(vec3 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += a * noise(p);
    p = p * 2.02 + vec3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return s;
}

vec3 haze(float r) {
  return vec3(0.42, 0.36, 1.0) * 0.16 * exp(-(r - 2.6) * 0.3) * uBright;
}

vec4 disk(vec3 hp, vec3 rd) {
  float r = length(hp.xz);
  if (r < RIN || r > uOuter) return vec4(0.0);
  float x = (r - RIN) / (uOuter - RIN);
  float ang = atan(hp.z, hp.x);
  float turn = ang + uDir * 2.4 * pow(r / RIN, -1.5) * uSpin;
  vec2 ring = vec2(cos(turn), sin(turn));
  float lr = log(r);
  float streaks = fbm(vec3(ring * 2.4, lr * 16.0));
  float fine = noise(vec3(ring * 9.0, lr * 55.0));
  float clouds = fbm(vec3(ring * 1.2 + 7.0, lr * 3.5));
  float hair = noise(vec3(ring * 20.0, lr * 140.0));
  float dens = smoothstep(0.28, 0.85, streaks * 0.72 + fine * 0.26 + hair * 0.14);
  float puff = smoothstep(0.25, 0.75, clouds);
  float profile = smoothstep(0.0, 0.03, x) * (1.0 - smoothstep(0.45, 1.0, x));

  vec3 base = mix(vec3(0.95, 0.97, 1.0), vec3(0.58, 0.6, 1.0), smoothstep(0.0, 0.14, x));
  base = mix(base, vec3(0.42, 0.3, 0.92), smoothstep(0.1, 0.45, x));
  base = mix(base, vec3(0.16, 0.15, 0.46), smoothstep(0.4, 0.95, x));
  float temp = 3.2 * pow(RIN / r, 2.4) + 0.3;

  // The side swinging toward us is brighter and bluer; the far side, dimmer and redder.
  vec3 v = uDir * normalize(vec3(hp.z, 0.0, -hp.x));
  float beta = min(sqrt(0.5 / max(r - 1.0, 0.6)), 0.62);
  float g = sqrt(1.0 - beta * beta) / (1.0 - beta * dot(v, -rd)) * sqrt(1.0 - 1.0 / r);
  vec3 tint = g > 1.0
    ? mix(base, vec3(0.78, 0.88, 1.0), clamp((g - 1.0) * 1.2, 0.0, 0.6))
    : mix(base, vec3(0.95, 0.42, 0.66), clamp((1.0 - g) * 1.6, 0.0, 0.7));

  float heat = 1.0 + 5.0 * uHeat * uHeat;
  float glow = temp * profile * (0.2 + 1.5 * dens) * (0.55 + 0.75 * puff) * pow(g, 3.0) * heat;
  float a = clamp(profile * (0.25 + 0.75 * dens) * (0.45 + 0.55 * puff) * (1.1 - 0.6 * x), 0.0, 0.95);
  return vec4(mix(tint, vec3(1.0), uHeat * 0.6) * glow * uBright, a);
}

void main() {
  vec2 p = gl_FragCoord.xy - uHole;
  float c = cos(uRoll), s = sin(uRoll);
  p = vec2(c * p.x + s * p.y, -s * p.x + c * p.y);
  vec2 sc = p / (uScale * D);
  float b = length(sc) * D;
  if (b > uOuter * 1.1 + 1.5) {
    o = vec4(haze(b), 0.0);
    return;
  }

  vec3 cam = vec3(0.0, sin(ELEV), -cos(ELEV)) * D;
  vec3 fw = -normalize(cam);
  vec3 rt = normalize(cross(vec3(0.0, 1.0, 0.0), fw));
  vec3 up = cross(fw, rt);
  vec3 vel = normalize(fw + sc.x * rt + sc.y * up);
  vec3 pos = cam;
  vec3 h = cross(pos, vel);
  float h2 = dot(h, h);

  vec3 col = vec3(0.0);
  float through = 1.0;
  float rmin = 1e4;
  bool caught = false;
  for (int i = 0; i < 200; i++) {
    float r2 = dot(pos, pos);
    float r = sqrt(r2);
    rmin = min(rmin, r);
    float dt = clamp(0.07 * r, 0.02, 1.6);
    vec3 prev = pos;
    vel += -1.5 * h2 * pos / (r2 * r2 * r) * dt;
    pos += vel * dt;
    if (prev.y * pos.y < 0.0) {
      vec4 d = disk(mix(prev, pos, prev.y / (prev.y - pos.y)), normalize(vel));
      col += through * d.rgb;
      through *= 1.0 - d.a;
      if (through < 0.02) break;
    }
    if (dot(pos, pos) < 1.0) {
      caught = true;
      break;
    }
    if (r > D * 1.15 && dot(pos, vel) > 0.0) break;
  }
  if (!caught) {
    col += through * vec3(0.85, 0.82, 1.0) * exp(-max(rmin - 1.5, 0.0) * 7.0) * 1.4 * uBright;
    col += through * haze(rmin);
  }
  o = vec4(1.0 - exp(-col * 1.1), caught ? 1.0 : 1.0 - through);
}`;

const COMPOSITE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uHoleTex;
uniform vec2 uRes;
uniform vec2 uView;
uniform vec2 uHole;
uniform float uLens;
uniform float uTwist;
uniform float uDir;
uniform float uDim;
uniform float uHoleOn;
uniform vec2 uShake;
uniform float uWave;
uniform float uWaveAmp;
uniform float uFlash;
out vec4 o;

vec3 scene(vec2 q) {
  vec2 uv = q / uView;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec3(0.0);
  return texture(uScene, vec2(uv.x, 1.0 - uv.y)).rgb;
}

mat2 rot(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, s, -s, c);
}

void main() {
  vec2 q = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uRes * uView + uShake;
  vec2 rel = q - uHole;
  float d = max(length(rel), 1e-3);
  if (uWaveAmp > 0.0) {
    float w = (d - uWave) / 70.0;
    rel -= rel / d * uWaveAmp * w * exp(-w * w);
    d = max(length(rel), 1e-3);
  }

  // A point lens, with space dragged round after the disk.
  vec2 src = rel * (1.0 - uLens * uLens / (d * d));
  src = rot(-uDir * uTwist * uLens / (d + 0.5 * uLens + 1e-3)) * src;
  vec2 shift = src - rel;
  vec3 bg = vec3(
    scene(uHole + rel + shift * 1.02).r,
    scene(uHole + rel + shift).g,
    scene(uHole + rel + shift * 0.98).b);
  bg *= mix(1.0, smoothstep(uLens * 0.8, uLens * 4.0, d), uDim);

  vec4 h = texture(uHoleTex, gl_FragCoord.xy / uRes) * uHoleOn;
  vec3 col = bg * (1.0 - h.a) + h.rgb + vec3(0.86, 0.82, 1.0) * uFlash;
  o = vec4(col, 1.0);
}`;

// ---- GL plumbing -------------------------------------------------------------------

// Compiles without waiting: the driver can build the shaders in the background
// while the page carries on, and `failure` reports any error once they're done.
function program(gl: Gl, vertex: string, fragment: string) {
  const p = gl.createProgram();
  const stages: [number, string][] = [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ];
  const shaders = stages.map(([type, source]) => {
    const s = gl.createShader(type);
    if (!s) throw new Error('shader');
    gl.shaderSource(s, source);
    gl.compileShader(s);
    gl.attachShader(p, s);
    return s;
  });
  gl.linkProgram(p);
  const slots = new Map<string, WebGLUniformLocation | null>();
  const u = (name: string) => {
    if (!slots.has(name)) slots.set(name, gl.getUniformLocation(p, name));
    return slots.get(name) ?? null;
  };
  const failure = () =>
    gl.getProgramParameter(p, gl.LINK_STATUS)
      ? null
      : [...shaders.map((s) => gl.getShaderInfoLog(s)), gl.getProgramInfoLog(p)].join('\n');
  return { p, u, failure };
}

function linear(gl: Gl) {
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

function target(gl: Gl, w: number, h: number) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  linear(gl);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return { tex, fb, w, h };
}

/** Cuts a w×h area into jittered triangles: rest x, y, centroid x, y, two seeds per vertex. */
function shatter(w: number, h: number, cell: number) {
  const cols = Math.max(2, Math.round(w / cell));
  const rows = Math.max(2, Math.round(h / cell));
  const px = new Float32Array((cols + 1) * (rows + 1));
  const py = new Float32Array((cols + 1) * (rows + 1));
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const k = j * (cols + 1) + i;
      const inner = i > 0 && i < cols && j > 0 && j < rows;
      px[k] = (i / cols) * w + (inner ? (Math.random() - 0.5) * 0.8 * (w / cols) : 0);
      py[k] = (j / rows) * h + (inner ? (Math.random() - 0.5) * 0.8 * (h / rows) : 0);
    }
  }
  const data = new Float32Array(cols * rows * 2 * 3 * 6);
  let o = 0;
  const tri = (a: number, b: number, c: number) => {
    const cx = (px[a] + px[b] + px[c]) / 3;
    const cy = (py[a] + py[b] + py[c]) / 3;
    const s1 = Math.random();
    const s2 = Math.random();
    for (const v of [a, b, c]) {
      data.set([px[v], py[v], cx, cy, s1, s2], o);
      o += 6;
    }
  };
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i;
      const b = a + 1;
      const c = a + cols + 1;
      const d = c + 1;
      if (Math.random() < 0.5) {
        tri(a, b, d);
        tri(a, d, c);
      } else {
        tri(a, b, c);
        tri(b, d, c);
      }
    }
  }
  return data;
}

function rgb(color: string): [number, number, number] {
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return [0.95, 0.94, 0.92];
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}

// ---- page elements fall in (and come back) as whole pieces --------------------------

/** Where a piece of the page sits `e` of the way down its spiral, as a CSS transform. */
function orbitTransform(from: Point, hole: Point, e: number) {
  const rx = from.x - hole.x;
  const ry = from.y - hole.y;
  const r = Math.hypot(rx, ry) * (1 - e);
  const phi = Math.atan2(ry, rx) + DIR * Math.PI * 2 * 0.6 * e ** 1.5;
  let x = r * Math.cos(phi);
  let y = r * Math.sin(phi);
  const c = Math.cos(ROLL);
  const s = Math.sin(ROLL);
  const fx = c * x - s * y;
  const fy = (s * x + c * y) * (1 - (1 - FLAT) * smooth(0.15, 0.85, e));
  x = c * fx + s * fy;
  y = -s * fx + c * fy;

  const len = Math.hypot(x, y) || 1;
  let ax = x / len + 0.75 * DIR * (-y / len - x / len);
  let ay = y / len + 0.75 * (DIR * (x / len) - y / len);
  const al = Math.hypot(ax, ay) || 1;
  ax /= al;
  ay /= al;
  const stretch = 1 + 5 * e * e;
  const shrink = 1 - 0.85 * e * e;
  const k = stretch - 1 / Math.sqrt(stretch);
  const base = 1 / Math.sqrt(stretch);
  const s00 = (base + k * ax * ax) * shrink;
  const s01 = k * ax * ay * shrink;
  const s11 = (base + k * ay * ay) * shrink;
  const spin = 1.2 * e;
  const rc = Math.cos(spin);
  const rs = Math.sin(spin);
  const m00 = s00 * rc + s01 * rs;
  const m01 = -s00 * rs + s01 * rc;
  const m10 = s01 * rc + s11 * rs;
  const m11 = -s01 * rs + s11 * rc;
  return {
    transform: `translate(${hole.x + x - from.x}px, ${hole.y + y - from.y}px) matrix(${m00}, ${m10}, ${m01}, ${m11}, 0, 0)`,
    opacity: e > 0.85 ? Math.max(0, (1 - e) / 0.15) : 1,
  };
}

function centreOf(el: HTMLElement): Point {
  const box = el.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

function fallFrames(from: Point, hole: Point, law: (u: number) => number) {
  return Array.from({ length: 29 }, (_, i) => {
    const u = i / 28;
    return { offset: u, ...orbitTransform(from, hole, law(u)) };
  });
}

// ---- the effect ------------------------------------------------------------------------

export function runBlackHole({
  origin,
  title,
  hero,
  audio,
}: {
  origin: Point;
  title: ParticleTextHandle;
  hero: HTMLElement;
  /** Resumed by the click, so the browser lets it play. */
  audio?: AudioContext | null;
}) {
  if (running || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const backdrop = hero.querySelector<HTMLElement>('.portfolio-hero__backdrop');
  if (!backdrop) return;
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
  if (!gl) return;
  running = true;

  const box = hero.getBoundingClientRect();
  const vw = box.width;
  const vh = box.height;
  const px = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(vw * px);
  canvas.height = Math.round(vh * px);
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    zIndex: '0',
    pointerEvents: 'none',
  });
  const blocker = document.createElement('div');
  Object.assign(blocker.style, { position: 'fixed', inset: '0', zIndex: '3000' });
  document.body.appendChild(blocker);

  const unit = Math.min(vw, vh);
  const full = 0.036 * unit; // px per horizon radius, fully grown
  const centre = { x: vw / 2, y: vh / 2 };
  const start = { x: origin.x - box.left, y: origin.y - box.top };
  const reach = Math.hypot(vw, vh) / 2;

  const holeAt = (t: number): Point => {
    const k = smoother(DRIFT_FROM, DRIFT_TO, t);
    return { x: start.x + (centre.x - start.x) * k, y: start.y + (centre.y - start.y) * k };
  };
  const scaleAt = (t: number) => {
    if (t < BIRTH) return 0;
    let s = 0.18 * smooth(BIRTH, BORN, t) + 0.82 * smoother(BORN, GROWN, t);
    s *= 1 + 0.1 * smooth(GROWN, SWALLOWED, t);
    if (t > EVAPORATE) s *= 1 - clamp01((t - EVAPORATE) / (FLASH - EVAPORATE)) ** 2.5;
    return s * full;
  };

  // ---- GL resources ------------------------------------------------------------------
  const programs = [
    program(gl, SHARD_VERT, SHARD_FRAG),
    program(gl, POINT_VERT, POINT_FRAG),
    program(gl, FULLSCREEN, HOLE_FRAG),
    program(gl, FULLSCREEN, COMPOSITE_FRAG),
  ];
  const [shardProg, pointProg, holeProg, compProg] = programs;
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const compiled = () =>
    !parallel ||
    programs.every((prog) => gl.getProgramParameter(prog.p, parallel.COMPLETION_STATUS_KHR));

  const scene = target(gl, canvas.width, canvas.height);
  // The hole is drawn at full resolution, and only drops resolution if the
  // frame rate does.
  let quality = Math.min(1, Math.sqrt(2.6e6 / (canvas.width * canvas.height)));
  const holeTarget = target(
    gl,
    Math.max(1, Math.round(canvas.width * quality)),
    Math.max(1, Math.round(canvas.height * quality)),
  );
  const resizeHole = () => {
    holeTarget.w = Math.max(1, Math.round(canvas.width * quality));
    holeTarget.h = Math.max(1, Math.round(canvas.height * quality));
    gl.bindTexture(gl.TEXTURE_2D, holeTarget.tex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      holeTarget.w,
      holeTarget.h,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
  };
  const frameTimes: number[] = [];

  const snap = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, snap);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  linear(gl);
  const source = backdrop.querySelector('canvas');
  const sourceBox = source?.getBoundingClientRect();
  const rect = sourceBox
    ? [sourceBox.left - box.left, sourceBox.top - box.top, sourceBox.width, sourceBox.height]
    : [0, 0, vw, vh];

  const shards = shatter(vw, vh, Math.max(14, Math.min(30, unit / 38)));
  const shardVao = gl.createVertexArray();
  gl.bindVertexArray(shardVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, shards, gl.STATIC_DRAW);
  for (let i = 0; i < 3; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 2, gl.FLOAT, false, 24, i * 8);
  }
  const pointVao = gl.createVertexArray();
  gl.bindVertexArray(pointVao);
  const pointBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, pointBuf);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
  const emptyVao = gl.createVertexArray();

  // ---- the air: specks drawn in from all over the page ----------------------------------
  const m = Math.round(Math.max(500, Math.min(1800, (vw * vh) / 1100)));
  const ax = new Float32Array(m);
  const ay = new Float32Array(m);
  const avx = new Float32Array(m);
  const avy = new Float32Array(m);
  const aa = new Float32Array(m);
  const aLive = new Uint8Array(m).fill(1);
  const spawn = (i: number, anywhere: boolean) => {
    if (anywhere) {
      ax[i] = Math.random() * vw;
      ay[i] = Math.random() * vh;
    } else {
      const along = Math.random() * 2 * (vw + vh);
      const side = along < vw ? 0 : along < vw + vh ? 1 : along < 2 * vw + vh ? 2 : 3;
      ax[i] = [along, vw + 4, along - vw - vh, -4][side];
      ay[i] = [-4, along - vw, vh + 4, along - 2 * vw - vh][side];
    }
    aa[i] = 0.25 + 0.5 * Math.random();
  };
  for (let i = 0; i < m; i++) spawn(i, true);

  // ---- once the shaders are ready: borrow the title's dots and set the page moving --------
  const setUp = () => {
    const dots = title.lend();
    const n = dots?.x.length ?? 0;
    const x = new Float32Array(n);
    const y = new Float32Array(n);
    const homeX = new Float32Array(n);
    const homeY = new Float32Array(n);
    const vx = new Float32Array(n);
    const vy = new Float32Array(n);
    const alive = new Uint8Array(n).fill(1);
    for (let i = 0; i < n && dots; i++) {
      x[i] = dots.x[i] - box.left;
      y[i] = dots.y[i] - box.top;
      homeX[i] = dots.homeX[i] - box.left;
      homeY[i] = dots.homeY[i] - box.top;
      const dx = x[i] - start.x;
      const dy = y[i] - start.y;
      const d = Math.hypot(dx, dy) || 1;
      const speed = 250 + Math.random() * 450;
      const spread = (Math.random() - 0.5) * 0.7;
      vx[i] = ((dx / d) * Math.cos(spread) - (dy / d) * Math.sin(spread)) * speed;
      vy[i] = ((dx / d) * Math.sin(spread) + (dy / d) * Math.cos(spread)) * speed;
    }
    const points = new Float32Array((n + 2 * m) * 3);
    gl.bindBuffer(gl.ARRAY_BUFFER, pointBuf);
    gl.bufferData(gl.ARRAY_BUFFER, points.byteLength, gl.DYNAMIC_DRAW);

    // Page elements fall as whole pieces, on the effect's own clock.
    const hole = { x: centre.x + box.left, y: centre.y + box.top };
    const pieces = [...hero.querySelectorAll<HTMLElement>(PIECES)].map((el) => {
      const from = centreOf(el);
      const dist = Math.hypot(from.x - hole.x, from.y - hole.y) / reach;
      const animation = el.animate(fallFrames(from, hole, fallLaw), {
        delay: (FEED + FEED_SPAN * dist ** 0.85) * 1000,
        duration: 2700,
        fill: 'both',
      });
      animation.pause();
      return { el, from, dist, animation, since: 0 };
    });
    const lines = [...hero.querySelectorAll<HTMLElement>('.site-footer__inner')].map((el) => {
      const color = getComputedStyle(el).borderTopColor;
      const animation = el.animate([{ borderTopColor: color }, { borderTopColor: 'transparent' }], {
        delay: (FEED + FEED_SPAN * 0.8) * 1000,
        duration: 1500,
        fill: 'both',
      });
      animation.pause();
      return { el, color, animation, since: 0 };
    });

    const comeBack = () => {
      for (const piece of pieces) {
        piece.animation.cancel();
        piece.animation = piece.el.animate(
          fallFrames(piece.from, hole, (u) => (1 - u) ** 3),
          {
            delay: (0.1 + 0.35 * Math.random() + 0.3 * piece.dist) * 1000,
            duration: 1800,
            fill: 'both',
          },
        );
        piece.animation.pause();
        piece.since = FLASH;
      }
      for (const line of lines) {
        line.animation.cancel();
        line.animation = line.el.animate(
          [{ borderTopColor: 'transparent' }, { borderTopColor: line.color }],
          { delay: 900, duration: 1200, fill: 'both' },
        );
        line.animation.pause();
        line.since = FLASH;
      }
    };
    const sync = (t: number) => {
      for (const item of [...pieces, ...lines])
        item.animation.currentTime = (t - item.since) * 1000;
    };
    const release = () => {
      for (const item of [...pieces, ...lines]) item.animation.cancel();
    };

    return {
      dots,
      n,
      x,
      y,
      homeX,
      homeY,
      vx,
      vy,
      alive,
      points,
      ink: rgb(dots?.color ?? '#f2f0ea'),
      comeBack,
      sync,
      release,
      sound: audio ? blackHoleSound(audio) : null,
    };
  };

  // ---- loop ------------------------------------------------------------------------------
  let sim: ReturnType<typeof setUp> | null = null;
  let warmed = false;
  let t = 0;
  let last = 0;
  let spin = 0;
  let reborn = false;
  let landed = false;

  const abort = (reason: string) => {
    console.warn('black hole:', reason);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    blocker.remove();
    running = false;
  };

  const frame = (now: number) => {
    if (!sim) {
      if (!compiled()) {
        requestAnimationFrame(frame);
        return;
      }
      if (!warmed) {
        const failure = programs.map((prog) => prog.failure()).find(Boolean);
        if (failure) {
          abort(failure);
          return;
        }
        // One tiny draw each, so the first real frame doesn't stall on the driver.
        gl.bindVertexArray(emptyVao);
        gl.bindFramebuffer(gl.FRAMEBUFFER, holeTarget.fb);
        gl.viewport(0, 0, 1, 1);
        gl.useProgram(holeProg.p);
        gl.uniform1f(holeProg.u('uScale'), 1);
        gl.uniform1f(holeProg.u('uOuter'), 14);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.useProgram(compProg.p);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fb);
        gl.useProgram(shardProg.p);
        gl.bindVertexArray(shardVao);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.useProgram(pointProg.p);
        gl.bindVertexArray(pointVao);
        gl.drawArrays(gl.POINTS, 0, 0);
        warmed = true;
        requestAnimationFrame(frame);
        return;
      }
      // The backdrop has drawn this frame by now, so its canvas holds a picture.
      if (source) {
        gl.bindTexture(gl.TEXTURE_2D, snap);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      }
      sim = setUp();
      sim.sound?.burst();
      backdrop.after(canvas);
      backdrop.style.opacity = '0';
      last = now;
    }

    // The clock never jumps more than a tenth of a second, so a stalled frame
    // slows the show down instead of skipping it.
    frameTimes.push(now - last);
    if (frameTimes.length > 12) frameTimes.shift();
    if (
      frameTimes.length === 12 &&
      quality > 0.35 &&
      frameTimes.reduce((a, b) => a + b, 0) / 12 > 24
    ) {
      quality *= 0.8;
      resizeHole();
      frameTimes.length = 0;
    }
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    t += dt;
    const { n, x, y, homeX, homeY, vx, vy, alive, points } = sim;
    const hole = holeAt(t);
    const scale = scaleAt(t);
    const strength = scale / full;
    const horizon = 2.5 * scale;
    const heat = smooth(EVAPORATE, FLASH, t);
    spin += dt * (1 + 7 * heat * heat);

    if (t >= FLASH && !reborn) {
      reborn = true;
      sim.comeBack();
      sim.sound?.flash();
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const speed = 250 + Math.random() * 450;
        x[i] = hole.x;
        y[i] = hole.y;
        vx[i] = Math.cos(a) * speed;
        vy[i] = Math.sin(a) * speed;
        alive[i] = 1;
      }
      // The air goes out with a bang.
      for (let i = 0; i < m; i++) {
        const a = Math.random() * Math.PI * 2;
        const speed = 600 + Math.random() * 1600;
        ax[i] = hole.x;
        ay[i] = hole.y;
        avx[i] = Math.cos(a) * speed;
        avy[i] = Math.sin(a) * speed;
        aLive[i] = 1;
      }
    }
    sim.sync(t);

    const airFade = reborn
      ? 1 - smooth(FLASH, FLASH + 1.4, t)
      : smooth(1.8, 4.5, t) * (1 - smooth(SWALLOWED - 1, SWALLOWED, t));
    sim.sound?.update(dt, {
      strength,
      heat,
      spin,
      air: reborn ? 0 : airFade,
      tear: smooth(FEED - TEAR, FEED + 0.8, t) * (1 - smooth(FEED + FEED_SPAN, SWALLOWED - 0.3, t)),
      feed: smooth(FEED, SWALLOWED, t),
      hush: smooth(SWALLOWED - 0.6, SWALLOWED, t) * (1 - heat),
    });
    if (reborn && !landed && t > FLASH + 1.7) {
      landed = true;
      sim.sound?.settle();
    }
    const steps = Math.max(1, Math.ceil(dt * 120));
    const h = dt / steps;
    for (let step = 0; step < steps; step++) {
      // Title dots: the blast's momentum hands over to the inflow, which sets
      // their motion outright, so nothing can slingshot out of orbit.
      for (let i = 0; i < n; i++) {
        if (!alive[i]) continue;
        if (reborn) {
          vx[i] += (16 * (homeX[i] - x[i]) - 7 * vx[i]) * h;
          vy[i] += (16 * (homeY[i] - y[i]) - 7 * vy[i]) * h;
          x[i] += vx[i] * h;
          y[i] += vy[i] * h;
          continue;
        }
        vx[i] *= Math.exp(-2.2 * h);
        vy[i] *= Math.exp(-2.2 * h);
        let mx = vx[i];
        let my = vy[i];
        const w = smooth(BURST - 0.3, BURST + 1.8, t);
        if (w > 0) {
          const rx = x[i] - hole.x;
          const ry = y[i] - hole.y;
          const d = Math.hypot(rx, ry) + 1e-3;
          if (d < Math.max(horizon * 0.95, 4) || t > SWALLOWED) {
            alive[i] = 0;
            continue;
          }
          const inward =
            (1300 * (0.3 + strength) * (1 + 2.5 * smooth(6, 10.5, t))) / Math.sqrt(Math.max(d, 25));
          const around = inward * (2.2 - 0.9 * smooth(6, 11, t));
          mx += w * ((-rx / d) * inward + DIR * (-ry / d) * around - mx);
          my += w * ((-ry / d) * inward + DIR * (rx / d) * around - my);
        }
        x[i] += mx * h;
        y[i] += my * h;
      }
      // Air.
      if (airFade <= 0) continue;
      for (let i = 0; i < m; i++) {
        if (!aLive[i]) continue;
        if (!reborn) {
          const rx = ax[i] - hole.x;
          const ry = ay[i] - hole.y;
          const d = Math.hypot(rx, ry) + 1e-3;
          if (d < Math.max(horizon, 3)) {
            if (t < SWALLOWED - 1.8) spawn(i, false);
            else aLive[i] = 0;
            continue;
          }
          const inward = (7000 * strength) / Math.sqrt(Math.max(d, 25));
          avx[i] = (-rx / d) * inward + DIR * (-ry / d) * inward * 1.5;
          avy[i] = (-ry / d) * inward + DIR * (rx / d) * inward * 1.5;
        } else {
          avx[i] *= Math.exp(-1.5 * h);
          avy[i] *= Math.exp(-1.5 * h);
        }
        ax[i] += avx[i] * h;
        ay[i] += avy[i] * h;
      }
    }

    let o = 0;
    for (let i = 0; i < n; i++) {
      if (!alive[i]) continue;
      points[o++] = x[i];
      points[o++] = y[i];
      points[o++] = 1;
    }
    const dotCount = o / 3;
    if (airFade > 0) {
      for (let i = 0; i < m; i++) {
        if (!aLive[i]) continue;
        const near = 1 - smooth(80, 600, Math.hypot(ax[i] - hole.x, ay[i] - hole.y));
        points[o++] = ax[i] - avx[i] * 0.045;
        points[o++] = ay[i] - avy[i] * 0.045;
        points[o++] = 0;
        points[o++] = ax[i];
        points[o++] = ay[i];
        points[o++] = aa[i] * airFade * (0.45 + 0.9 * near);
      }
    }
    const airVerts = o / 3 - dotCount;

    // Pass 1: the page as shards, the dots and the air.
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fb);
    gl.viewport(0, 0, scene.w, scene.h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(shardProg.p);
    gl.bindVertexArray(shardVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, snap);
    gl.uniform1i(shardProg.u('uSnap'), 0);
    gl.uniform2f(shardProg.u('uView'), vw, vh);
    gl.uniform4f(shardProg.u('uRect'), rect[0], rect[1], rect[2], rect[3]);
    gl.uniform1f(shardProg.u('uTime'), t);
    gl.uniform2f(shardProg.u('uHole'), hole.x, hole.y);
    gl.uniform2f(shardProg.u('uFocus'), centre.x, centre.y);
    gl.uniform1f(shardProg.u('uReach'), reach);
    gl.uniform1f(shardProg.u('uFeed'), FEED);
    gl.uniform1f(shardProg.u('uSpan'), FEED_SPAN);
    gl.uniform1f(shardProg.u('uTear'), TEAR);
    gl.uniform1f(shardProg.u('uBack'), FLASH + 0.05);
    gl.uniform1f(shardProg.u('uRoll'), ROLL);
    gl.uniform1f(shardProg.u('uFlat'), FLAT);
    gl.uniform1f(shardProg.u('uDir'), DIR);
    gl.drawArrays(gl.TRIANGLES, 0, shards.length / 6);

    gl.useProgram(pointProg.p);
    gl.bindVertexArray(pointVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, pointBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, points, 0, o);
    gl.uniform2f(pointProg.u('uView'), vw, vh);
    if (dotCount) {
      const size = 2 * (sim.dots?.dot ?? 1) * px;
      gl.uniform1f(pointProg.u('uSize'), size + 1);
      gl.uniform1f(pointProg.u('uRound'), 1 / (size + 1));
      gl.uniform3f(pointProg.u('uColor'), sim.ink[0], sim.ink[1], sim.ink[2]);
      gl.drawArrays(gl.POINTS, 0, dotCount);
    }
    if (airVerts) {
      gl.uniform1f(pointProg.u('uRound'), 0);
      gl.uniform3f(pointProg.u('uColor'), 0.72, 0.7, 1.0);
      gl.drawArrays(gl.LINES, dotCount, airVerts);
    }
    gl.disable(gl.BLEND);

    // Pass 2: the hole itself.
    const rPx = holeTarget.w / vw;
    const holeOn = scale * rPx > 0.3;
    gl.bindVertexArray(emptyVao);
    if (holeOn) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, holeTarget.fb);
      gl.viewport(0, 0, holeTarget.w, holeTarget.h);
      gl.useProgram(holeProg.p);
      gl.uniform2f(holeProg.u('uHole'), hole.x * rPx, (vh - hole.y) * rPx);
      gl.uniform1f(holeProg.u('uScale'), scale * rPx);
      gl.uniform1f(holeProg.u('uRoll'), ROLL);
      gl.uniform1f(holeProg.u('uDir'), DIR);
      gl.uniform1f(holeProg.u('uSpin'), spin);
      gl.uniform1f(
        holeProg.u('uBright'),
        0.25 + 0.75 * smooth(BIRTH, 3, t) + 0.35 * smooth(FEED, SWALLOWED, t),
      );
      gl.uniform1f(holeProg.u('uOuter'), 5 + 9 * smooth(BIRTH, GROWN - 1, t));
      gl.uniform1f(holeProg.u('uHeat'), heat);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // Pass 3: the page seen through it.
    const shake =
      t < FLASH
        ? 1.4 * smooth(FEED + 2, SWALLOWED, t) * (1 - smooth(SWALLOWED, EVAPORATE, t)) + 3.5 * heat
        : 4 * (1 - smooth(FLASH, FLASH + 0.8, t));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(compProg.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scene.tex);
    gl.uniform1i(compProg.u('uScene'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, holeTarget.tex);
    gl.uniform1i(compProg.u('uHoleTex'), 1);
    gl.uniform2f(compProg.u('uRes'), canvas.width, canvas.height);
    gl.uniform2f(compProg.u('uView'), vw, vh);
    gl.uniform2f(compProg.u('uHole'), hole.x, hole.y);
    gl.uniform1f(compProg.u('uLens'), 4.2 * scale);
    gl.uniform1f(compProg.u('uTwist'), 1.1 * smooth(BORN, GROWN + 2, t) * (1 - heat));
    gl.uniform1f(compProg.u('uDir'), DIR);
    gl.uniform1f(compProg.u('uDim'), reborn ? 0 : 0.85 * smooth(FEED, SWALLOWED - 1, t));
    gl.uniform1f(compProg.u('uHoleOn'), holeOn ? 1 : 0);
    gl.uniform2f(
      compProg.u('uShake'),
      (Math.random() - 0.5) * 2 * shake,
      (Math.random() - 0.5) * 2 * shake,
    );
    gl.uniform1f(compProg.u('uWave'), (t - FLASH) * 1500);
    gl.uniform1f(compProg.u('uWaveAmp'), reborn ? 26 * (1 - smooth(FLASH, FLASH + 1.5, t)) : 0);
    gl.uniform1f(compProg.u('uFlash'), reborn ? 0.9 * (1 - clamp01((t - FLASH) / 0.9)) ** 2 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Hand back to the live page.
    if (t > SETTLED) {
      const k = smooth(SETTLED, END, t);
      canvas.style.opacity = String(1 - k);
      backdrop.style.opacity = String(k);
    }
    if (t < END) {
      requestAnimationFrame(frame);
      return;
    }
    sim.release();
    sim.sound?.end();
    backdrop.style.opacity = '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    canvas.remove();
    blocker.remove();
    if (sim.dots) {
      for (let i = 0; i < n; i++) {
        x[i] += box.left;
        y[i] += box.top;
      }
      title.restore(x, y);
    }
    running = false;
  };
  requestAnimationFrame(frame);
}

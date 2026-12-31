import type { MapOnScreen } from '../arrival';
import { createProgram, FULL_SCREEN, type GL, type Scene } from './program';

/** How far away the eye is, in radii of the galaxy, and how deep under it the table stands. */
const SPACE = `
const float EYE = 3.2;
const float DROP = 0.62;
uniform vec2 size, middle;
uniform float time, ending, radius, tilt;
`;

/** The table, its light, and the dark around it. */
const TABLE = `#version 300 es
precision highp float;
${SPACE}
uniform float power, cleared;
out vec4 color;

/** Where a point of the screen is on a level plane. The last number is below zero behind the eye. */
vec3 level(vec2 q, float drop) {
  float s = sin(tilt), c = cos(tilt), w = EYE * s + q.y * c;
  float z = (q.y * (EYE + drop * s) - EYE * drop * c) / w;
  return vec3(q.x * (EYE - z * c + drop * s) / EYE, z, w);
}

float line(float away, float width) {
  return smoothstep(width, 0.0, abs(away));
}

void main() {
  vec2 q = (vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) - middle) / radius;
  float width = 3.5 / radius, there = 1.0 - smoothstep(0.0, 0.42, ending);
  const vec3 blue = vec3(0.20, 0.62, 1.0), amber = vec3(1.0, 0.61, 0.21);
  vec3 c = vec3(0.006, 0.010, 0.018)
    + vec3(0.012, 0.035, 0.065) * exp(-dot(q * vec2(0.7, 1.0), q * vec2(0.7, 1.0)) * 1.1);

  vec3 top = level(q, DROP), foot = level(q, DROP + 0.085);
  float r = length(top.xy), a = atan(top.y, top.x), rf = length(foot.xy);
  if (top.z > 0.0) {
    c += vec3(0.02, 0.07, 0.12) * exp(-max(rf - 0.8, 0.0) * 4.5) * power * there;
    float beam = power * (0.85 + 0.15 * sin(time * 23.0) * sin(time * 7.0)), solid = 0.0;
    vec3 t = vec3(0.0);
    if (r < 0.70) {
      solid = 1.0;
      t = vec3(0.004, 0.016, 0.030);
      for (float k = 1.0; k < 6.0; k++) t += blue * line(r - 0.12 * k, width) * (0.35 + 0.1 * k) * beam;
      float tick = abs(fract(a * 72.0 / 6.2831853) - 0.5);
      t += blue * (1.0 - smoothstep(0.0, 0.08, tick)) * step(0.64, r) * step(r, 0.69) * 0.5 * beam;
      t += blue * exp(-r * r * 9.0) * 0.5 * beam + vec3(0.7, 0.9, 1.0) * exp(-r * r * 160.0) * beam;
    } else if (r < 0.84) {
      solid = 1.0;
      float cell = abs(fract(a * 24.0 / 6.2831853) - 0.5);
      t = vec3(0.018, 0.026, 0.038) * (1.1 + 0.5 * sin(a + 1.0));
      t += vec3(0.05, 0.07, 0.09) * line(r - 0.838, width) + vec3(0.04, 0.055, 0.07) * line(r - 0.70, width);
      if (r < 0.82) t += vec3(0.022, 0.03, 0.04) * smoothstep(0.47, 0.44, cell);
      t += amber * smoothstep(0.045, 0.03, cell) * smoothstep(0.02, 0.012, abs(r - 0.76)) * 0.8 * power;
    } else if (rf < 0.84) {
      solid = 1.0;
      float around = atan(foot.y, foot.x), lamp = abs(fract(around * 9.0) - 0.5);
      t = vec3(0.030, 0.040, 0.055) * (0.6 + 0.6 * sin(around));
      t += amber * smoothstep(0.10, 0.06, lamp) * 0.55 * power;
    }
    c = mix(c, t, solid * there);
  }

  // The light that carries the hologram.
  float low = DROP * cos(tilt) * EYE / (EYE + DROP * sin(tilt)), up = clamp((low - q.y) / low, 0.0, 1.0);
  float half_ = mix(0.16, 1.02, up);
  c += vec3(0.12, 0.42, 0.80) * smoothstep(half_, half_ * 0.72, abs(q.x)) * step(q.y, low)
    * smoothstep(-0.05, 0.25, q.y) * 0.17 * power * there * (0.8 + 0.2 * sin(gl_FragCoord.y * 1.2 + time * 9.0));
  color = vec4(c, 1.0) * (1.0 - cleared);
}`;

/** Stars of the hologram, and the markers of the map among them. */
const DOTS_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec4 place;
layout(location = 1) in vec3 tint;
${SPACE}
uniform float ratio, markers, lit;
out vec3 vTint;
out float vLight;

void main() {
  vec3 p;
  float large, own = place.w;
  vTint = tint;
  if (markers < 0.5) {
    float r = place.x, a = place.y - time * 0.10 * (1.0 - ending);
    float born = smoothstep(0.0, 0.5, time * 1.15 - 0.18 - r * 0.75 - own * 0.16);
    p = vec3(cos(a) * r, place.z * (1.0 - 0.9 * ending), sin(a) * r);
    p.y -= (1.0 - born) * (1.0 - born) * 0.5;
    vLight = born * (0.7 + 0.3 * sin(time * (1.0 + own * 4.0) + own * 50.0))
      * (0.30 + 0.62 * pow(own, 3.0)) * (1.0 - smoothstep(0.45, 0.95, ending));
    large = (1.1 + pow(own, 7.0) * 3.6) * 1.6;
  } else {
    // They light up from the middle outwards, and end as large as they are on the map.
    p = vec3(place.x, 0.0, place.y);
    float since = lit - length(p.xz) * 0.30;
    vLight = smoothstep(0.0, 0.16, since - own * 0.06) * (1.0 - smoothstep(0.80, 1.0, ending));
    large = mix(3.4, place.z, smoothstep(0.35, 1.0, ending)) * (1.8 - 0.8 * smoothstep(0.0, 0.35, since)) * 2.2;
  }
  float s = sin(tilt), c = cos(tilt), near = EYE / (EYE - p.z * c - p.y * s);
  vec2 at = middle + radius * near * vec2(p.x, p.z * s - p.y * c);
  gl_Position = vec4(at.x / size.x * 2.0 - 1.0, 1.0 - at.y / size.y * 2.0, 0.0, 1.0);
  gl_PointSize = large * ratio * mix(near, 1.0, ending);
}`;

const DOTS_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vTint;
in float vLight;
uniform float markers, time;
out vec4 color;

void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (markers < 0.5) {
    float a = exp(-d * d * 4.0) - 0.018;
    if (a <= 0.0) discard;
    float scan = 0.82 + 0.18 * sin(gl_FragCoord.y * 1.3 + time * 8.0);
    color = vec4(mix(vTint, vec3(1.0), a * 0.45) * a * vLight * scan, 0.0);
  } else {
    float solid = smoothstep(0.62, 0.46, d);
    float halo = 0.30 * exp(-d * d * 3.0) * (1.0 - smoothstep(0.8, 1.0, d));
    if (solid + halo <= 0.0) discard;
    color = vec4(vTint * (solid + halo), solid) * vLight;
  }
}`;

const NUMBERS_PER_DOT = 7;
const STARS = 44_000;
const ARMS = 4;
/** As tightly as the arms of the galaxy on the map are wound. */
const TWIST = 1.9;

function hologram() {
  const numbers = new Float32Array(STARS * NUMBERS_PER_DOT);
  const spread = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
  for (let i = 0; i < STARS; i++) {
    let r = Math.abs(spread()) * 0.22;
    let a = Math.random() * Math.PI * 2;
    let y = spread() * 0.09 * (1 - r * 3.2);
    if (i >= STARS * 0.2) {
      r = 0.05 + Math.random() ** 0.72 * 0.95;
      const arm = (Math.floor(Math.random() * ARMS) / ARMS) * Math.PI * 2;
      a = arm - TWIST * Math.log(r) + spread() * (Math.random() < 0.72 ? 0.26 : 1.3);
      y = spread() * 0.03;
    }
    const hot = Math.max(0, 1 - r * 2.4);
    const rose = r > 0.2 && Math.random() < 0.05;
    const tint = rose ? [0.75, 0.45, 0.95] : [0.16 + hot * 0.6, 0.55 + hot * 0.33, 1];
    numbers.set([r, a, y, Math.random(), ...tint], i * NUMBERS_PER_DOT);
  }
  return numbers;
}

function createDots(gl: GL, numbers: Float32Array) {
  const dots = gl.createVertexArray();
  gl.bindVertexArray(dots);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, numbers, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, NUMBERS_PER_DOT * 4, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, NUMBERS_PER_DOT * 4, 16);
  gl.bindVertexArray(null);
  return () => {
    gl.bindVertexArray(dots);
    gl.drawArrays(gl.POINTS, 0, numbers.length / NUMBERS_PER_DOT);
    gl.bindVertexArray(null);
  };
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => x ** 3 * (x * (x * 6 - 15) + 10);
const mix = (a: number, b: number, share: number) => a + (b - a) * share;

/** How steeply the table is looked down on. The map is seen from straight above. */
const TILT = 0.36;

/** The galaxy hangs over the table until the map is there. Then it tips over and is the map. */
export function createHolotable(gl: GL): Scene & { arrive: (map: MapOnScreen) => void } {
  const prepareTable = createProgram(gl, FULL_SCREEN, TABLE);
  const prepareDots = createProgram(gl, DOTS_VERTEX, DOTS_FRAGMENT);
  const drawStars = createDots(gl, hologram());
  let map: MapOnScreen | undefined;
  let drawMarkers: (() => void) | undefined;
  return {
    least: 1.25,
    pause: 0.42,
    ending: 1.5,
    arrive(there) {
      map = there;
      if (there.dots.length) drawMarkers = createDots(gl, there.dots);
    },
    draw({ time, ending, arrived, size, ratio }) {
      const share = ease(ending);
      const own = Math.min(size[0] * 0.3, size[1] * 0.48);
      const radius = map ? own * ((map.radius * ratio) / own) ** share : own;
      const middle = [size[0] / 2, size[1] * 0.37].map((from, i) =>
        map ? mix(from, map.middle[i] * ratio, share) : from,
      );
      const tilt = mix(TILT, Math.PI / 2, share);
      const all = { time, ending, size, middle, radius, tilt };
      gl.disable(gl.BLEND);
      prepareTable({ ...all, power: clamp(time / 0.35), cleared: clamp((ending - 0.55) / 0.4) });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      prepareDots({ ...all, ratio, markers: 0, lit: 0 });
      drawStars();
      if (!drawMarkers || arrived < 0) return;
      prepareDots({ ...all, ratio, markers: 1, lit: arrived });
      drawMarkers();
    },
  };
}

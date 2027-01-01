/** How the living galaxy is painted. Its arms turn as one pattern, and all of it shares one clock. */

import { FINE_NOISE, GRID_NOISE } from '@/components/three/noiseGrid';

export const RADIUS = 220;
const ARMS = '4.0';
const TWIST = '1.9';

const octaves = (noise: string, name: string) => /* glsl */ `
  float ${name}(vec2 p, int from, int to) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < to; i++) {
      if (i >= from) v += a * ${noise}(p);
      p = p * 2.07 + 3.1;
      a *= 0.5;
    }
    return v / 0.97;
  }
`;

const NOISE = /* glsl */ `
  ${GRID_NOISE}
  ${octaves('noise', 'octaves')}
  float fbm(vec2 p) {
    return octaves(p, 0, 5);
  }
`;

/** Half the width of the two pictures below, on the map. The gas churns a little past its own edge. */
const REACH = 240;
export const COARSE_SIZE = 1024;
export const CHURN_SIZE = 1024;

/** The coarse noise in the gas that does not change by itself. Painted once. */
export const COARSE = /* glsl */ `
  varying vec2 v;
  ${FINE_NOISE}
  ${octaves('fineNoise', 'octaves')}
  void main() {
    vec2 q = v * ${REACH}.0;
    gl_FragColor = vec4(
      octaves(q * 0.021, 0, 5),
      octaves(q * 0.23, 0, 2),
      octaves(q * 0.2 + 11.0, 0, 1),
      octaves(q * 0.045 + 3.0, 0, 4)
    );
  }
`;

/** How the gas churns at this moment, painted for every frame. Each number takes two channels to be exact enough. */
export const CHURN = /* glsl */ `
  uniform float uTime;
  varying vec2 v;
  ${NOISE}
  void main() {
    vec2 p = v * ${REACH}.0 * 0.021;
    vec2 churn = vec2(fbm(p + uTime * 0.018), fbm(p - uTime * 0.015 + 7.0)) * 255.0;
    gl_FragColor = vec4(floor(churn) / 255.0, fract(churn));
  }
`;

/** Where something is on its own sheet, from -1 to 1. */
export const SHEET = /* glsl */ `
  varying vec2 v;
  void main() {
    v = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const GAS_VERTEX = /* glsl */ `
  varying vec2 v;
  void main() {
    v = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const GAS = /* glsl */ `
  uniform float uTime, uTurn, uLight;
  uniform vec3 uCore, uInner, uMid, uOuter, uRose;
  uniform sampler2D uCoarse, uChurn;
  varying vec2 v;
  ${NOISE}

  void main() {
    float r = length(v) / ${RADIUS}.0;
    if (r > 1.0) discard;
    // Everything is looked up where it was before the wheel turned.
    float c = cos(uTurn), s = sin(uTurn);
    vec2 p = mat2(c, s, -s, c) * v;
    // The gas also churns within the arms.
    vec4 parts = textureLod(uChurn, p / ${REACH * 2}.0 + 0.5, 0.0);
    vec2 churn = parts.xy + parts.zw / 255.0 - 0.5;
    vec2 q = p + churn * 26.0 * smoothstep(0.05, 0.4, r);

    float ang = atan(q.y, q.x), lr = log(max(length(q) / ${RADIUS}.0, 0.004));
    float phase = ang * ${ARMS} - ${TWIST} * lr * ${ARMS};
    float arm = pow(0.5 + 0.5 * cos(phase), 2.2);
    arm = max(arm, pow(0.5 + 0.5 * cos(phase * 2.0 + 1.3), 3.0) * 0.4);
    vec4 rough = textureLod(uCoarse, q / ${REACH * 2}.0 + 0.5, 0.0);
    arm *= 0.3 + 1.25 * rough.r;
    arm *= 0.5 + 1.0 * fbm(q * 0.08 + uTime * 0.02);
    arm *= 0.7 + 0.6 * (rough.g + octaves(q * 0.23, 2, 5));

    // Waves of new stars run outwards along the arms.
    float wave = pow(0.5 + 0.5 * sin(lr * 7.0 - uTime * 0.55), 6.0);
    float knot = pow(rough.b + octaves(q * 0.2 + 11.0, 1, 5), 5.5)
      * pow(rough.a + octaves(q * 0.045 + 3.0, 4, 5), 1.5) * arm
      * smoothstep(0.12, 0.34, r) * (0.5 + 2.6 * wave);
    float breath = 1.0 + 0.07 * sin(uTime * 0.7) + 0.04 * sin(uTime * 1.9);
    float bulge = exp(-r * r * 90.0 / breath), inner = exp(-r * r * 9.0), disc = exp(-r * 1.25);

    float d = disc * (0.07 + 1.35 * arm + knot * 4.0 + arm * wave * 0.3)
      + inner * 0.36 + bulge * 1.15 * breath;
    float dust = pow(0.5 + 0.5 * cos(phase + 0.8), 3.0)
      * smoothstep(0.04, 0.22, r) * smoothstep(1.0, 0.45, r);
    d *= (1.0 - 0.75 * dust) * smoothstep(1.0, 0.62, r);

    vec3 color = mix(uInner, uMid, smoothstep(0.03, 0.38, r));
    color = mix(color, uOuter, smoothstep(0.32, 0.9, r));
    color = mix(color, uRose, clamp(knot * 2.2, 0.0, 0.5));
    color = mix(color, uCore, clamp(bulge * 1.3, 0.0, 1.0));
    gl_FragColor = vec4(color, clamp(d * 0.86, 0.0, 1.0) * uLight);
  }
`;

export const STARS_VERTEX = /* glsl */ `
  /** How far out, where around, how large and a number of its own. */
  attribute vec4 aStar;
  attribute vec3 aTint;
  uniform float uTime, uTurn, uRatio;
  varying vec3 vTint;
  varying float vLight;

  void main() {
    float r = aStar.x;
    // The same speed everywhere, as in real galaxies, so the middle goes round sooner.
    float a = aStar.y - uTime * 2.6 / (r + 16.0);
    float phase = (a + uTurn) * ${ARMS} - ${TWIST} * log(max(r / ${RADIUS}.0, 0.004)) * ${ARMS};
    float arm = pow(0.5 + 0.5 * cos(phase), 2.0);
    float twinkle = 0.72 + 0.28 * sin(uTime * (0.6 + fract(aStar.w * 7.0) * 2.2) + aStar.w * 40.0);
    vLight = (0.18 + 1.05 * arm) * twinkle * (0.35 + 0.65 * aStar.z);
    vTint = mix(aTint, vec3(0.75, 0.88, 1.0), arm * 0.45);
    gl_PointSize = (1.3 + pow(aStar.z, 5.0) * 5.2) * (0.85 + 0.4 * arm) * uRatio;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(cos(a) * r, sin(a) * r, 0.0, 1.0);
  }
`;

export const STARS = /* glsl */ `
  uniform float uLight;
  varying vec3 vTint;
  varying float vLight;

  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = exp(-d * d * 5.0) - 0.007;
    if (a <= 0.0) discard;
    gl_FragColor = vec4(mix(vTint, vec3(1.0), a * 0.5), a * vLight * uLight);
  }
`;

const EVENT = /* glsl */ `
  uniform float uTime, uSeed, uLight;
  uniform vec3 uColor;
  varying vec2 v;
  ${NOISE}
`;

/** A cloud with lightning in it. */
export const STORM = /* glsl */ `
  ${EVENT}
${octaves('fineNoise', 'fineOctaves')}
  void main() {
    float r = length(v);
    if (r > 1.0) discard;
    float beat = floor(uTime * 0.9 + uSeed), f = fract(uTime * 0.9 + uSeed);
    float strike = step(0.55, hash(vec2(beat, uSeed)))
      * (exp(-f * 14.0) + 0.7 * exp(-abs(f - 0.17) * 30.0));
    vec2 at = vec2(hash(vec2(beat, 2.0)), hash(vec2(beat, 5.0))) - 0.5;
    float near = exp(-dot(v - at, v - at) * 7.0);

    vec2 p = v * 2.0 + uSeed + uTime * 0.03, q = v * 2.0 - uSeed;
    float vein = 0.0;
    // Most of a cloud is soft, and only lightning shows a difference. Asking about the strike alone
    // makes some drivers work its random numbers out anew, and the lightning jumps.
    if (strike * near > 0.001) {
      p = v + (vec2(fineOctaves(p, 0, 5), fineOctaves(q, 0, 5)) - 0.5) * 0.9;
      vein = exp(-abs(fineOctaves(p * 4.0 + beat, 0, 5) - 0.5) * 60.0) * near;
    } else {
      p = v + (vec2(fbm(p), fbm(q)) - 0.5) * 0.9;
    }
    float edge = smoothstep(1.0, 0.25, r);
    float gas = smoothstep(0.38, 0.85, fbm(p * 2.6 + uSeed)) * edge;

    vec3 color = mix(uColor, vec3(0.9, 0.95, 1.0), clamp(strike * (near + vein), 0.0, 0.9));
    float a = gas * 0.58 + strike * (gas * near * 1.3 + vein * 0.8) * edge;
    gl_FragColor = vec4(color, a * uLight);
  }
`;

/** Shots in both directions, and where they hit. */
export const BATTLE = /* glsl */ `
  ${EVENT}
  void main() {
    float a = 0.0;
    vec3 c = vec3(0.0);
    for (float i = 0.0; i < 5.0; i++) {
      float k = uTime * 1.5 + i * 0.37 + uSeed, b = floor(k), f = fract(k);
      if (hash(vec2(b, i + uSeed)) < 0.35) continue;
      vec2 p = (vec2(hash(vec2(b, i)), hash(vec2(i, b + 3.0))) * 2.0 - 1.0) * 0.62;
      float turn = hash(vec2(b + 9.0, i)) * 6.283;
      vec2 d = vec2(cos(turn), sin(turn)), q = v - p - d * (f - 0.5) * 0.75;
      float along = dot(q, d), off = dot(q, vec2(-d.y, d.x));
      float bolt = exp(-off * off * 5000.0) * smoothstep(0.1, 0.05, abs(along)) * step(f, 0.55);
      vec2 hit = v - p - d * 0.05;
      float spark = exp(-dot(hit, hit) * 420.0) * exp(-abs(f - 0.6) * 18.0) * 0.4;
      vec3 side = mod(i, 2.0) < 0.5 ? vec3(1.0, 0.25, 0.18) : vec3(0.35, 0.65, 1.0);
      a += bolt * 1.5 + spark;
      c += side * bolt * 1.5 + vec3(1.0, 0.72, 0.4) * spark;
    }
    float fade = smoothstep(1.0, 0.7, length(v));
    gl_FragColor = vec4(c / max(a, 0.001), clamp(a, 0.0, 1.0) * uLight * fade);
  }
`;

export const COMET = /* glsl */ `
  uniform float uThere;
  ${EVENT}
  void main() {
    float x = v.x, w = mix(0.02, 0.32, smoothstep(1.0, -1.0, x)), t = smoothstep(-1.0, 0.92, x);
    float tail = exp(-pow(v.y / w, 2.0) * 3.0) * pow(t, 2.4) * step(x, 0.93)
      * (0.6 + 0.4 * noise(vec2(x * 14.0 + uTime * 8.0, v.y * 6.0)));
    vec2 q = vec2((x - 0.92) * 2.6, v.y);
    float head = exp(-dot(q, q) * 90.0);
    gl_FragColor = vec4(mix(uColor, vec3(1.0), head), (tail * 0.55 + head * 1.4) * uThere * uLight);
  }
`;

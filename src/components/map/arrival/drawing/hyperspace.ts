import { createProgram, FULL_SCREEN, type GL, type Scene } from './program';

/** Stars stretch into lines, lines into the tunnel, and its far end opens onto the map. */
const FRAGMENT = `#version 300 es
precision highp float;
uniform float time, ending;
uniform vec2 size;
out vec4 color;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

// Goes round without a seam: after so many steps to the side it is back where it began.
float noise(vec2 p, float round) {
  p.x *= round;
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = mod(i.x, round), b = mod(i.x + 1.0, round);
  return mix(mix(hash(vec2(a, i.y)), hash(vec2(b, i.y)), f.x),
             mix(hash(vec2(a, i.y + 1.0)), hash(vec2(b, i.y + 1.0)), f.x), f.y);
}

float stars(float r, float around, float pull) {
  float light = 0.0, reach = pow(pull, 3.2) * (0.2 + r * 1.7);
  for (float k = 0.0; k < 3.0; k++) {
    float lanes = 150.0 + k * 120.0, lane = floor(around * lanes), seed = hash(vec2(lane, k));
    float from = 0.03 + seed * 0.95;
    float along = smoothstep(from - 0.004, from, r) * smoothstep(from + reach + 0.007, from, r);
    // As thin near the edge of the screen as in the middle.
    float aside = abs(fract(around * lanes) - 0.5) * 6.2831853 * r / lanes;
    float thick = (0.0011 + 0.0016 * seed * seed) * (1.0 + r * 1.3);
    light += along * smoothstep(thick, thick * 0.25, aside) * step(0.45, hash(vec2(lane, k + 9.0)))
      * (0.35 + 0.9 * seed) * mix(0.55, 1.0, smoothstep(from, from + reach + 0.01, r));
  }
  return light;
}

void main() {
  vec2 v = (gl_FragCoord.xy - size * 0.5) / size.y;
  v += vec2(sin(time * 0.9), cos(time * 0.7)) * 0.012 * smoothstep(0.6, 1.4, time) * (1.0 - ending);
  float r = length(v), around = atan(v.y, v.x) / 6.2831853 + 0.5;
  float inside = smoothstep(0.56, 0.86, time);

  float a = fract(around + 0.05 * sin(time * 0.5) + 0.055 / (r + 0.22)), deep = 0.30 / (r + 0.035);
  float swirl = noise(vec2(a, deep * 0.7 + time * 1.4), 9.0) * 0.9;
  float fog = noise(vec2(fract(a + swirl * 0.05), deep * 1.1 + time * 2.6), 12.0) * 0.55
    + noise(vec2(fract(a - swirl * 0.03), deep * 2.3 + time * 3.6), 34.0) * 0.30
    + noise(vec2(a, deep * 4.2 + time * 5.2), 90.0) * 0.15;
  float lines = pow(noise(vec2(a, deep * 0.42 + time * 3.0), 310.0), 7.0) * 2.6
    + pow(noise(vec2(a, deep * 0.3 + time * 2.2), 120.0), 6.0) * 0.9;

  const vec3 pale = vec3(0.52, 0.80, 1.0);
  vec3 tunnel = mix(vec3(0.008, 0.025, 0.10), vec3(0.05, 0.22, 0.62), smoothstep(0.28, 0.62, fog));
  tunnel = mix(tunnel, pale, smoothstep(0.60, 0.86, fog) * 0.8);
  tunnel *= 0.35 + 0.85 * smoothstep(0.02, 0.5, r);
  tunnel += pale * lines * smoothstep(0.06, 0.55, r) * 0.8;
  tunnel += vec3(0.62, 0.84, 1.0) * (exp(-r * 15.0) * 0.85 + exp(-r * 4.5) * 0.24);
  tunnel *= 1.0 - 0.35 * smoothstep(0.55, 1.05, r);

  float light = min(stars(r, around, smoothstep(0.0, 0.62, time)), 1.0);
  vec3 c = mix(vec3(0.80, 0.90, 1.0) * light, tunnel, inside);
  c += vec3(0.6, 0.82, 1.0) * exp(-pow((time - 0.74) * 7.0, 2.0)) * (0.20 + 0.55 * exp(-r * 3.0));

  float alpha = 1.0;
  if (ending > 0.0) {
    float open = pow(ending, 1.9) * 1.35, fade = 1.0 - smoothstep(0.62, 1.0, ending);
    float ray = 0.75 + 0.5 * noise(vec2(around, 3.0), 90.0);
    c += vec3(0.6, 0.84, 1.0) * fade * (exp(-pow((r - open) * (9.0 - 5.0 * ending), 2.0)) * 0.75 * ray
      + exp(-r * 6.0) * 0.35 * exp(-pow((ending - 0.10) * 9.0, 2.0)));
    alpha = smoothstep(open * 0.45 - 0.02, open + 0.02, r) * fade;
  }
  color = vec4(min(c, 1.0) * alpha, alpha);
}`;

export function createHyperspace(gl: GL): Scene {
  const prepare = createProgram(gl, FULL_SCREEN, FRAGMENT);
  return {
    least: 1.25,
    pause: 0,
    ending: 1,
    draw({ time, ending, size }) {
      prepare({ time, ending, size });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

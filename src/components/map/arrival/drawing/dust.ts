import { createProgram, type GL, type Scene } from './program';

/** The box of dust around the eye, and where the pictures were taken from. */
const VERTEX = `#version 300 es
precision highp float;
const float FOCAL = 1.866;
const vec3 BOX = vec3(9.0, 6.0, 16.0);
layout(location = 0) in vec4 speck;
uniform vec3 heading;
uniform vec2 size;
uniform float gone, reach, ratio, light;
out float vLight, vAside;

vec2 seen(vec3 p) {
  return p.xy / -p.z * FOCAL * vec2(size.y / size.x, 1.0) * 1.0;
}

void main() {
  // It comes towards the ships, and what has passed comes back in front.
  vec3 p = mod(speck.xyz * BOX - heading * gone * (0.7 + 0.6 * speck.w), BOX) - BOX * vec3(0.5, 0.5, 1.0);
  vec3 tail = p + heading * reach * (0.7 + 0.6 * speck.w);
  float fade = smoothstep(-0.5, -1.6, p.z) * smoothstep(-16.0, -11.0, p.z)
    * smoothstep(4.5, 3.4, abs(p.x)) * smoothstep(3.0, 2.2, abs(p.y));
  p.z = min(p.z, -0.4);
  tail.z = min(tail.z, -0.4);
  vec2 a = seen(p) * size * 0.5, b = seen(tail) * size * 0.5, along = b - a;
  vec2 side = normalize(vec2(-along.y, along.x) + 1e-5);
  float end = float(gl_VertexID >> 1), aside = float(gl_VertexID & 1) * 2.0 - 1.0;
  float thick = clamp(4.0 / -p.z, 1.1, 2.8) * ratio;
  vec2 at = mix(a, b, end) + side * aside * thick;
  gl_Position = vec4(at / (size * 0.5), 0.0, 1.0);
  vLight = fade * light * (0.25 + 0.75 * speck.w) * (1.0 - end);
  vAside = aside;
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in float vLight, vAside;
out vec4 color;
void main() {
  float a = vLight * (1.0 - vAside * vAside);
  color = vec4(vec3(0.82, 0.90, 1.0) * a, a * 0.6);
}`;

const SPECKS = 420;
/** Units in a second: at first, while the ships catch up, and from then on. */
const RUSH = 26;
const CRUISE = 9;

/** Dust in space, going past ships in flight. */
export function createDust(gl: GL, heading: [number, number, number]): Scene {
  const prepare = createProgram(gl, VERTEX, FRAGMENT);
  const specks = gl.createVertexArray();
  gl.bindVertexArray(specks);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  const numbers = Float32Array.from({ length: SPECKS * 4 }, () => Math.random());
  gl.bufferData(gl.ARRAY_BUFFER, numbers, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(0, 1);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  let gone = 0;
  let before = 0;
  return {
    least: 0,
    pause: 0,
    ending: 0.75,
    draw({ time, ending, size, ratio }) {
      const speed = CRUISE + (RUSH - CRUISE) * Math.exp(-time * 1.6) + 90 * ending ** 2;
      gone += speed * (time - before);
      before = time;
      const light = Math.min(1, time * 3) * 0.75 * (1 - ending ** 3);
      prepare({ heading, size, ratio, gone, reach: speed * 0.034, light });
      gl.bindVertexArray(specks);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, SPECKS);
    },
  };
}

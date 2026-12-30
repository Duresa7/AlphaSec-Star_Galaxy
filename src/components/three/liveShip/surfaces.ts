import * as THREE from 'three';
import type { ShipTime } from './clock';
import type { ShipLook } from './looks';

export interface SurfaceUniforms {
  uEngineLight: { value: THREE.Color };
  uBayLight: { value: THREE.Color };
  uBay: { value: number };
  uLive: { value: number };
  /** Starlight from below, so the plates of the belly still read. */
  uBelly: { value: number };
}

const ATLAS_LIGHTS = /* glsl */ `
  vec2 at = vEmissiveMapUv;
  // Painted hangar interiors breathe with the bay lights.
  if (at.x > 0.5 && at.x < 0.75 && at.y > 0.5 && at.y < 0.625) totalEmissiveRadiance *= uBay;
  // Painted window rows, used by the light version: rooms drift in brightness.
  if (at.y > 0.75 && at.y < 0.8125 && uMotion * uLive > 0.0) {
    float room = floor(at.x * 41.0) + floor(at.y * 64.0) * 57.0;
    float s = fract(sin(room * 12.9898) * 43758.5453);
    totalEmissiveRadiance *= 0.86 + 0.22 * sin(uTime * (0.10 + 0.23 * s) + s * 40.0);
  }`;

/**
 * Adds two baked light layers to the hull: what the thrusters and the hangar bays
 * would throw onto each vertex, shadows included. The colour and flicker are live,
 * so the glow on the hull follows the flame at no extra cost per engine.
 */
export function patchHull(
  material: THREE.MeshStandardMaterial,
  uniforms: SurfaceUniforms,
  time: ShipTime,
  painted: boolean,
) {
  const own = material.clone();
  own.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, {
      uTime: time.uTime,
      uMotion: time.uMotion,
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aGlow;\nvarying vec2 vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        varying vec2 vGlow;
        uniform vec3 uEngineLight;
        uniform vec3 uBayLight;
        uniform float uBay;
        uniform float uLive;
        uniform float uBelly;
        uniform float uTime;
        uniform float uMotion;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        {
${painted ? '' : ATLAS_LIGHTS}
          // Starlight from below: the belly gets a little fill, so its plates still read.
          float under = max(-inverseTransformDirection(normal, viewMatrix).y, 0.0);
          totalEmissiveRadiance += diffuseColor.rgb * vec3(0.96, 0.99, 1.04) * uBelly * under;
          totalEmissiveRadiance += diffuseColor.rgb
            * (uEngineLight * pow(vGlow.x, 1.5) + uBayLight * vGlow.y * uBay);
        }`,
      );
  };
  own.customProgramCacheKey = () => (painted ? 'live-plates' : 'live-hull');
  return own;
}

const WINDOW_VERTEX = /* glsl */ `
  attribute vec2 aGlow; // seed, width relative to height
  attribute vec4 color;
  varying vec2 vUv;
  varying vec3 vView;
  flat varying vec4 vRoom;
  flat varying vec2 vPane;
  uniform float uTime;
  uniform float uMotion;
  uniform float uLive;
  uniform vec4 uRooms; // shortest shift, extra, share that keep their state, drift
  uniform float uLantern;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  void main() {
    vUv = uv;
    vec4 at = modelViewMatrix * vec4(position, 1.0);
    vView = at.xyz;
    float seed = aGlow.x;
    float lit = color.a;
    vec3 tint = color.rgb / max(max(color.r, max(color.g, color.b)), 1e-4);
    float power = lit > 0.5 ? 0.45 + 0.55 * hash(vec2(seed, 1.0)) : 0.03;
    float live = uMotion * uLive;
    // Fully lit panes are strip lights in a hangar or a bridge, and never switch off.
    bool strip = lit > 0.97;
    if (strip) power = 1.25;
    if (live > 0.0 && !strip) {
      // Every pane has its own long shift. When it ends, a few rooms change state.
      float shift = uRooms.x + uRooms.y * hash(vec2(seed, 2.0));
      float clockAt = uTime / shift + hash(vec2(seed, 3.0));
      float now = floor(clockAt);
      float in_ = smoothstep(0.0, 0.9 / shift, fract(clockAt));
      float keep = uRooms.z;
      float a = hash(vec2(seed, now)) < keep ? power : (lit > 0.5 ? 0.03 : 0.6);
      float b = hash(vec2(seed, now - 1.0)) < keep ? power : (lit > 0.5 ? 0.03 : 0.6);
      power = mix(b, a, in_);
      power *= 1.0 + uRooms.w * sin(uTime * (0.09 + 0.4 * hash(vec2(seed, 4.0))) + seed * 60.0);
      power *= 1.0 - uLantern * (0.13 + 0.08 * sin(uTime * 6.1 + seed * 71.0) + 0.05 * sin(uTime * 11.3 + seed * 29.0));
      // One pane in a couple of hundred has a tired lamp.
      float bad = step(0.995, hash(vec2(seed, 5.0)));
      power *= 1.0 - bad * 0.7 * step(0.6, fract(sin(floor(uTime * 7.0) * 12.9 + seed) * 4375.5));
    }
    vRoom = vec4(tint * power, seed);
    vPane = vec2(strip ? -1.0 : max(aGlow.y * 4.0, 0.3), power);
    gl_Position = projectionMatrix * at;
  }
`;

// Each pane opens onto a small box-shaped room, found by following the view ray
// to its walls. It gives windows real parallax without any more geometry.
const WINDOW_FRAGMENT = /* glsl */ `
  uniform float uCalm;
  varying vec2 vUv;
  varying vec3 vView;
  flat varying vec4 vRoom;
  flat varying vec2 vPane;
  float hash1(float n) { return fract(sin(n * 78.233) * 43758.5453); }
  void main() {
    vec2 dx = dFdx(vUv), dy = dFdy(vUv);
    vec3 px = dFdx(vView), py = dFdy(vView);
    float size = max(length(dx), length(dy));
    float shade = 0.62;
    if (vPane.x < 0.0) shade = 1.0;
    else if (size < 0.22) {
      vec3 T = normalize(px * dy.y - py * dx.y) * sign(dx.x * dy.y - dy.x * dx.y);
      vec3 B = normalize(py * dx.x - px * dy.x) * sign(dx.x * dy.y - dy.x * dx.y);
      vec3 N = cross(T, B);
      vec3 eye = normalize(vView);
      vec3 ray = vec3(dot(eye, T), dot(eye, B), abs(dot(eye, N)));
      vec3 room = vec3(vPane.x, 1.0, 1.5 + hash1(vRoom.w));
      vec3 p = vec3(vUv.x * room.x, vUv.y, 0.0);
      vec3 wall = (step(vec3(0.0), ray) * room - p) / (ray + vec3(1e-5));
      float t = min(wall.x, min(wall.y, wall.z));
      vec3 hit = p + ray * t;
      vec3 at = hit / room;
      float inside;
      if (t == wall.y) {
        // v runs downward on the pane, so small y is the ceiling
        inside = ray.y < 0.0 ? 0.55 + 1.5 * smoothstep(0.16, 0.08, abs(at.x - 0.5)) : 0.22;
      } else if (t == wall.z) {
        float desk = step(0.62, at.y) * step(hash1(floor(at.x * 4.0) + vRoom.w * 9.0), 0.5);
        inside = 0.72 - 0.25 * at.y - 0.45 * desk;
      } else {
        inside = 0.5 - 0.2 * at.y;
      }
      inside *= 1.0 - 0.28 * at.z;
      shade = mix(inside, shade, smoothstep(0.08, 0.22, size));
      vec2 rim = min(vUv, 1.0 - vUv) * vec2(vPane.x, 1.0);
      shade *= smoothstep(0.02, 0.10, min(rim.x, rim.y));
    }
    // A room smaller than a pixel lands on it or misses it as the ship turns, so soften it.
    if (vPane.x > 0.0) shade *= 1.0 - uCalm * smoothstep(0.35, 1.1, size);
    gl_FragColor = vec4(vRoom.rgb * shade * 2.1 + vec3(0.004, 0.005, 0.007), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createWindowMaterial(uniforms: SurfaceUniforms, time: ShipTime, look: ShipLook) {
  return new THREE.ShaderMaterial({
    vertexShader: WINDOW_VERTEX,
    fragmentShader: WINDOW_FRAGMENT,
    uniforms: {
      uTime: time.uTime,
      uMotion: time.uMotion,
      uLive: uniforms.uLive,
      uRooms: { value: new THREE.Vector4(...look.rhythm.rooms) },
      uLantern: { value: look.rhythm.lantern },
      uCalm: { value: look.calm ?? 0 },
    },
  });
}

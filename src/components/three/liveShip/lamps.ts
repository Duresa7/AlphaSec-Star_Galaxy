import * as THREE from 'three';
import type { ShipTime } from './clock';
import { outletSpots, type EnginePoint } from './flames';
import type { ShipLook } from './looks';

export type LampType = 'nav' | 'beacon' | 'strobe' | 'marker' | 'guide';

export interface LampPoint {
  position: THREE.Vector3;
  normal: THREE.Vector3;
  type: LampType;
  size: number;
}

const RHYTHM: Record<LampType, number> = { marker: 0, nav: 1, beacon: 2, strobe: 3, guide: 4 };

// One instanced quad per glow. Mode 0 faces the camera (the lamp), mode 1 lies on
// the hull (its spill), mode 2 is the flare seen when looking into an engine.
const VERTEX = /* glsl */ `
  attribute vec3 aPos;
  attribute vec3 aNormal;
  attribute vec3 aColor;
  attribute vec4 aData; // size, seed, rhythm, mode
  uniform float uTime;
  uniform float uMotion;
  uniform float uHalfHeight;
  uniform vec4 uBeacon; // period, extra period, rise, fall
  uniform vec4 uStrobe; // period, extra period, gap to the second flash or 0, fall
  uniform float uLantern;
  varying vec2 vQuad;
  varying vec3 vColor;
  flat varying float vMode;

  float hash(float n) { return fract(sin(n * 91.3458) * 47453.5453); }

  // Quick to rise, slow to die, like a filament or gas lamp.
  float flash(float t, float rise, float fall) {
    return t < 0.0 ? 0.0 : (t < rise ? t / rise : exp(-(t - rise) / fall));
  }

  float level(float rhythm, float seed) {
    float t = uTime;
    float drift = 0.5 + 0.5 * sin(t * (0.17 + 0.31 * seed) + seed * 50.0);
    // An open flame gutters: three quick waves that never line up.
    float gutter = 1.0 - uLantern * uMotion * (0.20 + 0.10 * sin(t * 7.3 + seed * 91.0)
                 + 0.07 * sin(t * 12.7 + seed * 37.0) + 0.06 * sin(t * 19.1 + seed * 13.0));
    if (rhythm < 0.5) return mix(0.80, 0.68 + 0.24 * drift, uMotion) * gutter;
    if (rhythm < 1.5) return mix(0.90, 0.78 + 0.22 * drift, uMotion);
    if (rhythm < 2.5) {
      float period = uBeacon.x + uBeacon.y * hash(seed + 0.31);
      float at = fract(t / period + seed) * period;
      return mix(0.60, 0.05 + 0.95 * flash(at, uBeacon.z, uBeacon.w), uMotion);
    }
    if (rhythm < 3.5) {
      float period = uStrobe.x + uStrobe.y * hash(seed + 0.77);
      float at = fract(t / period + seed) * period;
      float second = uStrobe.z > 0.0 ? 0.75 * flash(at - uStrobe.z, 0.03, uStrobe.w * 1.33) : 0.0;
      return mix(0.45, max(flash(at, 0.03, uStrobe.w), second), uMotion);
    }
    // Guide lamps: a slow swell travels along the sill.
    float swell = pow(0.5 + 0.5 * sin(t * 1.1 - seed * 6.2831853), 4.0);
    return mix(0.60, 0.42 + 0.45 * swell, uMotion);
  }

  void main() {
    vQuad = position.xy;
    vMode = aData.w;
    float scale = length(modelMatrix[0].xyz);
    vec4 centre = modelViewMatrix * vec4(aPos, 1.0);
    vec3 normal = normalize(mat3(modelViewMatrix) * aNormal);
    vec3 toEye = normalize(-centre.xyz);
    float facing = dot(normal, toEye);
    float size = aData.x * scale;
    float power = aData.w > 1.5 ? 1.0 : level(aData.z, aData.y);
    vec4 view = centre;

    if (aData.w < 0.5) {
      float r = size * 6.0;
      // Never let a lamp shrink below a few pixels: dim it instead of flickering.
      float px = r * projectionMatrix[1][1] * uHalfHeight / max(-centre.z, 0.01);
      float keep = max(px, 3.6);
      power *= smoothstep(-0.25, 0.25, facing) * min(1.0, pow(px / keep, 1.1) + 0.10);
      r *= keep / px;
      view.xyz += toEye * size * 1.4 + normal * size * 0.4;
      view.xy += position.xy * r;
    } else if (aData.w < 1.5) {
      vec3 up = abs(aNormal.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
      vec3 side = normalize(cross(up, aNormal));
      vec3 local = aPos + aNormal * 0.0013
                 + (side * position.x + cross(aNormal, side) * position.y) * aData.x * 13.0;
      view = modelViewMatrix * vec4(local, 1.0);
      power *= 0.42 * smoothstep(0.0, 0.2, facing);
    } else {
      float look = max(facing, 0.0);
      power *= 0.10 + 0.55 * pow(look, 2.5);
      power *= smoothstep(-0.35, 0.05, facing);
      view.xyz += normal * size * 0.55 + toEye * size * 0.6;
      view.xy += position.xy * size * (2.6 + 0.9 * look);
      power *= 1.0 + uMotion * 0.05 * sin(uTime * 15.7 + aData.y * 30.0);
    }
    vColor = aColor * power;
    gl_Position = power < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * view;
  }
`;

const FRAGMENT = /* glsl */ `
  varying vec2 vQuad;
  varying vec3 vColor;
  flat varying float vMode;
  void main() {
    float d = length(vQuad);
    if (d >= 1.0) discard;
    vec3 light;
    if (vMode < 0.5) {
      float bulb = smoothstep(0.24, 0.10, d);
      float halo = pow(1.0 - d, 3.2) * 0.75;
      light = vColor * (halo + bulb) + bulb * dot(vColor, vec3(0.35)) * 0.7;
    } else if (vMode < 1.5) {
      light = vColor * pow(1.0 - d, 2.4) * (1.0 - 0.35 * smoothstep(0.12, 0.0, d));
    } else {
      light = vColor * pow(1.0 - d, 2.6);
    }
    gl_FragColor = vec4(1.0 - exp(-light * 1.6), 1.0);
  }
`;

export function createLamps(
  lamps: LampPoint[],
  engines: EnginePoint[],
  look: ShipLook,
  time: ShipTime,
) {
  const rows: number[][] = [];
  const guides = lamps.filter((lamp) => lamp.type === 'guide').length;
  let guide = 0;
  lamps.forEach((lamp, i) => {
    let color: readonly number[] = look.marker;
    if (lamp.type === 'beacon') color = look.beacon;
    else if (lamp.type === 'strobe') color = [1, 0.98, 0.94];
    // Starboard is the ship's right, which is -X with the nose along +Z.
    else if (lamp.type === 'nav') color = lamp.position.x < 0 ? [0.08, 1, 0.42] : [1, 0.07, 0.05];
    const dim = lamp.type === 'marker' ? 0.7 : lamp.type === 'guide' ? 0.75 : 1.25;
    const seed = lamp.type === 'guide' ? (guide++ / Math.max(guides, 1)) * 7 : (i * 0.7548777) % 1;
    const push = (mode: number) =>
      rows.push([
        ...lamp.position.toArray(),
        ...lamp.normal.toArray(),
        ...color.map((c) => c * dim),
        lamp.size,
        seed,
        RHYTHM[lamp.type],
        mode,
      ]);
    push(1);
    push(0);
  });
  for (const engine of engines) {
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(engine.quaternion);
    const spots = outletSpots(engine);
    const share = (engine.power * (1 - engine.hole)) / Math.sqrt(spots.length);
    for (const [x, y] of spots) {
      const at = new THREE.Vector3(x, y, 0)
        .multiplyScalar(engine.radius)
        .applyQuaternion(engine.quaternion)
        .add(engine.position);
      rows.push([
        ...at.toArray(),
        ...normal.toArray(),
        ...look.flame.body.map((c) => c * share),
        engine.radius,
        (rows.length * 0.618) % 1,
        0,
        2,
      ]);
    }
  }

  const quad = new THREE.PlaneGeometry(2, 2);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.setAttribute('position', quad.getAttribute('position'));
  geometry.instanceCount = rows.length;
  const column = (from: number, count: number) =>
    new THREE.InstancedBufferAttribute(
      new Float32Array(rows.flatMap((row) => row.slice(from, from + count))),
      count,
    );
  geometry.setAttribute('aPos', column(0, 3));
  geometry.setAttribute('aNormal', column(3, 3));
  geometry.setAttribute('aColor', column(6, 3));
  geometry.setAttribute('aData', column(9, 4));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.8);

  const uHalfHeight = { value: 540 };
  const viewport = new THREE.Vector4();
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcColorFactor,
      // Leave the canvas transparent where a flame or lamp only adds light.
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      uniforms: {
        uTime: time.uTime,
        uMotion: time.uMotion,
        uHalfHeight,
        uBeacon: { value: new THREE.Vector4(...look.rhythm.beacon) },
        uStrobe: { value: new THREE.Vector4(...look.rhythm.strobe) },
        uLantern: { value: look.rhythm.lantern },
      },
    }),
  );
  mesh.renderOrder = 4;
  mesh.name = 'live_lamps';
  mesh.raycast = () => {};
  // Half the drawing height in device pixels keeps small lamps steady in any canvas.
  mesh.onBeforeRender = (renderer) => {
    uHalfHeight.value = renderer.getCurrentViewport(viewport).w / 2;
  };
  return mesh;
}

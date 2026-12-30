import * as THREE from 'three';
import { noiseTexture, type ShipTime } from './clock';
import type { FlameLook } from './looks';

export interface EnginePoint {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  /** Radius of the largest circle that fits the outlet. Everything below is in these units. */
  radius: number;
  depth: number;
  /** The outlet is this triangle, grown by `rounding`. A line gives a slot, a point a circle. */
  core: number[];
  rounding: number;
  /** Share of the outlet blocked by a dark centre body. */
  hole: number;
  /** How hard it burns next to the ship's other engines. */
  power: number;
}

/** Places along an outlet that stand in for its light: one if round, more if wide. */
export function outletSpots({ core }: EnginePoint): [number, number][] {
  const [ax, ay, bx, by, cx, cy] = core;
  if (Math.max(...core.map(Math.abs)) < 0.05) return [[0, 0]];
  const spots: [number, number][] = [
    [0, 0],
    [ax * 0.6, ay * 0.6],
    [bx * 0.6, by * 0.6],
  ];
  if (Math.hypot(bx - cx, by - cy) > 0.05) spots.push([cx * 0.6, cy * 0.6]);
  return spots;
}

// Each engine is one instanced box. The fragment shader marches a ray through the
// volume inside it, so the flame has real depth from the side, behind and front.
const VERTEX = /* glsl */ `
  attribute vec4 aEngine; // nozzle depth, length, seed, brightness
  attribute vec4 aCoreA; // outlet triangle, first two corners
  attribute vec4 aCoreB; // third corner, rounding, centre body
  uniform float uWide;
  flat varying vec2 vWide;
  flat varying vec4 vCoreA;
  flat varying vec4 vCoreB;
  uniform float uTime;
  uniform float uMotion;
  uniform float uFlicker;
  varying vec3 vPoint;
  flat varying vec3 vEye;
  flat varying vec4 vEngine;
  flat varying float vInside;
  flat varying float vPower;

  float wave(float t, float s) {
    return 0.45 * sin(t * 13.1 + s) + 0.33 * sin(t * 21.7 + s * 2.3) + 0.22 * sin(t * 34.9 + s * 5.1);
  }

  void main() {
    vEngine = aEngine;
    // The box starts at the nozzle lip, so the hull in front hides it correctly.
    vCoreA = aCoreA;
    vCoreB = aCoreB;
    // Spill grows with the gas, so a wide outlet gets the same margin as a round one.
    vWide = max(max(abs(aCoreA.xy), abs(aCoreA.zw)), abs(aCoreB.xy)) + aCoreB.z + uWide - 1.0;
    vec3 p = vec3(position.xy * vWide, (position.z + 0.5) * aEngine.y);
    mat4 local = modelMatrix * instanceMatrix;
    vEye = (inverse(local) * vec4(cameraPosition, 1.0)).xyz;
    vPoint = p;
    vInside = step(abs(vEye.x), vWide.x) * step(abs(vEye.y), vWide.y)
            * step(0.0, vEye.z) * step(vEye.z, aEngine.y);
    float s = aEngine.z * 40.0;
    float slow = 0.6 * sin(uTime * 0.71 + s) + 0.4 * sin(uTime * 1.93 + s * 1.7);
    vPower = aEngine.w * (1.0 + uMotion * uFlicker * (wave(uTime, s) * 0.55 + slow * 0.45));
    gl_Position = projectionMatrix * viewMatrix * local * vec4(p, 1.0);
    // With the camera in the exhaust only the far walls are drawn; keep them visible.
    if (vInside > 0.5) gl_Position.z = -gl_Position.w * 0.999;
  }
`;

const FRAGMENT = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D uNoise;
  uniform vec4 uFlow;
  uniform vec3 uCore;
  uniform vec3 uBody;
  uniform vec3 uEdge;
  uniform vec4 uShape; // width, spread, turbulence, brightness
  uniform vec4 uJet; // core width, core length, knots, knot spacing
  uniform float uFill;
  uniform float uReach;
  flat varying vec2 vWide;
  flat varying vec4 vCoreA;
  flat varying vec4 vCoreB;
  varying vec3 vPoint;
  flat varying vec3 vEye;
  flat varying vec4 vEngine;
  flat varying float vInside;
  flat varying float vPower;

  float mouthOnly(float z, float mouth) { return z < 0.0 ? mouth : 1.0; }

  float edgeDistance(vec2 p, vec2 a, vec2 b) {
    vec2 e = b - a, v = p - a;
    vec2 q = v - e * clamp(dot(v, e) / max(dot(e, e), 1e-6), 0.0, 1.0);
    return dot(q, q);
  }

  // 0 on the outlet's centre line, 1 at its edge, growing outward from there.
  float across(vec2 p) {
  #ifdef SHAPED
    vec2 a = vCoreA.xy, b = vCoreA.zw, c = vCoreB.xy;
    float d = sqrt(min(min(edgeDistance(p, a, b), edgeDistance(p, b, c)), edgeDistance(p, c, a)));
    vec2 ab = b - a, bc = c - b, ca = a - c, pa = p - a, pb = p - b, pc = p - c;
    float turn = sign(ab.x * bc.y - ab.y * bc.x);
    float inside = min(min(turn * (ab.x * pa.y - ab.y * pa.x), turn * (bc.x * pb.y - bc.y * pb.x)),
                       turn * (ca.x * pc.y - ca.y * pc.x));
    return max((inside > 0.0 ? -d : d) + 1.0 - vCoreB.z, 0.0);
  #else
    return length(p);
  #endif
  }

  vec3 flame(vec3 p, float mouth) {
    float rho = across(p.xy);
    // Outside the ragged edge only a faint halo is left, so skip the noise lookups.
    if (rho > uShape.x * (1.0 + max(uShape.y, 0.0) * max(p.z, 0.0)) * (1.35 + 0.5 * uShape.z))
      return uEdge * exp(-rho * rho * 1.3 - max(p.z, 0.0) * 0.8) * 0.10 * mouthOnly(p.z, mouth);
    float z = p.z;
    // Behind the lip the gas is confined by the bell.
    float bell = mix(0.92, 0.76, clamp(-z / vEngine.x, 0.0, 1.0));
    float wall = z < 0.0 ? smoothstep(bell, bell - 0.10, rho) * mouth : 1.0;
    if (wall <= 0.0) return vec3(0.0);
    float out_ = max(z, 0.0);
    float u = out_ / vEngine.y;

    vec3 q = vec3(p.xy * 0.30, z * 0.11) + vEngine.z * vec3(3.1, 7.7, 1.9);
    float big = texture(uNoise, q - vec3(0.0, 0.0, uFlow.x)).r;
    float small = texture(uNoise, q * 2.3 + vec3(uFlow.w, 0.0, -uFlow.y)).r;
    float n = big * 0.62 + small * 0.38 - 0.5;

    // Ragged body. Turbulence grows as the gas leaves the nozzle.
    float radius = uShape.x * (1.0 + uShape.y * out_) * (1.0 - 0.62 * u * u);
    float s = rho / radius + n * uShape.z * (0.25 + 1.5 * smoothstep(0.0, 2.2, out_));
    float tail = max(1.0 - u - n * uShape.z * 0.35 * u, 0.0);
    float body = exp(-pow(max(s, 0.0), 2.0 * uFill) * 2.4) * tail * sqrt(tail);
    float tongues = 0.55 + uShape.z * 1.5 * max(small - 0.36, 0.0) + (1.0 - uShape.z) * 0.35;

    // Hot core, pinched into knots when the jet is supersonic.
    float neck = uJet.x * (1.0 - 0.7 * u);
    float knot = 0.0;
    if (uJet.z > 0.0) {
      float phase = 6.2831853 * out_ / uJet.w;
      float beat = 0.5 + 0.5 * cos(phase - 3.0);
      knot = beat * beat * beat * exp(-out_ * 0.30);
      neck *= mix(1.0, 0.70 + 0.30 * cos(phase), uJet.z * 0.8);
    }
    float core = exp(-pow(rho / neck, 2.0 * uFill) - out_ / (vEngine.y * uJet.y));
    core *= 1.0 + uJet.z * 2.6 * knot + 0.5 * n;
    core *= smoothstep(1.0, 0.45, u); // a wide outlet must not end in a square edge
    float throat = exp(-(z + vEngine.x) * 2.2) * smoothstep(0.8, 0.2 + 0.5 * (1.0 - 1.0 / uFill), rho);
    // A centre body leaves a dark middle that the gas closes over further out.
    float ring = 1.0;
    if (vCoreB.w > 0.0) {
    #ifdef MOUTH
      float shut = vCoreB.w * (1.0 - smoothstep(1.5, 7.0, z));
    #else
      float shut = vCoreB.w * (1.0 - smoothstep(0.0, 5.5, z));
    #endif
      ring = smoothstep(shut * 0.62, shut * 1.25 + 1e-3, rho);
      float rim = (rho - (0.5 + 0.5 * vCoreB.w)) / 0.22;
      core = mix(core, exp(-rim * rim - out_ * 0.9) * 0.8, 1.0 - smoothstep(0.0, 2.2, z));
    }

  #ifdef MOUTH
    // The mouth burns lower and in the body's colour, so the lit ring of the nozzle shows.
    float open = smoothstep(0.0, 1.5, z);
    float low = mix(MOUTH, 1.0, open);
    core *= low * (0.35 + 0.65 * open);
    throat *= MOUTH * MOUTH;
    body *= low;
  #endif
    float halo = exp(-rho * rho * 1.3 - out_ * 0.8) * 0.10;
    return wall * ring * (uCore * (core * 1.5 + throat * 1.1)
                 + uBody * (body * tongues * 0.85 + core * 0.4)
                 + uEdge * (halo + body * (1.0 - body) * 0.9));
  }

#ifdef SHAPED
  void clipSide(vec2 a, vec2 b, float turn, float margin, vec3 ray, inout float near, inout float far) {
    vec2 e = b - a;
    float len = length(e);
    if (len < 1e-4) return;
    vec2 inward = vec2(-e.y, e.x) * turn / len;
    float start = dot(vEye.xy - a, inward) + margin;
    float rate = dot(ray.xy, inward);
    if (abs(rate) < 1e-5) { if (start < 0.0) far = -1.0; return; }
    float t = -start / rate;
    if (rate > 0.0) near = max(near, t); else far = min(far, t);
  }
#endif

  void main() {
    if (gl_FrontFacing == (vInside > 0.5)) discard;
    vec3 ray = normalize(vPoint - vEye);
    // March only the round part of the box.
    // Gas inside the bell is seen only by rays that pass through its mouth.
    vec2 lip = vEye.xy - ray.xy * vEye.z / (abs(ray.z) < 1e-4 ? 1e-4 : ray.z);
    float mouth = vEye.z > 0.0 && ray.z < 0.0 ? smoothstep(0.95, 0.88, across(lip)) : 0.0;
    vec3 low = vec3(-vWide, mouth > 0.0 ? -vEngine.x * 0.98 : 0.0);
    vec3 high = vec3(vWide, vEngine.y);
    vec3 inv = 1.0 / (ray + vec3(1e-6));
    vec3 a = (low - vEye) * inv;
    vec3 b = (high - vEye) * inv;
    float near = max(max(min(a.x, b.x), min(a.y, b.y)), min(a.z, b.z));
    float far = min(min(max(a.x, b.x), max(a.y, b.y)), max(a.z, b.z));
  #ifdef SHAPED
    // Keep to the outlet's own prism, so no steps are spent in the empty corners.
    vec2 c0 = vCoreA.xy, c1 = vCoreA.zw, c2 = vCoreB.xy;
    float turn = (c1.x - c0.x) * (c2.y - c1.y) - (c1.y - c0.y) * (c2.x - c1.x) < 0.0 ? -1.0 : 1.0;
    float margin = vCoreB.z + uReach;
    clipSide(c0, c1, turn, margin, ray, near, far);
    clipSide(c1, c2, turn, margin, ray, near, far);
    clipSide(c2, c0, turn, margin, ray, near, far);
    if (far <= max(near, 0.0)) discard;
  #else
    // A round jet never reaches the corners of its box.
    float qa = dot(ray.xy, ray.xy);
    float qb = dot(vEye.xy, ray.xy);
    float qc = dot(vEye.xy, vEye.xy) - vWide.x * vWide.x;
    float disc = qb * qb - qa * qc;
    if (disc <= 0.0) discard;
    float root = sqrt(disc);
    near = max(max(near, 0.0), (-qb - root) / max(qa, 1e-5));
    far = min(far, (-qb + root) / max(qa, 1e-5));
  #endif
    if (far <= near) discard;

    near = max(near, 0.0);
    float dt = (far - near) / float(STEPS);
    float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float t = near + dt * dither;
    vec3 sum = vec3(0.0);
    for (int i = 0; i < STEPS; i++) {
      sum += flame(vEye + ray * t, mouth);
      t += dt;
    }
    vec3 light = 1.0 - exp(-sum * dt * uShape.w * vPower * 1.55);
    if (max(light.r, max(light.g, light.b)) < 0.004) discard;
    gl_FragColor = vec4(light, 1.0);
  }
`;

const box = new THREE.BoxGeometry(2, 2, 1);

export function createFlames(
  engines: EnginePoint[],
  look: FlameLook,
  steps: number,
  time: ShipTime,
) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = box.index;
  geometry.setAttribute('position', box.getAttribute('position'));
  const data = new Float32Array(engines.length * 4);
  const coreA = new Float32Array(engines.length * 4);
  const coreB = new Float32Array(engines.length * 4);
  const largest = Math.max(...engines.map((e) => e.radius));
  const wide = Math.min(
    2.1,
    look.width * (1 + Math.max(look.spread, 0) * 2.5) * (1.25 + look.turbulence * 0.55),
  );
  const shaped = engines.some((e) => Math.max(...e.core.map(Math.abs)) > 0.05);
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    defines: {
      ...(shaped ? { STEPS: Math.ceil(steps * 0.67), SHAPED: '' } : { STEPS: steps }),
      // A dim mouth has no bright core to show grain, so fewer steps look the same.
      ...(look.mouth === undefined
        ? {}
        : { STEPS: Math.min(steps, 11), MOUTH: look.mouth.toFixed(3) }),
    },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    // Screen blending: overlapping flames brighten without clipping to flat white.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcColorFactor,
    // Leave the canvas transparent where a flame or lamp only adds light.
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    uniforms: {
      uNoise: { value: noiseTexture() },
      uTime: time.uTime,
      uMotion: time.uMotion,
      uFlow: time.uFlow,
      uFlicker: { value: look.flicker },
      uWide: { value: wide },
      uFill: { value: look.fill },
      uReach: { value: wide - 1 },
      uCore: { value: new THREE.Vector3(...look.core) },
      uBody: { value: new THREE.Vector3(...look.body) },
      uEdge: { value: new THREE.Vector3(...look.edge) },
      uShape: {
        value: new THREE.Vector4(look.width, look.spread, look.turbulence, look.brightness),
      },
      uJet: {
        value: new THREE.Vector4(look.coreWidth, look.coreLength, look.knots, look.knotSpacing),
      },
    },
  });
  const mesh = new THREE.InstancedMesh(geometry, material, engines.length);
  const matrix = new THREE.Matrix4();
  const bounds = new THREE.Box3();
  engines.forEach((engine, i) => {
    const r = engine.radius;
    // Small thrusters burn a little longer for their size than the main drives.
    const small = 1 - r / largest;
    const seed = (i * 0.618034 + 0.137) % 1;
    // A wide outlet burns as long as a round one of the same area.
    const [ax, ay, bx, by, cx, cy] = engine.core;
    const spine = Math.max(
      Math.hypot(ax - bx, ay - by),
      Math.hypot(bx - cx, by - cy),
      Math.hypot(cx - ax, cy - ay),
    );
    const length =
      look.length *
      Math.sqrt(1 + spine * 0.4) *
      (1 + small * 0.25 + (seed - 0.5) * 0.14) *
      (0.6 + 0.4 * engine.power);
    data.set([engine.depth / r, length, seed, engine.power], i * 4);
    coreA.set([ax, ay, bx, by], i * 4);
    coreB.set([cx, cy, engine.rounding, engine.hole], i * 4);
    matrix.compose(engine.position, engine.quaternion, new THREE.Vector3(r, r, r));
    mesh.setMatrixAt(i, matrix);
    const reach = new THREE.Vector3(0, 0, length * 1.1 + spine)
      .applyMatrix4(matrix)
      .sub(engine.position)
      .length();
    bounds.expandByPoint(engine.position.clone().addScalar(reach));
    bounds.expandByPoint(engine.position.clone().subScalar(reach));
  });
  geometry.setAttribute('aEngine', new THREE.InstancedBufferAttribute(data, 4));
  geometry.setAttribute('aCoreA', new THREE.InstancedBufferAttribute(coreA, 4));
  geometry.setAttribute('aCoreB', new THREE.InstancedBufferAttribute(coreB, 4));
  mesh.boundingBox = bounds;
  mesh.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere());
  mesh.renderOrder = 3;
  mesh.name = 'live_flames';
  mesh.raycast = () => {}; // light cannot be clicked
  return mesh;
}

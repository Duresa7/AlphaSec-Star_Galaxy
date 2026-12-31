import * as THREE from 'three';
import type { Lane, LanePoint, Way } from './chart';

/** Shared by all lanes, and written once a frame. */
export const laneClock = { uTime: { value: 0 }, uUnit: { value: 1 } };

/** Half as wide as the strip a lane is drawn on, in pixels. */
const HALF = 12;
const NAME_HALF = 10;
/** How far beside the lane its name is written, in pixels. */
export const BESIDE = 12;

const VERTEX = /* glsl */ `
  attribute vec2 aNormal;
  attribute float aSide;
  attribute float aAlong;
  uniform float uUnit, uHalf, uShift;
  varying float vSide, vAlong;

  void main() {
    vSide = aSide;
    vAlong = aAlong;
    vec3 p = position;
    p.xz += aNormal * (aSide * uHalf + uShift) * uUnit;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

/** A drawn chart: main roads, side roads and tracks, with a slow light running along them. */
const LINE = /* glsl */ `
  uniform float uTime, uUnit, uHalf, uLight, uSeed, uRank;
  uniform vec3 uColor;
  varying float vSide, vAlong;

  float line(float px, float w) {
    return smoothstep(w + 0.8, w - 0.8, px);
  }

  void main() {
    float px = abs(vSide) * uHalf;
    float core = line(px, uRank > 1.5 ? 1.35 : uRank > 0.5 ? 0.85 : 0.6);
    if (uRank < 0.5) core *= step(fract(vAlong / uUnit / 10.0), 0.55);
    float edge = uRank > 1.5 ? line(abs(px - 4.2), 0.35) * 0.35 : 0.0;
    float glow = exp(-px * px / (uRank > 1.5 ? 34.0 : 14.0)) * 0.24;
    float run = exp(-abs(fract(vAlong / 46.0 - uTime * 0.09 + uSeed) - 0.5) * 26.0);
    float a = (core * 0.72 + edge + glow) * (0.62 + run * 1.3);
    gl_FragColor = vec4(mix(uColor, vec3(1.0), core * run * 0.7), a * uLight);
  }
`;

const NAME = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uUnit, uWidth, uAt, uFlip, uLight;
  uniform vec3 uColor;
  varying float vSide, vAlong;

  void main() {
    float u = ((vAlong - uAt) / (uUnit * uWidth)) * uFlip + 0.5;
    if (u < 0.0 || u > 1.0) discard;
    vec4 t = texture2D(uMap, vec2(u, vSide * uFlip * 0.5 + 0.5));
    gl_FragColor = vec4(t.rgb * uColor, t.a * uLight);
  }
`;

const material = (
  fragmentShader: string,
  blending: THREE.Blending,
  uniforms: Record<string, THREE.IUniform>,
) =>
  new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader,
    blending,
    uniforms: { ...laneClock, uLight: { value: 0 }, ...uniforms },
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });

/** These shaders write straight to the screen, so the colour is the one that is seen. */
const seen = (color: string) => ({ value: new THREE.Color(color).convertLinearToSRGB() });

export const lineMaterial = ({ name, rank, total }: Lane) =>
  material(LINE, THREE.AdditiveBlending, {
    uHalf: { value: HALF },
    uShift: { value: 0 },
    // So that the lights on two lanes do not run in step.
    uSeed: { value: (name.length * 7.3 + total) % 1 },
    uRank: { value: rank },
    uColor: seen(rank === 2 ? '#f0b85c' : '#7fb8ea'),
  });

const SHARP = 3;

/** The name as a picture, with a dark edge that keeps it readable over the galaxy. */
export function drawName(canvas: HTMLCanvasElement, { name, rank }: Lane): number {
  const pen = canvas.getContext('2d');
  if (!pen) return 0;
  const size = (rank === 2 ? 13 : 11) * SHARP;
  const text = name.toUpperCase();
  const prepare = () => {
    pen.font = `600 ${size}px Oxanium, Inter, sans-serif`;
    pen.letterSpacing = `${size * 0.12}px`;
  };
  prepare();
  // Changing its size takes a canvas back to where it began.
  canvas.width = Math.ceil(pen.measureText(text).width) + 12 * SHARP;
  canvas.height = 2 * NAME_HALF * SHARP;
  prepare();
  pen.textBaseline = 'middle';
  pen.textAlign = 'center';
  pen.lineWidth = 4 * SHARP;
  pen.lineJoin = 'round';
  pen.strokeStyle = 'rgba(3, 6, 14, 0.9)';
  pen.fillStyle = '#fff';
  pen.strokeText(text, canvas.width / 2, canvas.height / 2);
  pen.fillText(text, canvas.width / 2, canvas.height / 2);
  return canvas.width / SHARP;
}

export const nameMaterial = (lane: Lane, picture: THREE.Texture) =>
  material(NAME, THREE.NormalBlending, {
    uMap: { value: picture },
    uHalf: { value: NAME_HALF },
    uShift: { value: BESIDE },
    uWidth: { value: 1 },
    uAt: { value: 0 },
    uFlip: { value: 1 },
    uColor: seen(lane.rank === 2 ? '#ffd894' : '#b9dcff'),
  });

/** On which side of the lane its name is, so that it is the right way up. */
export const sideOf = ({ tx }: LanePoint) => (tx < 0 ? -1 : 1);

/** Puts the name around a spot on the lane. */
export function setName({ uniforms }: THREE.ShaderMaterial, here: LanePoint) {
  const side = sideOf(here);
  uniforms.uAt.value = here.along;
  uniforms.uFlip.value = side;
  uniforms.uShift.value = BESIDE * side;
}

/** Just under the markers. */
const DEPTH = -2;

/** A strip along the way. How wide it is follows from the zoom. */
export function ribbon({ points }: Way) {
  const [at, normal, side, along]: number[][] = [[], [], [], []];
  const index: number[] = [];
  points.forEach((p, i) => {
    for (const edge of [-1, 1]) {
      at.push(p.x, DEPTH, p.z);
      normal.push(p.tz, -p.tx);
      side.push(edge);
      along.push(p.along);
    }
    const n = i * 2;
    if (i) index.push(n - 2, n - 1, n, n, n - 1, n + 1);
  });
  const strip = new THREE.BufferGeometry();
  strip.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  strip.setAttribute('aNormal', new THREE.Float32BufferAttribute(normal, 2));
  strip.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1));
  strip.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
  strip.setIndex(index);
  return strip;
}

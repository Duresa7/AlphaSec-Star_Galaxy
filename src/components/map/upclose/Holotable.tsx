import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useReducedMotion } from 'framer-motion';
import * as THREE from 'three';
import { iconOf } from '@/data/factionIcons';
import { useFaction } from '../core/hooks';
import { lightOf } from './light';
import { createTableMaterial, MOST_FEET, RING_STEPS } from './tableMaterial';
import type { Targets } from './targets';

/** Where something stands on the table, and how high above it. */
export interface Foot {
  key: string;
  x: number;
  z: number;
  /** Where its stem ends, right under it. */
  top: number;
}

/** A part of the outer ring. Angles go around once from zero to one. */
export interface Arc {
  key: string;
  color: string;
  from: number;
  to: number;
}

const MIDDLE = { away: 0, size: 1.02 };
const REVEAL_SECONDS = 0.7;
const FOOT = { plain: 0.6, marked: 1.6, other: 0.2 };
const ARC = { plain: 0.62, marked: 1.1, other: 0.2 };
const STEM = { plain: 0.4, marked: 1, other: 0.14 };
/** Dark space between two parts of the ring. */
const GAP = 0.004;

/** The icon in the middle half of a picture, so that it fades out nowhere near the edge. */
function drawSign(shape: ReturnType<typeof iconOf>) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.translate(256, 256);
    ctx.scale(11, 11);
    ctx.translate(-12, -12);
    if (shape.line) {
      ctx.lineWidth = shape.width ?? 2;
      ctx.stroke(new Path2D(shape.line));
    }
    if (shape.fill) ctx.fill(new Path2D(shape.fill), 'evenodd');
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

function drawArcs(arcs: Arc[], marked: string | null, data: Uint8Array) {
  const known = arcs.some((arc) => arc.key === marked);
  const light = new THREE.Color();
  data.fill(0);
  for (const { key, color, from, to } of arcs) {
    lightOf(color, light);
    const strong = !known ? ARC.plain : key === marked ? ARC.marked : ARC.other;
    const gap = arcs.length > 1 ? Math.min(GAP, (to - from) / 4) : 0;
    const last = Math.floor((to - gap) * RING_STEPS);
    for (let i = Math.ceil((from + gap) * RING_STEPS); i <= last; i++) {
      const at = (((i % RING_STEPS) + RING_STEPS) % RING_STEPS) * 4;
      data.set(
        [light.r, light.g, light.b].map((part) => Math.min(255, part * 200 * strong)),
        at,
      );
      data[at + 3] = 255;
    }
  }
}

/**
 * The glowing table everything up close stands on: the sign of its side in the middle, a foot and a
 * stem for each ship or planet, and for a planet the ring of who holds how much of it.
 */
export function Holotable({
  targets,
  faction: factionId,
  radius,
  y,
  spin,
  sign: place = MIDDLE,
  feet,
  arcs,
  light = 1,
  arrived = always,
}: {
  targets: Targets;
  faction: string;
  radius: number;
  y: number;
  /** Turns the sign upright for whoever arrives. */
  spin: number;
  /** How far in front of the middle the sign lies, and how large it is, for a radius of one. */
  sign?: { away: number; size: number };
  feet: Foot[];
  arcs?: Arc[];
  light?: number;
  /** The table lights up once whoever comes is nearly there. */
  arrived?: () => boolean;
}) {
  const { icon, barColor } = useFaction(factionId);
  const reduce = useReducedMotion();
  const material = useMemo(createTableMaterial, []);
  const sign = useMemo(() => drawSign(iconOf({ id: factionId, icon })), [factionId, icon]);
  const ring = useMemo(() => {
    const texture = new THREE.DataTexture(new Uint8Array(RING_STEPS * 4), RING_STEPS, 1);
    texture.wrapS = THREE.RepeatWrapping;
    return texture;
  }, []);
  const stems = useMemo(() => {
    const points = feet.flatMap(({ x, z, top }) => [
      new THREE.Vector3(x, top, z),
      new THREE.Vector3(x, y, z),
    ]);
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    geometry.setAttribute(
      'color',
      new THREE.BufferAttribute(new Float32Array(points.length * 3), 3),
    );
    return geometry;
  }, [feet, y]);
  useEffect(() => () => material.dispose(), [material]);
  useEffect(() => () => sign.dispose(), [sign]);
  useEffect(() => () => ring.dispose(), [ring]);
  useEffect(() => () => stems.dispose(), [stems]);

  useEffect(() => {
    if (!arcs) return;
    const draw = () => {
      drawArcs(arcs, targets.mark.key, ring.image.data as Uint8Array);
      ring.needsUpdate = true;
    };
    draw();
    return targets.watch(draw);
  }, [arcs, ring, targets]);

  const shown = useRef(0);
  const tone = useMemo(() => lightOf(barColor), [barColor]);
  // Beside a planet the picture gets its screen colours at the end. Under ships it is drawn straight
  // to the screen and brings them along, or orange would turn red.
  const lines = useMemo(
    () => (light < 1 ? tone : tone.clone().convertLinearToSRGB()),
    [tone, light],
  );
  useFrame((_, dt) => {
    const u = material.uniforms;
    if (arrived()) shown.current = Math.min(1, shown.current + dt / REVEAL_SECONDS);
    const eased = reduce ? Math.ceil(shown.current) : 1 - (1 - shown.current) ** 4;
    u.uTone.value = lines;
    u.uSign.value = sign;
    u.uShares.value = ring;
    u.uShared.value = arcs ? 1 : 0;
    u.uLight.value = light;
    u.uSignAt.value.set(0, -place.away);
    u.uSignSize.value = place.size;
    u.uSpin.value.set(Math.cos(spin), Math.sin(spin));
    u.uReveal.value = eased;
    if (!reduce) u.uTurn.value += dt * 0.012;
    // What is marked stands out by itself, and by the others stepping back a little.
    const { key } = targets.mark;
    const known = feet.some((foot) => foot.key === key);
    const paint = stems.getAttribute('color') as THREE.BufferAttribute;
    const ease = reduce ? 1 : Math.min(1, dt * 12);
    const places = u.uFeet.value as THREE.Vector3[];
    places.forEach((place, i) => {
      if (i >= feet.length) place.z = -1;
    });
    feet.forEach((foot, i) => {
      const state = !known ? 'plain' : foot.key === key ? 'marked' : 'other';
      const bright = STEM[state] * eased;
      for (const end of [i * 2, i * 2 + 1]) {
        paint.setXYZ(end, tone.r * bright, tone.g * bright, tone.b * bright);
      }
      if (i >= MOST_FEET) return;
      const from = Math.max(0, places[i].z);
      // The disc lies down, so its y points away from where z does.
      places[i].set(foot.x / radius, -foot.z / radius, from + (FOOT[state] - from) * ease);
    });
    paint.needsUpdate = true;
  });
  return (
    <>
      <mesh
        position={[0, y, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={radius}
        renderOrder={-1}
        material={material}
      >
        <circleGeometry args={[1, 96]} />
      </mesh>
      <lineSegments geometry={stems} frustumCulled={false}>
        <lineBasicMaterial
          vertexColors
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </lineSegments>
    </>
  );
}

const always = () => true;

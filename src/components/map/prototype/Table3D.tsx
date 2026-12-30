import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useReducedMotion } from 'framer-motion';
import * as THREE from 'three';
import type { Fleet, ShipModelType } from '@/types';
import { iconOf } from '@/data/factionIcons';
import { ESCORT_SIZE, LEAD_SIZE, WING } from '@/utils/formation';
import { useFaction } from '../core/hooks';
import { FLEET_TURN } from '../scene/fleetFit';
import { mapView } from '../scene/mapView';
import { useDirection } from './direction';
import { pointed, shipSpots, spotListeners } from './shipSpots';

/** A few points on the hull of each kind of ship, a unit long: how far out, up, and where. */
const HULL: Record<ShipModelType, [side: number, up: number]> = {
  republic: [0.13, 0.22],
  thranta: [0.12, 0.1],
  valor: [0.14, 0.13],
  sith: [0.44, 0.11],
  terminus: [0.16, 0.08],
  interdictor: [0.12, 0.1],
  hutt: [0.15, 0.13],
};
const outline = (type: ShipModelType, size: number, [x, y, z]: number[]) => {
  const [side, up] = HULL[type];
  return [
    [0, 0, 0.5],
    [side, 0, -0.42],
    [-side, 0, -0.42],
    [0, up, -0.25],
    [0, -up, -0.25],
    [0, 0, -0.5],
  ].map((p) => new THREE.Vector3(x + p[0] * size, y + p[1] * size, z + p[2] * size));
};
const TABLE_Y = -2.9;
const RADIUS = 6;
const WHITE = new THREE.Color('#fff');
/** Turns the sign on the table back towards whoever arrives. */
const SPIN = FLEET_TURN - 0.46;

/** Lives among the ships: says where they are, and draws the holotable under them. */
export default function Table3D({
  fleet,
  lead,
  escorts,
}: {
  fleet: Fleet;
  lead: ShipModelType;
  escorts: ShipModelType[];
}) {
  const direction = useDirection();
  const ref = useRef<THREE.Group>(null);
  const hulls = useMemo(
    () => [
      outline(lead, LEAD_SIZE, [0, 0, 0]),
      ...escorts.map((type, i) => outline(type, ESCORT_SIZE, WING[i])),
    ],
    [lead, escorts],
  );
  const point = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => () => void (shipSpots.all = []), []);
  useFrame(({ camera }) => {
    if (!ref.current) return;
    camera.updateMatrixWorld();
    ref.current.updateWorldMatrix(true, false);
    shipSpots.all = [lead, ...escorts].map((type, i) => {
      const box = { type, left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
      for (const corner of hulls[i]) {
        point.copy(corner).applyMatrix4(ref.current!.matrixWorld).project(camera);
        const x = ((point.x + 1) / 2) * mapView.width;
        const y = ((1 - point.y) / 2) * mapView.height;
        box.left = Math.min(box.left, x);
        box.right = Math.max(box.right, x);
        box.top = Math.min(box.top, y);
        box.bottom = Math.max(box.bottom, y);
      }
      return box;
    });
    for (const listener of spotListeners) listener();
  });
  return (
    <group ref={ref}>
      {direction === 'holotable' && <Table fleet={fleet} lead={lead} escorts={escorts} />}
    </group>
  );
}

const vertex = /* glsl */ `
  varying vec2 vAt;
  void main() {
    vAt = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
// One flat disc. Every line keeps about the same width on screen, however far it is.
const fragment = /* glsl */ `
  uniform vec3 uTone;
  uniform float uReveal;
  uniform float uTurn;
  uniform float uRadius;
  uniform sampler2D uSign;
  uniform vec2 uSpin;
  uniform vec3 uFeet[6];
  varying vec2 vAt;
  float ring(float r, float at, float px) { return 1.0 - smoothstep(px * 0.6, px * 1.7, abs(r - at)); }
  void main() {
    float r = length(vAt) / uRadius;
    if (r > min(uReveal, 0.992)) discard;
    float px = fwidth(r) + 0.0004;
    float angle = atan(vAt.y, vAt.x);
    float line = ring(r, 0.985, px) + ring(r, 0.90, px) * 0.55 + ring(r, 0.62, px) * 0.4 + ring(r, 0.34, px) * 0.4;
    // Short marks between the two outer rings, going round as slowly as a clock.
    float marks = abs(fract((angle + uTurn) * 72.0 / 6.2831853) - 0.5);
    float markPx = fwidth(vAt.x) + fwidth(vAt.y);
    line += step(0.90, r) * step(r, 0.945) * (1.0 - smoothstep(0.05, 0.05 + markPx * 1.2, marks)) * 0.7;
    // Four spokes.
    float spoke = min(abs(vAt.x), abs(vAt.y)) / uRadius;
    line += step(0.62, r) * step(r, 0.90) * (1.0 - smoothstep(px * 0.6, px * 1.7, spoke)) * 0.35;
    vec2 turned = vec2(vAt.x * uSpin.x - vAt.y * uSpin.y, vAt.x * uSpin.y + vAt.y * uSpin.x);
    vec2 uv = turned / (uRadius * 1.02) + 0.5;
    float sign = texture2D(uSign, uv).a * step(r, 0.6);
    float feet = 0.0;
    for (int i = 0; i < 6; i++) {
      if (uFeet[i].z < 0.0) continue;
      float d = distance(vAt, uFeet[i].xy) / uRadius;
      feet += (ring(d, 0.045, px) + (1.0 - smoothstep(0.0, 0.05, d)) * 0.35) * uFeet[i].z;
    }
    float edge = smoothstep(uReveal, uReveal - 0.06, r);
    float glow = 0.05 + 0.10 * smoothstep(0.4, 1.0, r);
    float a = (line * 0.6 + sign * 0.15 + feet * 0.85 + glow * 0.8) * mix(1.0, edge, step(uReveal, 0.999));
    gl_FragColor = vec4(uTone * a, 1.0);
  }
`;

function signTexture(shape: ReturnType<typeof iconOf>) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  // The icon in the middle half, turned so that it is upright for whoever arrives.
  ctx.translate(256, 256);
  ctx.scale(11, 11);
  ctx.translate(-12, -12);
  if (shape.line) {
    ctx.lineWidth = shape.width ?? 2;
    ctx.stroke(new Path2D(shape.line));
  }
  if (shape.fill) ctx.fill(new Path2D(shape.fill), 'evenodd');
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

function Table({
  fleet,
  lead,
  escorts,
}: {
  fleet: Fleet;
  lead: ShipModelType;
  escorts: ShipModelType[];
}) {
  const faction = useFaction(fleet.faction);
  const { icon, barColor } = faction;
  const reduce = useReducedMotion();
  const sign = useMemo(
    () => signTexture(iconOf({ id: fleet.faction, icon })),
    [fleet.faction, icon],
  );
  useEffect(() => () => sign.dispose(), [sign]);
  const uniforms = useMemo(
    () => ({
      uTone: { value: new THREE.Color() },
      uReveal: { value: 0 },
      uTurn: { value: 0 },
      uRadius: { value: RADIUS },
      uSign: { value: sign as THREE.Texture },
      uSpin: { value: new THREE.Vector2(Math.cos(SPIN), Math.sin(SPIN)) },
      uFeet: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0, 0, -1)) },
    }),
    // The uniforms live as long as the table. What is in them changes below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const stems = useMemo(() => {
    const ships = [[0, 0, 0], ...WING.slice(0, escorts.length)];
    const points = ships.flatMap(([x, y, z], i) => [
      new THREE.Vector3(x, y - (i ? 0.42 : 0.9), z),
      new THREE.Vector3(x, TABLE_Y, z),
    ]);
    return new THREE.BufferGeometry().setFromPoints(points);
  }, [escorts]);
  useEffect(() => () => stems.dispose(), [stems]);
  const stemPaint = useRef<THREE.LineBasicMaterial>(null);
  const shown = useRef(0);
  const disc = useRef<THREE.ShaderMaterial>(null);
  useFrame((_, dt) => {
    const u = disc.current?.uniforms;
    if (!u) return;
    // Bright enough to be light, whatever colour the faction has.
    const tone = (u.uTone.value as THREE.Color).set(barColor);
    const hsl = tone.getHSL({ h: 0, s: 0, l: 0 });
    tone.setHSL(hsl.h, hsl.s, Math.max(hsl.l, 0.5));
    // Pure blue is dark to the eye however strong it is, so it gets some white.
    const seen = tone.r * 0.21 + tone.g * 0.72 + tone.b * 0.07;
    if (seen < 0.2) tone.lerp(WHITE, (0.2 - seen) / (1 - seen));
    u.uSign.value = sign;
    if (mapView.remaining < 0.35) shown.current = Math.min(1, shown.current + dt / 0.7);
    const eased = 1 - (1 - shown.current) ** 4;
    u.uReveal.value = reduce ? shown.current && 1 : eased;
    if (!reduce) u.uTurn.value += dt * 0.012;
    const types = [lead, ...escorts];
    for (let i = 0; i < 6; i++) {
      const foot = (u.uFeet.value as THREE.Vector3[])[i];
      if (i >= types.length) foot.z = -1;
      else {
        const [x, , z] = i ? WING[i - 1] : [0, 0, 0];
        const wanted = pointed.type === null ? 0.6 : pointed.type === types[i] ? 1.6 : 0.2;
        const from = foot.z < 0 ? 0 : foot.z;
        // The disc lies down, so its y points away from the ships' z.
        foot.set(x, -z, from + (wanted - from) * Math.min(1, dt * 12));
      }
    }
    if (stemPaint.current) {
      stemPaint.current.color.copy(tone);
      stemPaint.current.opacity = 0.42 * eased;
    }
  });
  return (
    <>
      <mesh position={[0, TABLE_Y, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={-1}>
        <circleGeometry args={[RADIUS, 96]} />
        <shaderMaterial
          ref={disc}
          uniforms={uniforms}
          vertexShader={vertex}
          fragmentShader={fragment}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <lineSegments geometry={stems}>
        <lineBasicMaterial
          ref={stemPaint}
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </lineSegments>
    </>
  );
}

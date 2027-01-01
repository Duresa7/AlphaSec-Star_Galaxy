import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useReducedMotion } from 'framer-motion';
import * as THREE from 'three';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { createPainting, usePainting } from '@/components/three/noiseGrid';
import {
  BATTLE,
  CHURN,
  CHURN_SIZE,
  COARSE,
  COARSE_SIZE,
  COMET,
  GAS,
  GAS_VERTEX,
  RADIUS,
  SHEET,
  STARS,
  STARS_VERTEX,
  STORM,
} from './galaxyShaders';
import { markerFaction } from './markers';

export interface GalaxyColors {
  core: string;
  inner: string;
  mid: string;
  outer: string;
  /** Where stars are being born. */
  rose: string;
}

/** One clock and one light for everything here, written once a frame. */
interface Shared {
  uTime: { value: number };
  uTurn: { value: number };
  uLight: { value: number };
  uGrid: { value: THREE.Texture };
}

/** Seconds for the arms to go round once. */
const TURN_SECONDS = 260;
const TURN = (Math.PI * 2) / TURN_SECONDS;
const STAR_COUNT = 15000;

const color = (hex: string) => ({ value: new THREE.Color(hex) });
/** Spread around zero, most of it close by. */
const loose = () =>
  Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(Math.PI * 2 * Math.random());

function useMaterial(make: () => THREE.ShaderMaterial, deps: React.DependencyList) {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `make` is written out where it is used
  const material = useMemo(make, deps);
  useEffect(() => () => material.dispose(), [material]);
  return material;
}

function starField() {
  const star = new Float32Array(STAR_COUNT * 4);
  const tint = new Float32Array(STAR_COUNT * 3);
  const paint = new THREE.Color();
  for (let i = 0; i < STAR_COUNT; i++) {
    const r = Math.random() < 0.2 ? Math.abs(loose()) * 26 : Math.sqrt(Math.random()) * 225;
    star.set([r, Math.random() * Math.PI * 2, Math.random(), Math.random()], i * 4);
    // Old golden stars in the middle, young blue ones further out.
    paint.set(Math.random() < (r < 45 ? 0.75 : 0.18) ? '#ffd9a8' : '#c4d8ff');
    paint.toArray(tint, i * 3);
  }
  const field = new THREE.BufferGeometry();
  // Three asks for positions, but where a star is follows from the time.
  field.setAttribute('position', new THREE.BufferAttribute(new Float32Array(STAR_COUNT * 3), 3));
  field.setAttribute('aStar', new THREE.BufferAttribute(star, 4));
  field.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
  return field;
}

/** The arms turn as one pattern, and stars light up as they stream through them. */
function Wheel({ shared, colors }: { shared: Shared; colors: GalaxyColors }) {
  const { core, inner, mid, outer, rose } = colors;
  const coarse = usePainting(COARSE_SIZE, THREE.RGBAFormat, COARSE);
  const churn = useMemo(
    () => createPainting(CHURN_SIZE, THREE.RGBAFormat, CHURN, { ...shared }),
    [shared],
  );
  useEffect(() => () => churn.dispose(), [churn]);
  useFrame(({ gl }) => churn.paint(gl));
  const gas = useMaterial(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          ...shared,
          uCoarse: { value: coarse },
          uChurn: { value: churn.texture },
          uCore: color(core),
          uInner: color(inner),
          uMid: color(mid),
          uOuter: color(outer),
          uRose: color(rose),
        },
        vertexShader: GAS_VERTEX,
        fragmentShader: GAS,
      }),
    [shared, coarse, churn, core, inner, mid, outer, rose],
  );
  const stars = useMaterial(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        uniforms: { ...shared, uRatio: { value: 1 } },
        vertexShader: STARS_VERTEX,
        fragmentShader: STARS,
      }),
    [shared],
  );
  // Stars keep their size when a slow chip gets a less sharp picture.
  useFrame(({ gl }) => void (stars.uniforms.uRatio.value = gl.getPixelRatio()));
  const field = useMemo(starField, []);
  useEffect(() => () => field.dispose(), [field]);
  return (
    <group position={[0, 0, -1]}>
      <mesh material={gas} renderOrder={-10} frustumCulled={false}>
        <circleGeometry args={[RADIUS, 128]} />
      </mesh>
      <points geometry={field} material={stars} renderOrder={-9} frustumCulled={false} />
    </group>
  );
}

const eventMaterial = (
  shared: Shared,
  fragmentShader: string,
  tint: string,
  seed: number,
  more: Record<string, THREE.IUniform> = {},
) =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    uniforms: { ...shared, uSeed: { value: seed }, uColor: color(tint), ...more },
    vertexShader: SHEET,
    fragmentShader,
  });

/** Where the storm clouds lie at the start: x, y, size and colour. They turn with the arms. */
const CLOUDS: Array<[number, number, number, string]> = [
  [-88, 66, 92, '#8a4dff'],
  [-122, -74, 104, '#ff3f6c'],
  [64, 124, 88, '#a23cff'],
  [146, 50, 78, '#e0409a'],
  [122, -72, 90, '#7a45ff'],
  [2, -128, 84, '#ff4a5e'],
  [-40, 132, 70, '#d23cc8'],
  [-168, 6, 72, '#9a3dff'],
];

function Cloud({ shared, index }: { shared: Shared; index: number }) {
  const [x, y, size, tint] = CLOUDS[index];
  const material = useMaterial(
    () => eventMaterial(shared, STORM, tint, index * 3.7 + 1),
    [shared, tint, index],
  );
  return (
    <mesh material={material} position={[x, y, 0]} renderOrder={-8} frustumCulled={false}>
      <planeGeometry args={[size, size]} />
    </mesh>
  );
}

function Storms({ shared }: { shared: Shared }) {
  const wheel = useRef<THREE.Group>(null);
  useFrame(() => void wheel.current?.rotation.set(0, 0, -shared.uTurn.value));
  return (
    <group ref={wheel}>
      {CLOUDS.map(([x], i) => (
        <Cloud key={x} shared={shared} index={i} />
      ))}
    </group>
  );
}

/** Two fights closer together than this are one. */
const FRONT = 9;
const MOST_FRONTS = 16;
const BATTLE_SIZE = 21;

function Battle({ shared, x, y, seed }: { shared: Shared; x: number; y: number; seed: number }) {
  const material = useMaterial(() => eventMaterial(shared, BATTLE, '#fff', seed), [shared, seed]);
  return (
    <mesh material={material} position={[x, y, 0]} renderOrder={40} frustumCulled={false}>
      <planeGeometry args={[BATTLE_SIZE, BATTLE_SIZE]} />
    </mesh>
  );
}

/** Shooting around the planets that are contested. */
function Battles({ shared }: { shared: Shared }) {
  const systems = useGalaxyDataStore((s) => s.systems);
  const shown = useGalaxyUIStore((s) => s.factionFilters.contested !== false);
  const fronts = useMemo(() => {
    const kept: Array<{ id: string; x: number; z: number }> = [];
    for (const system of systems) {
      if (kept.length === MOST_FRONTS) break;
      if (markerFaction(system) !== 'contested') continue;
      const { x, z } = system.position;
      if (kept.every((k) => Math.hypot(k.x - x, k.z - z) >= FRONT))
        kept.push({ id: system.id, x, z });
    }
    return kept;
  }, [systems]);
  if (!shown) return null;
  return fronts.map(({ id, x, z }, i) => (
    <Battle key={id} shared={shared} x={x} y={-z} seed={i * 1.9} />
  ));
}

const COMET_SECONDS = 9;
const COMET_FLIGHT = 6;
const COMET_SPEED = 62;

/** Crosses the galaxy now and then, each time somewhere else. */
function Comet({ shared, delay }: { shared: Shared; delay: number }) {
  const mesh = useRef<THREE.Mesh>(null);
  const flight = useRef({ round: -1, x: 0, y: 0, heading: 0 });
  const material = useMaterial(
    () => eventMaterial(shared, COMET, '#8fd4ff', delay, { uThere: { value: 0 } }),
    [shared, delay],
  );
  useFrame(() => {
    const time = shared.uTime.value + COMET_SECONDS - delay;
    const round = Math.floor(time / COMET_SECONDS);
    const now = flight.current;
    if (round !== now.round) {
      const from = Math.random() * Math.PI * 2;
      now.round = round;
      now.x = Math.cos(from) * 190;
      now.y = Math.sin(from) * 150;
      now.heading = from + Math.PI + (Math.random() - 0.5) * 0.9;
    }
    const t = time - round * COMET_SECONDS;
    const there = Math.min(1, t) * Math.min(1, Math.max(0, COMET_FLIGHT - t));
    material.uniforms.uThere.value = there;
    if (!mesh.current) return;
    mesh.current.visible = there > 0;
    mesh.current.rotation.z = now.heading;
    mesh.current.position.set(
      now.x + Math.cos(now.heading) * t * COMET_SPEED,
      now.y + Math.sin(now.heading) * t * COMET_SPEED,
      0,
    );
  });
  return (
    <mesh ref={mesh} material={material} renderOrder={-7} frustumCulled={false}>
      <planeGeometry args={[46, 46 * 0.16]} />
    </mesh>
  );
}

/**
 * The galaxy in the new looks: a wheel that turns, with storms in it, shooting where a planet is
 * contested and a comet now and then. For who asked for less motion it is a still picture.
 */
export function LivingGalaxy({
  colors,
  light,
  closeUp,
  grid,
}: {
  colors: GalaxyColors;
  light: number;
  closeUp: boolean;
  grid: THREE.Texture;
}) {
  const still = useReducedMotion() ?? false;
  const shared = useMemo<Shared>(
    () => ({
      uTime: { value: 0 },
      uTurn: { value: 0 },
      uLight: { value: light },
      uGrid: { value: grid },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the light follows every frame
    [grid],
  );
  useFrame((_, dt) => {
    // Held up by loading, it goes on from where it was instead of leaping ahead.
    if (!still) shared.uTime.value += Math.min(dt, 0.05);
    shared.uTurn.value = shared.uTime.value * TURN;
    shared.uLight.value = light;
  }, -1);
  return (
    <group rotation={[-Math.PI / 2, 0, 0]} position={[0, -4, 0]}>
      <Wheel shared={shared} colors={colors} />
      <Storms shared={shared} />
      {!still && !closeUp && (
        <>
          <Comet shared={shared} delay={3} />
          <Comet shared={shared} delay={7.5} />
          <Battles shared={shared} />
        </>
      )}
    </group>
  );
}

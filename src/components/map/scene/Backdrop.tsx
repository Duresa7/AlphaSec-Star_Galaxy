import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { SpiralGalaxy } from '@/components/three/SpiralGalaxy';
import { Starfield } from '@/components/three/Starfield';
import { useNoiseGrid } from '@/components/three/noiseGrid';
import { ProceduralSkybox } from '@/components/three/ProceduralSkybox';
import { ClassicGrid } from './ClassicGrid';
import { SUN_POSITION } from '@/config/lightingConfig';
import { LivingGalaxy, type GalaxyColors } from './LivingGalaxy';
import type { MapLook } from '@/types';

/** How each look colours the galaxy behind it. */
interface SceneTheme {
  background: string;
  /** Null for the galaxy that Classic keeps. */
  living: GalaxyColors | null;
  brightness: number;
  grid: string | null;
}

const THEMES: Record<MapLook, SceneTheme> = {
  classic: { background: '#030308', living: null, brightness: 0.85, grid: null },
  modern: {
    background: '#030308',
    living: {
      core: '#fff1d8',
      inner: '#b9d3ea',
      mid: '#3f74bd',
      outer: '#2b2166',
      rose: '#e58ac0',
    },
    brightness: 1,
    grid: null,
  },
  console: {
    background: '#02060b',
    living: {
      core: '#e2f4ff',
      inner: '#8fcbe8',
      mid: '#25709c',
      outer: '#16305c',
      rose: '#b48ad8',
    },
    brightness: 0.8,
    grid: '#5fb4e0',
  },
};

function Grid({ color }: { color: string }) {
  const ref = useRef<THREE.LineSegments>(null);
  const geometry = useMemo(() => {
    const points: number[] = [];
    for (let i = -10; i <= 10; i++) {
      points.push(i * 20, 0, -200, i * 20, 0, 200, -200, 0, i * 20, 200, 0, i * 20);
    }
    for (const radius of [50, 100, 150, 200]) {
      for (let a = 0; a < 96; a++) {
        const [p, q] = [(a / 96) * Math.PI * 2, ((a + 1) / 96) * Math.PI * 2];
        points.push(Math.cos(p) * radius, 0, Math.sin(p) * radius);
        points.push(Math.cos(q) * radius, 0, Math.sin(q) * radius);
      }
    }
    return new THREE.BufferGeometry().setAttribute(
      'position',
      new THREE.Float32BufferAttribute(points, 3),
    );
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <lineSegments ref={ref} geometry={geometry} position={[0, -4.5, 0]}>
      <lineBasicMaterial color={color} transparent opacity={0.1} depthWrite={false} />
    </lineSegments>
  );
}

/** Up close the galaxy steps back, so that it never outshines the planet in front of it. */
const CLOSE_UP_LIGHT = 0.2;

/** The galaxy as it was before there was a choice of looks. It only sways a little. */
function ClassicGalaxy({ light, grid }: { light: number; grid: THREE.Texture }) {
  const spin = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (spin.current) spin.current.rotation.z = Math.sin(clock.elapsedTime * 0.02) * 0.012;
  });
  return (
    <group renderOrder={-10} ref={spin} rotation={[-Math.PI / 2, 0, 0]} position={[0, -5, 0]}>
      <SpiralGalaxy
        grid={grid}
        radius={220}
        arms={4}
        twist={1.9}
        dust={0.9}
        brightness={light}
        coreColor="#dceefc"
        innerColor="#7fb6cf"
        midColor="#2d5f7a"
        outerColor="#0c1e2e"
      />
      <Starfield
        count={3500}
        shape="disc"
        innerRadius={0}
        outerRadius={250}
        thickness={5}
        sizeRange={[1.4, 4.6]}
        opacity={0.75}
        glow={0.5}
      />
    </group>
  );
}

export function Backdrop({ look, closeUp }: { look: MapLook; closeUp: boolean }) {
  const { background, living, brightness, grid } = THEMES[look];
  const noise = useNoiseGrid();
  const light = brightness * (closeUp ? CLOSE_UP_LIGHT : 1);
  return (
    <>
      <color attach="background" args={[background]} />
      {/* Drawn before everything else, or the haze of the galaxy washes over the markers. */}
      <group renderOrder={-20}>
        <ProceduralSkybox />
      </group>
      {living ? (
        <LivingGalaxy colors={living} light={light} closeUp={closeUp} grid={noise} />
      ) : (
        <ClassicGalaxy light={light} grid={noise} />
      )}
      {grid && !closeUp && <Grid color={grid} />}
      {look === 'classic' && !closeUp && <ClassicGrid />}
    </>
  );
}

export function Lights() {
  return (
    <>
      <ambientLight intensity={0.22} color="#8ea0c8" />
      {/* Same direction the planet shader uses, so ships and planets share one sun. */}
      <directionalLight position={SUN_POSITION} intensity={2.6} color="#fff1dc" />
      <directionalLight position={[-30, -6, -10]} intensity={0.6} color="#7fb0ff" />
      {/* Drawn here rather than from a downloaded lighting file. */}
      <Environment resolution={64} frames={1} environmentIntensity={0.45}>
        <Lightformer form="rect" intensity={2.2} position={[-6, 5, 1]} scale={[7, 3, 1]} />
        <Lightformer form="rect" intensity={0.7} color="#88aaff" position={[6, 1, -5]} scale={6} />
      </Environment>
    </>
  );
}

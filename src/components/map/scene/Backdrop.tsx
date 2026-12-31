import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { SpiralGalaxy } from '@/components/three/SpiralGalaxy';
import { Starfield } from '@/components/three/Starfield';
import { ProceduralSkybox } from '@/components/three/ProceduralSkybox';
import { ClassicGrid } from './ClassicGrid';
import { SUN_POSITION } from '@/config/lightingConfig';
import type { MapLook } from '@/types';

/** How each look colours the galaxy behind it. */
interface SceneTheme {
  background: string;
  galaxy: { core: string; inner: string; mid: string; outer: string; brightness: number };
  grid: string | null;
}

const THEMES: Record<MapLook, SceneTheme> = {
  classic: {
    background: '#030308',
    galaxy: {
      core: '#dceefc',
      inner: '#7fb6cf',
      mid: '#2d5f7a',
      outer: '#0c1e2e',
      brightness: 0.85,
    },
    grid: null,
  },
  modern: {
    background: '#030308',
    galaxy: {
      core: '#fff4e2',
      inner: '#a9cbe6',
      mid: '#3f6fae',
      outer: '#22204e',
      brightness: 0.8,
    },
    grid: null,
  },
  console: {
    background: '#02060b',
    galaxy: {
      core: '#d8f1ff',
      inner: '#6fb9df',
      mid: '#1f5f86',
      outer: '#0a2436',
      brightness: 0.6,
    },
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

export function Backdrop({ look, closeUp }: { look: MapLook; closeUp: boolean }) {
  const theme = THEMES[look];
  const { core, inner, mid, outer, brightness } = theme.galaxy;
  const spin = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (spin.current) spin.current.rotation.z = Math.sin(clock.elapsedTime * 0.02) * 0.012;
  });
  return (
    <>
      <color attach="background" args={[theme.background]} />
      {/* Drawn before everything else, or the haze of the galaxy washes over the markers. */}
      <group renderOrder={-20}>
        <ProceduralSkybox />
      </group>
      <group renderOrder={-10} ref={spin} rotation={[-Math.PI / 2, 0, 0]} position={[0, -5, 0]}>
        <SpiralGalaxy
          radius={220}
          arms={4}
          twist={1.9}
          dust={0.9}
          brightness={brightness * (closeUp ? CLOSE_UP_LIGHT : 1)}
          coreColor={core}
          innerColor={inner}
          midColor={mid}
          outerColor={outer}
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
      {theme.grid && !closeUp && <Grid color={theme.grid} />}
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

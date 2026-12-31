import { useEffect, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { PlanetAppearance } from '@/types';
import { isDetailed } from '@/components/three/worlds/bake';
import { DetailedPlanet } from '@/components/three/worlds/DetailedPlanet';
import {
  ATMOSPHERE_SHELL,
  CLOUD_SHELL,
  RING_INNER,
  RING_OUTER,
  RING_TILT,
  createAtmosphereMaterial,
  createCloudMaterial,
  createRingMaterial,
  createSurfaceMaterial,
  planetLayers,
  updateAtmosphereMaterial,
  updateCloudMaterial,
  updateRingMaterial,
  updateSurfaceMaterial,
} from '@/components/three/proceduralPlanetMaterial';

interface ProceduralPlanetProps {
  appearance: PlanetAppearance;
  radius?: number;
  rotate?: boolean;
  /** Lower this where the planet covers few pixels, such as a map marker. */
  detail?: number;
  /** Runs once a planet with real relief is there in full. The others always are. */
  onReady?: () => void;
}

export function ProceduralPlanet({ onReady, ...props }: ProceduralPlanetProps) {
  const { appearance } = props;
  if (!isDetailed(appearance)) return <PlainPlanet {...props} />;
  return (
    <DetailedPlanet
      {...props}
      appearance={appearance}
      onReady={onReady}
      waiting={<PlainPlanet {...props} />}
    />
  );
}

function PlainPlanet({
  appearance,
  radius = 1,
  rotate = true,
  detail = 64,
}: Omit<ProceduralPlanetProps, 'onReady'>) {
  const surfaceRef = useRef<THREE.Mesh>(null);
  const cloudRef = useRef<THREE.Mesh>(null);

  const [surfaceMaterial] = useState(() => createSurfaceMaterial(appearance));
  const [cloudMaterial] = useState(() => createCloudMaterial(appearance));
  const [atmosphereMaterial] = useState(() => createAtmosphereMaterial(appearance));
  const [ringMaterial] = useState(() => createRingMaterial(appearance));

  useEffect(() => {
    updateSurfaceMaterial(surfaceMaterial, appearance);
    updateCloudMaterial(cloudMaterial, appearance);
    updateAtmosphereMaterial(atmosphereMaterial, appearance);
    updateRingMaterial(ringMaterial, appearance);
  }, [appearance, surfaceMaterial, cloudMaterial, atmosphereMaterial, ringMaterial]);

  useEffect(
    () => () => {
      surfaceMaterial.dispose();
      cloudMaterial.dispose();
      atmosphereMaterial.dispose();
      ringMaterial.dispose();
    },
    [surfaceMaterial, cloudMaterial, atmosphereMaterial, ringMaterial],
  );

  useFrame((_, delta) => {
    if (!rotate) return;
    if (surfaceRef.current) surfaceRef.current.rotation.y += delta * 0.06;
    // Clouds drift slightly faster than the surface so the deck reads as weather.
    if (cloudRef.current) cloudRef.current.rotation.y += delta * 0.085;
  });

  const shown = planetLayers(appearance);

  const cloudDetail = Math.round(detail * 0.75);
  const shellDetail = Math.round(detail * 0.5);

  return (
    <group scale={radius}>
      <mesh ref={surfaceRef}>
        <sphereGeometry args={[1, detail, detail]} />
        <primitive object={surfaceMaterial} attach="material" />
      </mesh>

      {shown.clouds && (
        <mesh ref={cloudRef}>
          <sphereGeometry args={[CLOUD_SHELL, cloudDetail, cloudDetail]} />
          <primitive object={cloudMaterial} attach="material" />
        </mesh>
      )}

      {shown.atmosphere && (
        <mesh>
          <sphereGeometry args={[ATMOSPHERE_SHELL, shellDetail, shellDetail]} />
          <primitive object={atmosphereMaterial} attach="material" />
        </mesh>
      )}

      {shown.rings && (
        <mesh rotation={RING_TILT}>
          <ringGeometry args={[RING_INNER, RING_OUTER, detail * 2]} />
          <primitive object={ringMaterial} attach="material" />
        </mesh>
      )}
    </group>
  );
}

import { useRef, useMemo } from 'react';
import * as THREE from 'three';
import { usePlanetModel } from '@/utils/planetModels';

interface PlanetModelProps {
  planetId: string;
  position: THREE.Vector3;
  scale?: number;
  rotation?: [number, number, number];
}

export function PlanetModel({
  planetId,
  position,
  scale = 1,
  rotation = [0, 0, 0],
}: PlanetModelProps) {
  const groupRef = useRef<THREE.Group>(null);

  const { scene } = usePlanetModel(planetId);
  const clonedScene = useMemo(() => scene.clone(), [scene]);

  return (
    <group ref={groupRef} position={position} rotation={rotation} scale={scale}>
      <primitive object={clonedScene} />
    </group>
  );
}

import { useRef, useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { getPlanetModelPath } from '@/utils/planetModels';

const CIVILIAN_MODEL_PATHS = [
  '/models/ships/civilian_freighter.glb',
  '/models/ships/civilian_corvette.glb',
  '/models/ships/civilian_transport.glb',
];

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

  const modelPath = getPlanetModelPath(planetId);
  const { scene } = useGLTF(modelPath);
  const clonedScene = useMemo(() => scene.clone(), [scene]);

  return (
    <group ref={groupRef} position={position} rotation={rotation} scale={scale}>
      <primitive object={clonedScene} />
    </group>
  );
}

for (const path of CIVILIAN_MODEL_PATHS) useGLTF.preload(path);

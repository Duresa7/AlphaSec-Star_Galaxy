import { useRef, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import type { ShipModelType } from '@/types';
import { shipCatalog, shipOfModel } from '@/data/shipCatalog';
import { getPlanetModelPath } from '@/utils/planetModels';

const CIVILIAN_MODEL_PATHS = [
  '/models/ships/civilian_freighter.glb',
  '/models/ships/civilian_corvette.glb',
  '/models/ships/civilian_transport.glb',
];

interface ShipModelProps {
  type: ShipModelType;
  position: THREE.Vector3;
  scale?: number;
  rotation?: [number, number, number];
  detail?: 'light' | 'full';
}

export function ShipModel({
  type,
  position,
  scale = 0.5,
  rotation = [0, 0, 0],
  detail = 'full',
}: ShipModelProps) {
  const groupRef = useRef<THREE.Group>(null);
  const modelPath = shipOfModel(type).model[detail];

  const { scene } = useGLTF(modelPath);

  const clonedScene = useMemo(() => scene.clone(), [scene]);
  useFrame((state) => {
    if (groupRef.current) {
      groupRef.current.position.y = position.y + Math.sin(state.clock.elapsedTime * 0.5) * 0.1;
    }
  });

  return (
    <group ref={groupRef} position={position} rotation={rotation} scale={scale}>
      <primitive object={clonedScene} />
    </group>
  );
}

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

for (const ship of shipCatalog) useGLTF.preload(ship.model.full);
for (const path of CIVILIAN_MODEL_PATHS) useGLTF.preload(path);

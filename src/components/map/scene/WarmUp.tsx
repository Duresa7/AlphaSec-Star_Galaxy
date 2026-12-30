import { Suspense, useCallback, useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import {
  createAtmosphereMaterial,
  createCloudMaterial,
  createRingMaterial,
  createSurfaceMaterial,
} from '@/components/three/proceduralPlanetMaterial';
import { ModelBoundary } from '@/components/three/models';
import { PLANET_PRESETS } from '@/config/planetPresets';
import { getPlanetModelPath } from '@/utils/planetModels';
import { createTableMaterial } from '../upclose/tableMaterial';

/** Any planet with a model of its own. They are all drawn the same way. */
const MODEL_PLANET = 'tatooine-prime';

/**
 * Prepares what a close-up needs while the map is still loading. Building these on first use
 * holds the page for up to a second, in the middle of the first flight.
 */
function usePrepared(build: () => THREE.Object3D, bloomed: boolean) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    const subject = build();
    const buffer = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    // A frame later, once the lights around it are in place.
    const frame = requestAnimationFrame(() => {
      const before = gl.getRenderTarget();
      // Planets are drawn into a buffer first, for their glow, and that changes how they are built.
      if (bloomed) gl.setRenderTarget(buffer);
      void gl.compileAsync(subject, camera, scene);
      gl.setRenderTarget(before);
    });
    return () => {
      cancelAnimationFrame(frame);
      buffer.dispose();
    };
  }, [gl, scene, camera, build, bloomed]);
}

// Kept for as long as the page lives: letting go of them would undo the work.
let drawnPlanet: THREE.Group | undefined;

function buildDrawnPlanet() {
  if (drawnPlanet) return drawnPlanet;
  const shape = new THREE.SphereGeometry(1, 8, 8);
  drawnPlanet = new THREE.Group();
  for (const create of [
    createSurfaceMaterial,
    createCloudMaterial,
    createAtmosphereMaterial,
    createRingMaterial,
  ]) {
    // Every kind of land is built separately. Whatever two of them share is built once.
    for (const { appearance } of PLANET_PRESETS) {
      drawnPlanet.add(new THREE.Mesh(shape, create(appearance)));
    }
  }
  return drawnPlanet;
}

function DrawnPlanet() {
  usePrepared(buildDrawnPlanet, true);
  return null;
}

let table: THREE.Mesh | undefined;
const buildTable = () =>
  (table ??= new THREE.Mesh(new THREE.CircleGeometry(1, 8), createTableMaterial()));

/** Under ships it is drawn straight to the screen, and under planets into the buffer. */
function Table({ bloomed }: { bloomed: boolean }) {
  usePrepared(buildTable, bloomed);
  return null;
}

function Model({ path, bloomed }: { path: string; bloomed: boolean }) {
  const { scene } = useGLTF(path);
  const build = useCallback(() => scene.clone(), [scene]);
  usePrepared(build, bloomed);
  return null;
}

export function WarmUp() {
  return (
    <>
      <DrawnPlanet />
      <Table bloomed />
      <Table bloomed={false} />
      <ModelBoundary files={[getPlanetModelPath(MODEL_PLANET)]}>
        <Suspense fallback={null}>
          <Model path={getPlanetModelPath(MODEL_PLANET)} bloomed />
        </Suspense>
      </ModelBoundary>
    </>
  );
}

import { Suspense, useCallback, useEffect, useMemo } from 'react';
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
import { KindsAhead } from '@/components/three/worlds/KindsAhead';
import { sampleMaterials } from '@/components/three/worlds/materials';
import { PLANET_PRESETS } from '@/config/planetPresets';
import { WORLD_KINDS } from '@/config/worlds';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { getPlanetModelPath } from '@/utils/planetModels';
import { createTableMaterial } from '../upclose/tableMaterial';
import { markerMaterial } from './markerDrawing';
import { developer, pictureMaterial, sheet as flat } from './markerShapes';

/** Any planet with a model of its own. They are all drawn the same way. */
const MODEL_PLANET = 'tatooine-prime';

/**
 * The first use of a prepared material asks the graphics chip how it went. While it is busy
 * drawing, the answer takes several frames, so this is asked now, one material at a time.
 */
function breakIn(gl: THREE.WebGLRenderer, subject: THREE.Object3D) {
  const materials = new Set<THREE.Material>();
  subject.traverse((node) => {
    if (node instanceof THREE.Mesh) for (const m of [node.material].flat()) materials.add(m);
  });
  const waiting = [...materials];
  const next = () => {
    const material = waiting.pop();
    if (!material) return;
    const { currentProgram } = gl.properties.get(material) as {
      currentProgram?: { getUniforms: () => unknown };
    };
    currentProgram?.getUniforms();
    window.setTimeout(next);
  };
  next();
}

/**
 * Prepares what a close-up needs while the map is still loading. Building these on first use
 * holds the page for up to a second, in the middle of the first flight.
 */
function usePrepared(build: () => THREE.Object3D, bloomed: boolean, alone = false) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    const subject = build();
    const buffer = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    // A frame later, once the lights around it are in place.
    const frame = requestAnimationFrame(() => {
      const before = gl.getRenderTarget();
      // Planets are drawn into a buffer first, for their glow, and that changes how they are built.
      if (bloomed) gl.setRenderTarget(buffer);
      // On its own it is drawn without the lights of the map, which are part of how it is built.
      void gl.compileAsync(subject, camera, alone ? null : scene).then(() => breakIn(gl, subject));
      gl.setRenderTarget(before);
    });
    return () => {
      cancelAnimationFrame(frame);
      buffer.dispose();
    };
  }, [gl, scene, camera, build, bloomed, alone]);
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

/** Planets with real relief. How their land is made is only prepared for the kinds on the map. */
function DetailedWorlds() {
  usePrepared(sampleMaterials, true);
  const systems = useGalaxyDataStore((s) => s.systems);
  const kinds = useMemo(() => {
    const planets = systems.flatMap((system) => system.planets);
    return WORLD_KINDS.filter((kind) => planets.some((p) => p.appearance?.world?.kind === kind));
  }, [systems]);
  return <KindsAhead kinds={kinds} />;
}

let table: THREE.Mesh | undefined;
const buildTable = () =>
  (table ??= new THREE.Mesh(new THREE.CircleGeometry(1, 8), createTableMaterial()));

/** Under ships it is drawn straight to the screen, and under planets into the buffer. */
function Table({ bloomed }: { bloomed: boolean }) {
  usePrepared(buildTable, bloomed);
  return null;
}

let samples: THREE.Group | undefined;
const buildMarkers = () =>
  (samples ??= new THREE.Group().add(
    ...[
      markerMaterial(),
      pictureMaterial(),
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    ].map((paint) => new THREE.Mesh(flat, paint)),
  ));
let paper: THREE.Mesh | undefined;
const buildPaper = () => (paper ??= new THREE.Mesh(flat, developer()));

/** Drawing markers, arriving from one, placing one, and taking the pictures they show. */
function MarkerPictures() {
  usePrepared(buildMarkers, false);
  usePrepared(buildPaper, true, true);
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
      <DetailedWorlds />
      <Table bloomed />
      <Table bloomed={false} />
      <MarkerPictures />
      <ModelBoundary files={[getPlanetModelPath(MODEL_PLANET)]}>
        <Suspense fallback={null}>
          <Model path={getPlanetModelPath(MODEL_PLANET)} bloomed />
        </Suspense>
      </ModelBoundary>
    </>
  );
}

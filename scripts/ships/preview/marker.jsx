// Ships and planets as the map shows them from above, held still. Driven by ../markers.mjs.
import { createRoot } from 'react-dom/client';
import { Suspense, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { MotionConfig } from 'framer-motion';
import * as THREE from 'three';
import { shipCatalog as ships } from '/src/data/shipCatalog.ts';
import { LiveShip } from '/src/components/three/liveShip/LiveShip.tsx';
import { PlanetUpClose } from '/src/components/three/models.tsx';
import { Lights } from '/src/components/map/scene/Backdrop.tsx';
import {
  MARKER_VIEW,
  picturedPlanets,
  shipFile,
} from '/src/components/map/scene/markerPictures.ts';

const root = createRoot(globalThis.document.getElementById('root'));

/** Long enough for the files, the lighting and the slow start of the flames. */
const FRAMES = 90;

/** Takes the same moment twice: cut out, and on black, which keeps the light of the flames. */
function Shutter({ taken }) {
  const frames = useRef(0);
  useFrame(({ gl, scene, camera }) => {
    if (++frames.current !== FRAMES) return;
    const on = (opacity) => {
      gl.setClearColor('#000000', opacity);
      gl.render(scene, camera);
      return gl.domElement.toDataURL('image/png');
    };
    taken({ cutOut: on(0), onBlack: on(1) });
  });
  return null;
}

const subjects = {
  ...Object.fromEntries(
    ships.map((ship) => [
      shipFile(ship),
      {
        view: MARKER_VIEW.ship,
        toneMapping: THREE.ACESFilmicToneMapping,
        // The nose points away from the viewer, which is up on the map.
        subject: (
          <group rotation-y={Math.PI} scale={2}>
            <LiveShip model={ship.model} version="full" />
          </group>
        ),
      },
    ]),
  ),
  ...Object.fromEntries(
    picturedPlanets.map(({ id, picture }) => [
      picture,
      {
        view: MARKER_VIEW.planet,
        // Planets up close are drawn without a film curve.
        toneMapping: THREE.NoToneMapping,
        subject: <PlanetUpClose planet={{ id, type: 'terrestrial' }} radius={1} />,
      },
    ]),
  ),
};
globalThis.files = Object.keys(subjects);

/** Both pictures that belong to a file. */
globalThis.picture = (file) =>
  new Promise((done) => {
    const { view, toneMapping, subject } = subjects[file];
    const eye = new THREE.Vector3(...view.eye).normalize().multiplyScalar(20);
    root.render(
      <MotionConfig key={file} reducedMotion="always">
        <Canvas
          orthographic
          camera={{ position: eye, near: 1, far: 60, zoom: 512 / view.reach }}
          dpr={1}
          gl={{ alpha: true, preserveDrawingBuffer: true, toneMapping }}
          onCreated={({ camera }) => camera.lookAt(...(view.at ?? [0, 0, 0]))}
        >
          <Lights />
          <Suspense fallback={null}>
            {subject}
            <Shutter taken={done} />
          </Suspense>
        </Canvas>
      </MotionConfig>,
    );
  });

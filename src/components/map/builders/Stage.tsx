import {
  startTransition,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Canvas, useThree, type Dpr } from '@react-three/fiber';
import { OrbitControls, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import type { PlanetAppearance, ShipModelType } from '@/types';
import { Formation, ModelBoundary } from '@/components/three/models';
import { LetGo } from '@/components/three/LetGo';
import { useSharpness } from '@/components/three/sharpness';
import { SpeedWatch } from '@/components/three/SpeedWatch';
import { PlanetEffects } from '@/components/three/PlanetEffects';
import { ProceduralPlanet } from '@/components/three/ProceduralPlanet';
import { crossfadeFrom } from '@/components/three/viewCrossfade';
import { firstFiles } from '@/data/shipCatalog';
import { Lights } from '../scene/Backdrop';

function Stage({
  label,
  distance,
  near,
  far,
  children,
  dpr = [1, 2],
}: {
  label: string;
  distance: number;
  near: number;
  far: number;
  children: ReactNode;
  dpr?: Dpr;
}) {
  return (
    <div className="b-canvas" role="img" aria-label={label}>
      <Canvas
        camera={{ position: [0, distance * 0.19, distance], fov: 34 }}
        dpr={dpr}
        gl={{ alpha: true, preserveDrawingBuffer: true, toneMapping: THREE.ACESFilmicToneMapping }}
      >
        {children}
        <LetGo />
        <OrbitControls enablePan={false} minDistance={near} maxDistance={far} />
      </Canvas>
    </div>
  );
}

/** Dissolves from the last picture whenever `on` changes. Everything else updates in place. */
function Dissolve({ on }: { on: string }) {
  const canvas = useThree((s) => s.gl.domElement);
  const last = useRef(on);
  useLayoutEffect(() => {
    if (last.current !== on) crossfadeFrom(canvas);
    last.current = on;
  }, [on, canvas]);
  return null;
}

export function PlanetStage({ appearance, name }: { appearance: PlanetAppearance; name: string }) {
  const { renderStyle, surface, seed } = appearance;
  return (
    <Stage label={`Preview of ${name || 'the new planet'}`} distance={5} near={2.4} far={8}>
      <Dissolve on={`${renderStyle} ${surface} ${seed}`} />
      <ProceduralPlanet appearance={appearance} />
      <PlanetEffects />
    </Stage>
  );
}

/** Waits for the files a formation needs before it can be seen. */
function Loaded({ files, children }: { files: string[]; children: ReactNode }) {
  useGLTF(files);
  return children;
}

/** Keeps the last formation on stage until the next one has loaded. */
function Ships({ lead, escorts }: { lead: ShipModelType; escorts: ShipModelType[] }) {
  const wanted = `${lead} ${escorts.join(' ')}`;
  const [shown, setShown] = useState({ lead, escorts, key: wanted });
  useEffect(() => {
    startTransition(() => setShown({ lead, escorts, key: wanted }));
    // The key stands for both.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted]);
  const { width, height } = useThree((s) => s.size);
  const escorted = shown.escorts.length > 0;
  const formation = <Formation lead={shown.lead} escorts={shown.escorts} />;
  return (
    <>
      <Dissolve on={`${shown.lead} ${escorted}`} />
      {/* Escorts trail to the right, so the whole group moves left, and shrinks on a narrow stage. */}
      <group position-x={escorted ? -1.3 : 0} scale={Math.min(1, width / height / 1.1)}>
        <group rotation={[0, Math.PI + 0.75, 0]}>
          {/* With a file missing, whichever ships there are still show. */}
          <ModelBoundary key={shown.key} fallback={formation}>
            <Loaded files={firstFiles([shown.lead, ...shown.escorts])}>{formation}</Loaded>
          </ModelBoundary>
        </group>
      </group>
    </>
  );
}

export function FleetStage({
  lead,
  escorts,
  name,
}: {
  lead: ShipModelType;
  escorts: ShipModelType[];
  name: string;
}) {
  const { dpr, sample, restore } = useSharpness();
  return (
    <Stage
      label={`Preview of ${name || 'the new fleet'}`}
      distance={17}
      near={7}
      far={28}
      dpr={dpr}
    >
      <Lights />
      <Suspense fallback={null}>
        <Ships lead={lead} escorts={escorts} />
      </Suspense>
      <SpeedWatch onSample={sample} onGone={restore} />
    </Stage>
  );
}

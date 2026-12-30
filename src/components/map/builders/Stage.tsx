import {
  startTransition,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { PlanetAppearance, ShipModelType } from '@/types';
import { Formation, ModelBoundary } from '@/components/three/models';
import { PlanetEffects } from '@/components/three/PlanetEffects';
import { ProceduralPlanet } from '@/components/three/ProceduralPlanet';
import { crossfadeFrom } from '@/components/three/viewCrossfade';
import { Lights } from '../scene/Backdrop';

function Stage({
  label,
  distance,
  near,
  far,
  children,
}: {
  label: string;
  distance: number;
  near: number;
  far: number;
  children: ReactNode;
}) {
  return (
    <div className="b-canvas" role="img" aria-label={label}>
      <Canvas
        camera={{ position: [0, distance * 0.19, distance], fov: 34 }}
        dpr={[1, 2]}
        gl={{ alpha: true, preserveDrawingBuffer: true, toneMapping: THREE.ACESFilmicToneMapping }}
      >
        {children}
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

/** Keeps the last formation on stage until the models of the next one have loaded. */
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
  return (
    <>
      <Dissolve on={`${shown.lead} ${escorted}`} />
      {/* Escorts trail to the right, so the whole group moves left, and shrinks on a narrow stage. */}
      <group position-x={escorted ? -1.9 : 0} scale={Math.min(1, width / height / 1.1)}>
        <group rotation={[0, Math.PI + 0.75, 0]}>
          <Formation lead={shown.lead} escorts={shown.escorts} />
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
  return (
    <Stage label={`Preview of ${name || 'the new fleet'}`} distance={17} near={7} far={28}>
      <Lights />
      <ModelBoundary>
        <Suspense fallback={null}>
          <Ships lead={lead} escorts={escorts} />
        </Suspense>
      </ModelBoundary>
    </Stage>
  );
}

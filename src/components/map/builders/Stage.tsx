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
import type { Planet, PlanetAppearance, ShipModelType } from '@/types';
import { Formation, ModelBoundary } from '@/components/three/models';
import { LetGo } from '@/components/three/LetGo';
import { useSharpness } from '@/components/three/sharpness';
import { SpeedWatch } from '@/components/three/SpeedWatch';
import { PlanetEffects } from '@/components/three/PlanetEffects';
import { ProceduralPlanet } from '@/components/three/ProceduralPlanet';
import { crossfadeFrom } from '@/components/three/viewCrossfade';
import { KindsAhead } from '@/components/three/worlds/KindsAhead';
import { WORLD_KINDS } from '@/config/worlds';
import { firstFiles } from '@/data/shipCatalog';
import { Lights } from '../scene/Backdrop';
import { FleetTable, PlanetTable } from '../upclose/Tables';
import { stageTargets } from '../upclose/targets';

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
        camera={{ position: [0, distance * 0.27, distance], fov: 34 }}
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

/** How long nobody has touched anything before the kinds of land that may never be chosen are built. */
const LEFT_ALONE_MS = 2500;
const TOUCHES = ['pointermove', 'pointerdown', 'wheel', 'keydown'] as const;

/**
 * Builds the kinds of land one could choose next. Each of them stops the picture for a moment, so
 * that waits until the builder has been left alone. The planet itself builds the one it is made of.
 */
export function KindsToChoose() {
  const [alone, setAlone] = useState(false);
  useEffect(() => {
    let timer = 0;
    const wait = () => {
      setAlone(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setAlone(true), LEFT_ALONE_MS);
    };
    wait();
    for (const kind of TOUCHES)
      window.addEventListener(kind, wait, { capture: true, passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const kind of TOUCHES) window.removeEventListener(kind, wait, { capture: true });
    };
  }, []);
  return alone && <KindsAhead kinds={WORLD_KINDS} />;
}

export function PlanetStage({
  appearance,
  name,
  faction,
  control,
}: {
  appearance: PlanetAppearance;
  name: string;
  faction: string;
  control?: Planet['factionControl'];
}) {
  const { renderStyle, surface, seed } = appearance;
  return (
    <Stage label={`Preview of ${name || 'the new planet'}`} distance={5} near={2.4} far={8}>
      <Dissolve on={`${renderStyle} ${surface} ${seed}`} />
      <group position-y={0.36} scale={0.82}>
        <ProceduralPlanet appearance={appearance} />
        <PlanetTable planet={{ faction, factionControl: control }} targets={stageTargets} />
      </group>
      <PlanetEffects />
      <KindsToChoose />
    </Stage>
  );
}

/** Waits for the files a formation needs before it can be seen. */
function Loaded({ files, children }: { files: string[]; children: ReactNode }) {
  useGLTF(files);
  return children;
}

interface Fleet {
  lead: ShipModelType;
  escorts: ShipModelType[];
  faction: string;
}

/** Turned three quarters, as on the map. */
const TURN = Math.PI + 0.75;

/** Keeps the last formation on stage until the next one has loaded. */
function Ships({ lead, escorts, faction }: Fleet) {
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
      {/* Room for the table below. It all shrinks on a narrow stage. */}
      <group position={[escorted ? -0.4 : 0, 1.1, 0]} scale={Math.min(0.96, width / height / 1.2)}>
        <group rotation={[0, TURN, 0]}>
          {/* With a file missing, whichever ships there are still show. */}
          <ModelBoundary key={shown.key} fallback={formation}>
            <Loaded files={firstFiles([shown.lead, ...shown.escorts])}>{formation}</Loaded>
          </ModelBoundary>
          <FleetTable
            faction={faction}
            lead={shown.lead}
            escorts={shown.escorts}
            spin={TURN}
            targets={stageTargets}
          />
        </group>
      </group>
    </>
  );
}

export function FleetStage({ lead, escorts, faction, name }: Fleet & { name: string }) {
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
        <Ships lead={lead} escorts={escorts} faction={faction} />
      </Suspense>
      <SpeedWatch onSample={sample} onGone={restore} />
    </Stage>
  );
}

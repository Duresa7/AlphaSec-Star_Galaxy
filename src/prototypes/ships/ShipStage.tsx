import { Suspense, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Canvas, invalidate, useFrame, useThree } from '@react-three/fiber';
import {
  Environment,
  OrbitControls,
  PerformanceMonitor,
  useGLTF,
  useProgress,
} from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import { ProceduralSkybox } from '@/components/three/ProceduralSkybox';
import {
  AMBIENT_LIGHT,
  BACKGROUND_COLOR,
  DIRECTIONAL_LIGHT,
  HEMISPHERE_LIGHT,
  POINT_LIGHTS,
} from '@/config/lightingConfig';
import { EffectClock, LiveShipModel } from './LiveShipModel';
import { LoadBoundary } from './LoadBoundary';
import { PROPOSED_LIGHTING } from './proposedLighting';
import type { SharedView } from './sharedView';
import type { ReviewShip, Version } from './ships';
import { useOnScreen, useStillLights } from './useStageState';

export type LightingMode = 'fleet' | 'proposed';

// Same values as FleetDetailView, so the ships sit exactly as they do in the app.
const SHIP_SCALE = 8;
const SHIP_ROTATION: [number, number, number] = [0, Math.PI / 4, 0];
const ESCORTS: [number, number, number][] = [
  [-12, 2, -10],
  [12, -2, -10],
];

/** The lights GalaxyScene mounts for Fleet View, including its night environment map. */
function FleetViewLights({ onSkyError }: { onSkyError?: () => void }) {
  const sun = DIRECTIONAL_LIGHT.galaxy;
  const hemisphere = HEMISPHERE_LIGHT.galaxy;
  return (
    <>
      <LoadBoundary onError={onSkyError}>
        <Suspense fallback={null}>
          <Environment preset="night" background={false} blur={0.5} />
        </Suspense>
      </LoadBoundary>
      <hemisphereLight args={[hemisphere.skyColor, hemisphere.groundColor, hemisphere.intensity]} />
      <ambientLight intensity={AMBIENT_LIGHT.galaxy.intensity} color={AMBIENT_LIGHT.galaxy.color} />
      <directionalLight position={sun.position} intensity={sun.intensity} color={sun.color} />
      {POINT_LIGHTS.galaxy.map((light) => (
        <pointLight
          key={light.name}
          position={light.position}
          intensity={light.intensity}
          color={light.color}
          distance={light.distance}
          decay={light.decay}
        />
      ))}
    </>
  );
}

function ProposedLights() {
  const { hemisphere, directional } = PROPOSED_LIGHTING;
  return (
    <>
      <hemisphereLight args={[hemisphere.sky, hemisphere.ground, hemisphere.intensity]} />
      {directional.map(({ name, position, intensity, color }) => (
        <directionalLight key={name} position={position} intensity={intensity} color={color} />
      ))}
    </>
  );
}

/** The model the site uses today, for the comparison. */
function CurrentModel({ url }: { url: string }) {
  const { scene } = useGLTF(url);
  const { object, offset } = useMemo(() => {
    const clone = scene.clone();
    const centre = new THREE.Box3().setFromObject(clone).getCenter(new THREE.Vector3());
    return { object: clone, offset: centre.negate() };
  }, [scene]);
  return (
    <group position={offset}>
      <primitive object={object} />
    </group>
  );
}

function CameraRig({
  view,
  controls,
}: {
  view: SharedView;
  controls: RefObject<OrbitControlsImpl | null>;
}) {
  const camera = useThree((state) => state.camera);
  useEffect(() => {
    camera.position.copy(view.position);
    controls.current?.target.copy(view.target);
    controls.current?.update();
  }, [camera, controls, view]);
  // Follow the other half of the comparison when it is the one being dragged.
  useFrame(() => {
    if (camera.position.distanceToSquared(view.position) < 1e-9) return;
    camera.position.copy(view.position);
    controls.current?.target.copy(view.target);
    controls.current?.update();
  }, -1);
  return null;
}

interface ShipStageProps {
  /** A ship from the review, or the address of a model the site uses today. */
  ship: ReviewShip | string;
  label: string;
  lighting: LightingMode;
  view: SharedView;
  version?: Version;
  effects?: boolean;
  escorts?: boolean;
  onSkyError?: () => void;
}

export function ShipStage({
  ship,
  label,
  lighting,
  view,
  version = 'full',
  effects = true,
  escorts = false,
  onSkyError,
}: ShipStageProps) {
  const controls = useRef<OrbitControlsImpl>(null);
  const box = useRef<HTMLDivElement>(null);
  const awake = useOnScreen(box);
  const still = useStillLights();
  // Slow graphics chips get fewer pixels instead of a jerky picture.
  const [sharpness, setSharpness] = useState(1);
  const url = typeof ship === 'string' ? ship : ship.files[version].url;
  return (
    <div ref={box} className="absolute inset-0">
      <Canvas
        aria-label={label}
        // With reduced motion a frame is drawn only when the view changes.
        frameloop={awake ? (still ? 'demand' : 'always') : 'never'}
        dpr={Math.min(window.devicePixelRatio, 2) * sharpness}
        camera={{ position: view.position.toArray(), fov: 60, near: 0.1, far: 2000 }}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1,
        }}
      >
        <color attach="background" args={[BACKGROUND_COLOR]} />
        {lighting === 'fleet' ? <FleetViewLights onSkyError={onSkyError} /> : <ProposedLights />}
        {!still && (
          <PerformanceMonitor
            bounds={() => [40, 55]}
            onDecline={() => setSharpness((now) => Math.max(0.6, now - 0.15))}
            onIncline={() => setSharpness((now) => Math.min(1, now + 0.15))}
            flipflops={3}
          />
        )}
        {typeof ship !== 'string' && <EffectClock still={still} />}
        <ProceduralSkybox />
        <LoadBoundary key={url}>
          <Suspense fallback={null}>
            <group scale={SHIP_SCALE} rotation={SHIP_ROTATION}>
              {typeof ship === 'string' ? (
                <CurrentModel url={url} />
              ) : (
                <LiveShipModel key={url} url={url} quality={version} effects={effects} />
              )}
            </group>
            {escorts &&
              typeof ship !== 'string' &&
              ESCORTS.map((position) => (
                <group
                  key={position.join()}
                  position={position}
                  scale={SHIP_SCALE * 0.4}
                  rotation={SHIP_ROTATION}
                >
                  <LiveShipModel url={ship.files.light.url} quality="light" effects={effects} />
                </group>
              ))}
          </Suspense>
        </LoadBoundary>
        <CameraRig view={view} controls={controls} />
        <OrbitControls
          ref={controls}
          enablePan={false}
          enableDamping={!still}
          minDistance={1.6}
          maxDistance={40}
          rotateSpeed={0.6}
          onChange={(event) => {
            if (!event) return;
            view.position.copy(event.target.object.position);
            view.target.copy(event.target.target);
            invalidate(); // the other half of a comparison follows
          }}
        />
      </Canvas>
    </div>
  );
}

export function LoadingNote() {
  const active = useProgress((state) => state.active);
  if (!active) return null;
  return (
    <p role="status" className="text-sm text-white/70">
      Loading model
    </p>
  );
}

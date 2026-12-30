import { Suspense, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Formation, ModelBoundary, PlanetUpClose } from '@/components/three/models';
import { PlanetEffects } from '@/components/three/PlanetEffects';
import { crossfadeFrom } from '@/components/three/viewCrossfade';
import type { Fleet, StarSystem } from '@/types';
import { escortModels } from '@/utils/fleetComposition';
import type { Resolved } from '../core/selection';
import { radiusFilling } from './mapView';

/** Where the camera ends up, as set by its framing of a place. */
const ARRIVAL = { azimuth: 0.46, system: 24.5, fleet: 14 };

/** Sizes its content to the screen once, so it stays put when the interface around it changes. */
function Sized({
  share,
  distance,
  children,
}: {
  share: number;
  distance: number;
  children: React.ReactNode;
}) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => ref.current?.scale.setScalar(radiusFilling(share, distance)));
  return <group ref={ref}>{children}</group>;
}

function SystemUpClose({ system }: { system: StarSystem }) {
  const middle = (system.planets.length - 1) / 2;
  const radius = 1 / Math.max(1, system.planets.length * 0.8);
  return (
    <group rotation={[0, ARRIVAL.azimuth, 0]}>
      {system.planets.map((planet, i) => (
        <group key={planet.id} position={[(i - middle) * radius * 2.9, 0, 0]}>
          <PlanetUpClose planet={planet} radius={radius} />
        </group>
      ))}
    </group>
  );
}

function FleetUpClose({ fleet }: { fleet: Fleet }) {
  const escorts = useMemo(
    () => escortModels(fleet.composition ?? [], fleet.modelType),
    [fleet.composition, fleet.modelType],
  );
  return (
    <group rotation={[0, ARRIVAL.azimuth + Math.PI + 0.75, 0]} scale={0.46}>
      <ModelBoundary key={fleet.modelType}>
        <Suspense fallback={null}>
          <Formation lead={fleet.modelType} escorts={escorts} />
        </Suspense>
      </ModelBoundary>
    </group>
  );
}

/** The planet, system or fleet the camera is at, full size. */
export function CloseUp({ resolved }: { resolved: Resolved }) {
  const canvas = useThree((s) => s.gl.domElement);
  // From a system to its first planet the camera does not move, so the swap needs its own dissolve.
  const kind = useRef(resolved.kind);
  useLayoutEffect(() => {
    if (kind.current !== resolved.kind) crossfadeFrom(canvas);
    kind.current = resolved.kind;
  }, [resolved.kind, canvas]);

  if (resolved.kind === 'fleet') {
    return (
      <group position={resolved.fleet.position}>
        <Sized share={0.5} distance={ARRIVAL.fleet}>
          <FleetUpClose fleet={resolved.fleet} />
        </Sized>
      </group>
    );
  }
  return (
    <>
      <group position={resolved.system.position}>
        <Sized share={0.48} distance={ARRIVAL.system}>
          {resolved.kind === 'planet' ? (
            <PlanetUpClose planet={resolved.planet} radius={1} />
          ) : (
            <SystemUpClose system={resolved.system} />
          )}
        </Sized>
      </group>
      <PlanetEffects />
    </>
  );
}

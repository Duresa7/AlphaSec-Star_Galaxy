import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Formation, PlanetUpClose } from '@/components/three/models';
import { crossfadeFrom } from '@/components/three/viewCrossfade';
import type { Fleet, StarSystem } from '@/types';
import { escortModels } from '@/utils/fleetComposition';
import type { Resolved } from '../core/selection';
import { fitFleet, FLEET_DISTANCE, FLEET_SCALE, FLEET_TURN } from './fleetFit';
import { framedView, radiusFilling } from './mapView';

/** Where the camera ends up, as set by its framing of a place. */
const ARRIVAL = { azimuth: 0.46, system: 24.5 };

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

/** The share of the free area a lead ship is sized by. */
const FLEET_SHARE = 0.5;

function FleetUpClose({ fleet }: { fleet: Fleet }) {
  const escorts = useMemo(
    () => escortModels(fleet.composition ?? [], fleet.modelType),
    [fleet.composition, fleet.modelType],
  );
  const lead = fleet.modelType;
  const ref = useRef<THREE.Group>(null);
  const fitted = useRef('');
  useFrame(() => {
    const view = framedView();
    const key = [lead, ...escorts, ...Object.values(view.sight), view.pixelsPerUnit].join();
    if (!ref.current || fitted.current === key) return;
    fitted.current = key;
    const radius = radiusFilling(FLEET_SHARE, FLEET_DISTANCE);
    const { scale, position } = fitFleet({ lead, escorts, radius, ...view });
    ref.current.scale.setScalar(scale);
    ref.current.position.copy(position);
  });
  return (
    <group ref={ref}>
      <group rotation={[0, FLEET_TURN, 0]} scale={FLEET_SCALE}>
        <Formation lead={lead} escorts={escorts} />
      </group>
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
        <FleetUpClose fleet={resolved.fleet} />
      </group>
    );
  }
  return (
    <group position={resolved.system.position}>
      <Sized share={0.48} distance={ARRIVAL.system}>
        {resolved.kind === 'planet' ? (
          <PlanetUpClose planet={resolved.planet} radius={1} />
        ) : (
          <SystemUpClose system={resolved.system} />
        )}
      </Sized>
    </group>
  );
}

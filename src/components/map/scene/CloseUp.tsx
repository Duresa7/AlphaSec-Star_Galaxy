import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { stepSpring } from '@/components/three/cameraRig';
import { Formation, PlanetUpClose } from '@/components/three/models';
import { crossfadeFrom } from '@/components/three/viewCrossfade';
import type { Fleet, StarSystem } from '@/types';
import { escortModels } from '@/utils/fleetComposition';
import type { Resolved } from '../core/selection';
import { FleetTable, PlanetTable, SystemTable } from '../upclose/Tables';
import { fitFleet, FLEET_DISTANCE, FLEET_SCALE, FLEET_TURN } from './fleetFit';
import { framedView, FRAMING_SPEED, mapView, radiusFilling } from './mapView';

/** Where the camera ends up, as set by its framing of a place. */
const ARRIVAL = { azimuth: 0.46, system: 24.5 };

/** Takes on a size and a place at once, or gradually while the view is framed anew around it. */
function useFitted() {
  const ref = useRef<THREE.Group>(null);
  const speed = useRef([0, 0, 0, 0]);
  const fit = (scale: number, { x, y, z }: { x: number; y: number; z: number }, dt: number) => {
    const group = ref.current;
    if (!group) return;
    const goal = [scale, x, y, z];
    const now = [group.scale.x, ...group.position.toArray()];
    const next = goal.map((to, i) => {
      if (!mapView.easing) return [to, 0];
      return stepSpring(now[i], speed.current[i], to, FRAMING_SPEED, Math.min(dt, 0.05));
    });
    speed.current = next.map(([, rate]) => rate);
    const [[size], [px], [py], [pz]] = next;
    group.scale.setScalar(size);
    group.position.set(px, py, pz);
  };
  return { ref, fit };
}

/** Makes room below a planet for the table it stands on. */
const RAISED = 0.35;

const CENTRE = { x: 0, y: 0, z: 0 };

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
  const { ref, fit } = useFitted();
  useFrame((_, dt) => fit(radiusFilling(share, distance), CENTRE, dt));
  return <group ref={ref}>{children}</group>;
}

function SystemUpClose({ system }: { system: StarSystem }) {
  const middle = (system.planets.length - 1) / 2;
  const radius = 1 / Math.max(1, system.planets.length * 0.8);
  const places = system.planets.map((_, i) => (i - middle) * radius * 2.9);
  return (
    <group rotation={[0, ARRIVAL.azimuth, 0]}>
      {system.planets.map((planet, i) => (
        <group key={planet.id} position={[places[i], 0, 0]}>
          <PlanetUpClose planet={planet} radius={radius} />
        </group>
      ))}
      <SystemTable system={system} radius={radius} places={places} />
    </group>
  );
}

/** Turns the sign on the table upright for whoever arrives. */
const SIGN_TURN = FLEET_TURN - ARRIVAL.azimuth;

/** The share of the free area a lead ship is sized by. */
const FLEET_SHARE = 0.5;

function FleetUpClose({ fleet }: { fleet: Fleet }) {
  const escorts = useMemo(
    () => escortModels(fleet.composition ?? [], fleet.modelType),
    [fleet.composition, fleet.modelType],
  );
  const lead = fleet.modelType;
  const { ref, fit } = useFitted();
  const fitted = useRef({ key: '', scale: 1, position: new THREE.Vector3() });
  useFrame((_, dt) => {
    const view = framedView();
    const key = [lead, ...escorts, ...Object.values(view.sight), view.pixelsPerUnit].join();
    if (fitted.current.key !== key) {
      const radius = radiusFilling(FLEET_SHARE, FLEET_DISTANCE);
      fitted.current = { key, ...fitFleet({ lead, escorts, radius, ...view, table: true }) };
    }
    fit(fitted.current.scale, fitted.current.position, dt);
  });
  return (
    <group ref={ref}>
      <group rotation={[0, FLEET_TURN, 0]} scale={FLEET_SCALE}>
        <Formation lead={lead} escorts={escorts} />
        <FleetTable faction={fleet.faction} lead={lead} escorts={escorts} spin={SIGN_TURN} />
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
          <group position-y={RAISED}>
            <PlanetUpClose planet={resolved.planet} radius={1} />
            <group rotation={[0, ARRIVAL.azimuth, 0]}>
              <PlanetTable planet={resolved.planet} />
            </group>
          </group>
        ) : (
          <SystemUpClose system={resolved.system} />
        )}
      </Sized>
    </group>
  );
}

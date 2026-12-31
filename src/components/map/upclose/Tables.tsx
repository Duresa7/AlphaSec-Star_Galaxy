import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { Fleet, Planet, ShipModelType, StarSystem } from '@/types';
import { shipOfModel } from '@/data/shipCatalog';
import { fleetSizes, TABLE, WING } from '@/utils/formation';
import { useHolders } from '../core/hooks';
import { mapView } from '../scene/mapView';
import { Holotable, type Arc, type Foot } from './Holotable';
import { closeUpTargets, holderKey, type Spot, type Targets } from './targets';

/** A few points on the hull of each kind of ship, a unit long: how far out, and how far up. */
const HULL: Record<ShipModelType, [side: number, up: number]> = {
  republic: [0.13, 0.22],
  thranta: [0.12, 0.1],
  valor: [0.14, 0.13],
  sith: [0.44, 0.11],
  terminus: [0.16, 0.08],
  interdictor: [0.12, 0.1],
  hutt: [0.15, 0.13],
  star_guard: [0.4, 0.12],
  supremacy: [0.4, 0.2],
  extinction: [0.42, 0.14],
  imperial_shuttle: [0.36, 0.14],
};
const hull = (type: ShipModelType, size: number, [x, y, z]: number[]) => {
  const [side, up] = HULL[shipOfModel(type).modelType];
  return [
    [0, 0, 0.5],
    [side, 0, -0.42],
    [-side, 0, -0.42],
    [0, up, -0.25],
    [0, -up, -0.25],
    [0, 0, -0.5],
  ].map(([a, b, c]) => new THREE.Vector3(x + a * size, y + b * size, z + c * size));
};

interface Shape {
  key: string;
  flat?: boolean;
  first?: boolean;
  points: THREE.Vector3[];
}

/** Says where things in the picture are, once a frame, for the panel and the lines beside it. */
function Whereabouts({ targets, shapes }: { targets: Targets; shapes: Shape[] }) {
  const ref = useRef<THREE.Group>(null);
  const canvas = useThree((s) => s.gl.domElement);
  const point = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => {
    targets.canvas = canvas;
    return () => {
      targets.spots = [];
      targets.canvas = null;
      targets.clear();
      targets.drawn.forEach((tell) => tell());
    };
  }, [targets, canvas]);
  useFrame(({ camera, size }) => {
    if (!ref.current) return;
    camera.updateMatrixWorld();
    ref.current.updateWorldMatrix(true, false);
    const { matrixWorld } = ref.current;
    targets.spots = shapes.map(({ key, flat, first, points }): Spot => {
      const box: Spot = {
        key,
        flat,
        first,
        left: Infinity,
        top: Infinity,
        right: -Infinity,
        bottom: -Infinity,
      };
      for (const corner of points) {
        point.copy(corner).applyMatrix4(matrixWorld).project(camera);
        const x = ((point.x + 1) / 2) * size.width;
        const y = ((1 - point.y) / 2) * size.height;
        box.left = Math.min(box.left, x);
        box.right = Math.max(box.right, x);
        box.top = Math.min(box.top, y);
        box.bottom = Math.max(box.bottom, y);
      }
      return box;
    });
    targets.drawn.forEach((tell) => tell());
  });
  return <group ref={ref} />;
}

/** On the map, the table waits for the camera. */
const cameraNear = () => mapView.remaining < 0.35;

/* Without the table, `bare`, there is still something to point at and press. */

/** Goes in with a formation, in the same measure and turned the same way. */
export function FleetTable({
  faction,
  lead,
  escorts,
  spin,
  targets = closeUpTargets,
  bare,
}: Pick<Fleet, 'faction'> & {
  lead: ShipModelType;
  escorts: ShipModelType[];
  spin: number;
  targets?: Targets;
  bare?: boolean;
}) {
  const sizes = useMemo(() => fleetSizes(lead, escorts), [lead, escorts]);
  const shapes = useMemo(
    () => [
      { key: lead, first: true, points: hull(lead, sizes.lead, [0, 0, 0]) },
      ...escorts.map((type, i) => ({ key: type, points: hull(type, sizes.escorts[i], WING[i]) })),
    ],
    [lead, escorts, sizes],
  );
  const feet = useMemo(
    (): Foot[] => [
      { key: lead, x: 0, z: 0, top: -0.18 * sizes.lead },
      ...escorts.map((key, i) => {
        const [x, y, z] = WING[i];
        return { key, x, z, top: y - 0.19 * sizes.escorts[i] };
      }),
    ],
    [lead, escorts, sizes],
  );
  return (
    <>
      <Whereabouts targets={targets} shapes={shapes} />
      {!bare && (
        <Holotable
          targets={targets}
          faction={faction}
          {...TABLE}
          spin={spin}
          feet={feet}
          arrived={targets === closeUpTargets ? cameraNear : undefined}
        />
      )}
    </>
  );
}

const PLANET_TABLE = { radius: 1.78, y: -1.3 };
/** Planets are drawn with a glow of their own, which would make the table glare. */
const BESIDE_PLANETS = 0.62;
/** In front of the planet, which would hide it in the middle. */
const PLANET_SIGN = { away: 0.63, size: 0.62 };
/**
 * Everyone but the largest holder has the front of the ring, a little towards the panel. The
 * largest one is always seen on both sides of them, and nobody is only behind the planet.
 */
const FRONT = 0.79;
const BAND = 0.955;

/** For one planet, a unit wide and turned towards whoever arrives. */
export function PlanetTable({
  planet,
  targets = closeUpTargets,
}: {
  planet: Pick<Planet, 'faction' | 'factionControl'>;
  targets?: Targets;
}) {
  const { faction, factionControl } = planet;
  const holders = useHolders(
    useMemo(() => ({ faction, factionControl }), [faction, factionControl]),
  );
  // Its parts are looked up again whenever anything about a faction changes, so they go by value.
  const sizes = JSON.stringify(holders.map(({ id, share, barColor }) => [id, share, barColor]));
  const { arcs, shapes } = useMemo(() => {
    const list = JSON.parse(sizes) as Array<[id: string, share: number, color: string]>;
    const whole = list.reduce((sum, [, share]) => sum + share, 0) || 1;
    const most = list[0][1] / whole;
    let from = list.length > 1 ? FRONT + (1 - most) / 2 : FRONT - 0.5;
    const arcs = list.map(([id, share, color]): Arc => {
      const arc = { key: holderKey(id), color, from, to: from + share / whole };
      from = arc.to;
      return arc;
    });
    const around = Array.from({ length: 12 }, (_, i) => (i / 12) * Math.PI * 2);
    const shapes: Shape[] = [
      {
        key: '',
        points: around.flatMap((a) => [
          new THREE.Vector3(Math.cos(a), Math.sin(a), 0),
          new THREE.Vector3(Math.cos(a), 0, Math.sin(a)),
        ]),
      },
      // A few places along each part. A line goes to the one it can reach best.
      ...arcs.flatMap(({ key, from, to }) =>
        [0.15, 0.32, 0.5, 0.68, 0.85].map((part) => {
          const angle = (from + (to - from) * part) * Math.PI * 2;
          const reach = PLANET_TABLE.radius * BAND;
          const [x, z] = [Math.cos(angle) * reach, -Math.sin(angle) * reach];
          return { key, flat: true, points: [new THREE.Vector3(x, PLANET_TABLE.y, z)] };
        }),
      ),
    ];
    return { arcs, shapes };
  }, [sizes]);
  return (
    <>
      <Whereabouts targets={targets} shapes={shapes} />
      <Holotable
        targets={targets}
        faction={faction}
        {...PLANET_TABLE}
        spin={0}
        light={BESIDE_PLANETS}
        sign={PLANET_SIGN}
        feet={PLANET_FEET}
        arcs={arcs}
        arrived={targets === closeUpTargets ? cameraNear : undefined}
      />
    </>
  );
}
/** The planet alone, so that a press on it is not one beside it. */
export function PlanetSpot({ id }: { id: string }) {
  const shapes = useMemo((): Shape[] => {
    const around = Array.from({ length: 12 }, (_, i) => (i / 12) * Math.PI * 2);
    return [{ key: id, points: around.map((a) => new THREE.Vector3(Math.cos(a), Math.sin(a), 0)) }];
  }, [id]);
  return <Whereabouts targets={closeUpTargets} shapes={shapes} />;
}

const PLANET_FEET: Foot[] = [{ key: '', x: 0, z: 0, top: -1 }];

/** For a system: all its planets on one table. */
export function SystemTable({
  system,
  radius,
  places,
  bare,
}: {
  system: StarSystem;
  /** Of one planet. */
  radius: number;
  /** How far each planet is from the middle. */
  places: number[];
  bare: boolean;
}) {
  const ids = system.planets.map((p) => p.id).join();
  const at = places.join();
  const { feet, shapes } = useMemo(() => {
    const places = at.split(',').map(Number);
    const keys = ids.split(',');
    return {
      feet: keys.map((key, i): Foot => ({ key, x: places[i], z: 0, top: -radius })),
      shapes: keys.map((key, i) => ({
        key,
        points: [-1, 1].flatMap((side) => [
          new THREE.Vector3(places[i] + side * radius, 0, 0),
          new THREE.Vector3(places[i], side * radius, 0),
        ]),
      })),
    };
  }, [ids, at, radius]);
  return (
    <>
      <Whereabouts targets={closeUpTargets} shapes={shapes} />
      {!bare && (
        <Holotable
          targets={closeUpTargets}
          faction={system.faction}
          radius={Math.max(...places) + radius * 1.5}
          y={-radius * 1.5}
          spin={0}
          light={BESIDE_PLANETS}
          feet={feet}
          arrived={cameraNear}
        />
      )}
    </>
  );
}

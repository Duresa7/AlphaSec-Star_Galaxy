import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import {
  createCivilianRoute,
  sampleQuadraticBezier,
  selectRouteEndpoints,
  tangentQuadraticBezier,
  type CivilianRoute,
  type RouteAnchor,
} from '@/utils/civilianTraffic';
import { mapCamera } from './camera';
import { ModelBoundary } from './Hero';

const MODELS = [
  { path: '/models/ships/civilian_freighter.glb', scale: 0.65 },
  { path: '/models/ships/civilian_corvette.glb', scale: 0.5 },
  { path: '/models/ships/civilian_transport.glb', scale: 0.45 },
];
const SHIPS = 22;
const TRAIL = 14;
const TRAIL_SPAN = 0.07;

const nextRoute = (anchors: readonly RouteAnchor[]): CivilianRoute | null => {
  const ends = selectRouteEndpoints(anchors, 24);
  return ends
    ? createCivilianRoute(ends.origin, ends.destination, { minDurationSec: 18, maxDurationSec: 36 })
    : null;
};

function TrafficShip({ anchors, index }: { anchors: readonly RouteAnchor[]; index: number }) {
  const { path, scale } = MODELS[index % MODELS.length];
  const { scene } = useGLTF(path);
  const model = useMemo(() => scene.clone(), [scene]);
  const ship = useRef<THREE.Group>(null);
  const route = useRef<CivilianRoute | null>(null);
  const progress = useRef(0);
  const point = useRef(new THREE.Vector3());

  const trail = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 3), 3));
    const color = new Float32Array(TRAIL * 4);
    for (let i = 0; i < TRAIL; i++) color.set([0.55, 0.82, 1, (1 - i / (TRAIL - 1)) * 0.55], i * 4);
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 4));
    const material = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
    });
    const line = new THREE.Line(geometry, material);
    line.frustumCulled = false;
    return line;
  }, []);
  useEffect(
    () => () => {
      trail.geometry.dispose();
      trail.material.dispose();
    },
    [trail],
  );
  // Read when a ship needs a new route, so editing a system never restarts the traffic.
  const latest = useRef(anchors);
  useEffect(() => {
    latest.current = anchors;
  }, [anchors]);
  useEffect(() => {
    route.current = nextRoute(latest.current);
    progress.current = ((index * 37) % 100) / 100;
  }, [index]);

  useFrame((_, dt) => {
    const near = 1 - mapCamera.now.close;
    trail.visible = near > 0.05;
    if (ship.current) ship.current.visible = near > 0.05;
    if (!route.current || !ship.current) return;
    const r = route.current;
    progress.current += (Math.min(dt, 0.05) * r.speed) / r.distance;
    if (progress.current >= 1 + TRAIL_SPAN) {
      route.current = nextRoute(latest.current);
      progress.current = 0;
      return;
    }
    const at = Math.min(1, progress.current);
    sampleQuadraticBezier(r.start, r.control, r.end, at, point.current);
    ship.current.position.set(point.current.x, 0.35, point.current.z);
    tangentQuadraticBezier(r.start, r.control, r.end, at, point.current);
    ship.current.rotation.y = Math.atan2(point.current.x, point.current.z) + Math.PI;
    ship.current.scale.setScalar(progress.current > 1 ? 0.0001 : scale * near);
    const positions = trail.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < TRAIL; i++) {
      const t = Math.min(1, Math.max(0, progress.current - (i / (TRAIL - 1)) * TRAIL_SPAN));
      sampleQuadraticBezier(r.start, r.control, r.end, t, point.current);
      positions.setXYZ(i, point.current.x, 0.2, point.current.z);
    }
    positions.needsUpdate = true;
  });

  return (
    <>
      <group ref={ship}>
        <primitive object={model} />
      </group>
      <primitive object={trail} />
    </>
  );
}

export function Traffic({ anchors }: { anchors: readonly RouteAnchor[] }) {
  if (anchors.length < 2) return null;
  return (
    <ModelBoundary>
      <Suspense fallback={null}>
        {Array.from({ length: SHIPS }, (_, i) => (
          <TrafficShip key={i} index={i} anchors={anchors} />
        ))}
      </Suspense>
    </ModelBoundary>
  );
}

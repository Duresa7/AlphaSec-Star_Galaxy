import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { RING_INNER, RING_OUTER } from '@/components/three/proceduralPlanetMaterial';
import type { Detailed } from './bake';
import { createAroundMaterial, createRingMaterial, RING_LAYERS, type Shared } from './materials';
import { moonShape, RING_TILT, rockShape, stationShape } from './shapes';

/** The same numbers for the same seed, so that everybody sees the same sky. */
function numbers(seed: number) {
  let state = (seed * 2654435761 + 1013904223) >>> 0;
  return () => {
    state = (Math.imul(state ^ (state >>> 15), 2246822519) + 1) >>> 0;
    return (state >>> 8) / 16777216;
  };
}

function Rocks({
  places,
  material,
  speed,
  still,
}: {
  places: THREE.Matrix4[];
  material: THREE.Material;
  speed: number;
  still: boolean;
}) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    places.forEach((place, i) => mesh.current!.setMatrixAt(i, place));
    mesh.current!.instanceMatrix.needsUpdate = true;
  }, [places]);
  useFrame((_, dt) => {
    if (!still && mesh.current) mesh.current.rotation.y += Math.min(dt, 0.05) * speed;
  });
  return (
    <instancedMesh
      key={places.length}
      ref={mesh}
      args={[rockShape(), material, places.length]}
      frustumCulled={false}
    />
  );
}

const place = (at: THREE.Vector3, size: number, next: () => number) =>
  new THREE.Matrix4().compose(
    at,
    new THREE.Quaternion().setFromEuler(new THREE.Euler(next() * 6.3, next() * 6.3, next() * 6.3)),
    new THREE.Vector3(size * (0.6 + next() * 0.8), size * (0.6 + next() * 0.6), size),
  );

/** What a broken planet has lost, close by and in a loose belt. Reaches no further than `reach`. */
function lostRocks(seed: number, amount: number, reach: number) {
  const next = numbers(seed + 5);
  return Array.from({ length: Math.round(amount * 260) }, () => {
    const around = next() * Math.PI * 2;
    const near = next() ** 2.2;
    const out = Math.min(reach, 1.1 + near * 0.55);
    const high = (next() - 0.5) * (0.75 - near * 0.4);
    const size = 0.004 + 0.034 * next() ** 5 + 0.006 * next();
    return place(
      new THREE.Vector3(Math.cos(around) * out, high * out, Math.sin(around) * out),
      size,
      next,
    );
  });
}

function ringRocks(seed: number, amount: number) {
  const next = numbers(seed + 11);
  return Array.from({ length: Math.round(amount * 420) }, () => {
    const around = next() * Math.PI * 2;
    const out = RING_INNER + 0.05 + (RING_OUTER - RING_INNER - 0.08) * next();
    const at = new THREE.Vector3(
      Math.cos(around) * out,
      (next() - 0.5) * 0.02,
      Math.sin(around) * out,
    );
    return place(at, 0.0025 + 0.007 * next() ** 4, next);
  });
}

function Orbit({
  shape,
  material,
  size,
  out,
  lean,
  from,
  speed,
  still,
}: {
  shape: THREE.BufferGeometry;
  material: THREE.Material;
  size: number;
  out: number;
  lean: number;
  from: number;
  speed: number;
  still: boolean;
}) {
  const path = useRef<THREE.Group>(null);
  const own = useRef<THREE.Mesh>(null);
  useFrame((_, dt) => {
    if (still) return;
    const seconds = Math.min(dt, 0.05);
    if (path.current) path.current.rotation.y += seconds * speed;
    if (own.current) own.current.rotation.y += seconds * 0.12;
  });
  return (
    <group rotation={[lean, 0, lean * 0.6]}>
      <group ref={path} rotation-y={from}>
        <mesh ref={own} geometry={shape} material={material} position-x={out} scale={size} />
      </group>
    </group>
  );
}

/** Rings, moons, rocks and stations: everything around a detailed planet that is not its own. */
export function Around({
  look,
  shared,
  close,
  still,
}: {
  look: Detailed;
  shared: Shared;
  /** On a marker there is only room for what belongs to the planet itself. */
  close: boolean;
  still: boolean;
}) {
  const { seed, rings, world } = look;
  const { moons, debris, station } = world;
  const [solid] = useState(() => createAroundMaterial(shared));
  const [layers] = useState(() => RING_LAYERS.map((layer) => createRingMaterial(shared, layer)));
  useEffect(
    () => () => {
      solid.dispose();
      layers.forEach((layer) => layer.dispose());
    },
    [solid, layers],
  );
  const lost = useMemo(() => lostRocks(seed, debris, close ? 9 : 1.14), [seed, debris, close]);
  const pieces = useMemo(() => ringRocks(seed, rings), [seed, rings]);
  const orbits = useMemo(() => {
    const next = numbers(seed + 3);
    // Beyond the rings, where there are any.
    const first = rings > 0 ? RING_OUTER - 0.12 : 1.42;
    return Array.from({ length: 3 }, (_, i) => ({
      size: [0.105, 0.06, 0.038][i] * (0.85 + 0.3 * next()),
      out: first + i * 0.17,
      lean: (0.13 + 0.16 * next()) * (i % 2 ? -1 : 1) + (rings > 0 ? 0.28 : 0),
      from: 0.3 + i * 2.2 + next() * 1.2,
      speed: 0.05 / (1 + i * 0.5),
    }));
  }, [seed, rings]);
  return (
    <>
      {rings > 0 && (
        <group rotation={RING_TILT}>
          {layers.map((layer, i) => (
            <mesh key={i} material={layer} position-z={RING_LAYERS[i] * 0.004} renderOrder={3 + i}>
              <ringGeometry args={[RING_INNER, RING_OUTER, 160]} />
            </mesh>
          ))}
          {close && (
            <group rotation-x={Math.PI / 2}>
              <Rocks places={pieces} material={solid} speed={0.03} still={still} />
            </group>
          )}
        </group>
      )}
      {debris > 0 && <Rocks places={lost} material={solid} speed={0.022} still={still} />}
      {close &&
        orbits
          .slice(0, moons)
          .map((orbit, i) => (
            <Orbit key={i} {...orbit} shape={moonShape(i)} material={solid} still={still} />
          ))}
      {close && station > 0 && (
        <Orbit
          shape={stationShape()}
          material={solid}
          size={0.075}
          out={1.26}
          lean={0.34}
          from={0.55}
          speed={0.07}
          still={still}
        />
      )}
    </>
  );
}

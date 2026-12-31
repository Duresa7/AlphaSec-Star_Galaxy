import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

const STEP = 10;
const REACH = 200;

/** Lines along both axes, except through the middle, or only those two. */
function lines(middle: boolean) {
  const points: number[] = [];
  for (let at = -REACH; at <= REACH; at += STEP) {
    if ((at === 0) !== middle) continue;
    points.push(at, 0, -REACH, at, 0, REACH, -REACH, 0, at, REACH, 0, at);
  }
  return new THREE.BufferGeometry().setAttribute(
    'position',
    new THREE.Float32BufferAttribute(points, 3),
  );
}

/** The squares over the galaxy in Classic, with a brighter cross through its middle. */
export function ClassicGrid() {
  const [squares, cross] = useMemo(() => [lines(false), lines(true)], []);
  useEffect(
    () => () => {
      squares.dispose();
      cross.dispose();
    },
    [squares, cross],
  );
  return (
    <group position={[0, -4.8, 0]}>
      <lineSegments geometry={squares}>
        <lineBasicMaterial color="#00bfff" transparent opacity={0.08} depthWrite={false} />
      </lineSegments>
      <lineSegments geometry={cross}>
        <lineBasicMaterial color="#00ffff" transparent opacity={0.3} depthWrite={false} />
      </lineSegments>
    </group>
  );
}

import { Component, Suspense, useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PlanetModel, ShipModel } from '@/components/three/ModelLoader';
import { ProceduralPlanet } from '@/components/three/ProceduralPlanet';
import { planetSurface } from '@/config/planetPresets';
import { hasPlanetModel } from '@/utils/planetModels';
import type { Planet, ShipModelType } from '@/types';

const ORIGIN = new THREE.Vector3();

/** A model that fails to load must not take the whole scene down with it. */
export class ModelBoundary extends Component<
  { children: ReactNode; fallback?: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (this.props.fallback ?? null) : this.props.children;
  }
}

/** Model files come in any scale and off centre, so measure one, then fit and centre it. */
function Fitted({ size, children }: { size: number; children: ReactNode }) {
  const outer = useRef<THREE.Group>(null);
  const inner = useRef<THREE.Group>(null);
  const fitted = useRef(0);
  useFrame(() => {
    if (!outer.current || !inner.current || fitted.current === size) return;
    outer.current.scale.setScalar(1);
    outer.current.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(inner.current);
    if (box.isEmpty()) return;
    const extent = box.getSize(new THREE.Vector3());
    const parentScale = outer.current.getWorldScale(new THREE.Vector3()).x || 1;
    const longest = Math.max(extent.x, extent.y, extent.z) / parentScale;
    if (longest <= 0) return;
    const middle = outer.current.worldToLocal(box.getCenter(new THREE.Vector3()));
    inner.current.position.sub(middle);
    outer.current.scale.setScalar(size / longest);
    fitted.current = size;
  });
  return (
    <group ref={outer}>
      <group ref={inner}>{children}</group>
    </group>
  );
}

function Turning({ children }: { children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += Math.min(dt, 0.05) * 0.05;
  });
  return <group ref={ref}>{children}</group>;
}

export function PlanetUpClose({ planet, radius }: { planet: Planet; radius: number }) {
  const appearance = useMemo(() => planetSurface(planet), [planet]);
  const drawn = <ProceduralPlanet appearance={appearance} radius={radius} />;
  if (!hasPlanetModel(planet.id)) return drawn;
  return (
    <ModelBoundary fallback={drawn}>
      <Suspense fallback={drawn}>
        <Turning>
          <Fitted size={radius * 2}>
            <PlanetModel planetId={planet.id} position={ORIGIN} scale={1} />
          </Fitted>
        </Turning>
      </Suspense>
    </ModelBoundary>
  );
}

const WING: Array<[number, number, number]> = [
  [-2.5, 0.4, -1.7],
  [2.5, -0.4, -1.7],
  [-4, -0.4, -3.6],
  [4, 0.6, -3.6],
  [0, 1.4, -4.4],
];

/** The lead ship, five units long, with up to five of the fleet's other ships behind it. */
export function Formation({ lead, escorts }: { lead: ShipModelType; escorts: ShipModelType[] }) {
  return (
    <>
      <Fitted key={lead} size={5}>
        <ShipModel type={lead} position={ORIGIN} scale={1} />
      </Fitted>
      {escorts.slice(0, WING.length).map((model, i) => (
        <group key={`${i}-${model}`} position={WING[i]}>
          <Fitted size={2.2}>
            <ShipModel type={model} position={ORIGIN} scale={1} detail="light" />
          </Fitted>
        </group>
      ))}
    </>
  );
}

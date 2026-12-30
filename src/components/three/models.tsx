import { Component, Suspense, useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PlanetModel, ShipModel } from '@/components/three/ModelLoader';
import { ProceduralPlanet } from '@/components/three/ProceduralPlanet';
import { presetForPlanetType } from '@/config/planetPresets';
import { hasPlanetModel } from '@/utils/planetModels';
import type { Planet, PlanetAppearance, ShipModelType } from '@/types';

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

/** Model files come in any scale, so measure one and fit its longest side to a known size. */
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

/** The surface a planet is drawn with. One nobody has designed gets the template for its type. */
export function planetSurface(planet: Planet): PlanetAppearance {
  if (planet.appearance) return planet.appearance;
  let seed = 0;
  for (const c of planet.id) seed = (seed * 31 + c.charCodeAt(0)) % 99999;
  return { ...presetForPlanetType(planet.type).appearance, seed };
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
  [-3.1, 0.5, -2.2],
  [3.1, -0.4, -2.2],
  [-5.6, -0.3, -4.6],
  [5.6, 0.7, -4.6],
  [0, 1.3, -5.4],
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

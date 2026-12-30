import { Component, Suspense, useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PlanetModel, ShipModel } from '@/components/three/ModelLoader';
import { ProceduralPlanet } from '@/components/three/ProceduralPlanet';
import { presetForPlanetType } from '@/config/planetPresets';
import { hasPlanetModel } from '@/utils/planetModels';
import type { Fleet, Planet, ShipModelType, StarSystem } from '@/types';
import type { Resolved } from '../core/store';
import { mapCamera } from './camera';
import { HERO_SPACING } from './projection';

const ORIGIN = new THREE.Vector3();

/** A model that fails to load must not take the whole map down with it. */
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

/** Ship and planet files come in any scale, so measure the model and fit it to a known size. */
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

function PlanetHero({ planet, radius }: { planet: Planet; radius: number }) {
  const appearance = useMemo(() => {
    if (planet.appearance) return planet.appearance;
    const preset = presetForPlanetType(planet.type).appearance;
    let seed = 0;
    for (const c of planet.id) seed = (seed * 31 + c.charCodeAt(0)) % 99999;
    return { ...preset, seed };
  }, [planet.appearance, planet.type, planet.id]);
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

function Turning({ children }: { children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += dt * 0.05;
  });
  return <group ref={ref}>{children}</group>;
}

const WING: Array<[number, number, number]> = [
  [-3.1, 0.5, -2.2],
  [3.1, -0.4, -2.2],
  [-5.6, -0.3, -4.6],
  [5.6, 0.7, -4.6],
  [0, 1.3, -5.4],
];

function FleetHero({ fleet }: { fleet: Fleet }) {
  const escorts = useMemo(() => {
    const models = (fleet.composition ?? []).flatMap((entry) =>
      Array<ShipModelType>(Math.min(entry.quantity, 3)).fill(entry.modelType ?? fleet.modelType),
    );
    return models.slice(1, 1 + WING.length);
  }, [fleet.composition, fleet.modelType]);
  return (
    <group rotation={[0, mapCamera.style.closeYaw + Math.PI + 0.75, 0]}>
      <ModelBoundary>
        <Suspense fallback={null}>
          <Fitted key={fleet.modelType} size={5}>
            <ShipModel type={fleet.modelType} position={ORIGIN} scale={1} />
          </Fitted>
          {escorts.map((model, i) => (
            <group key={`${i}-${model}`} position={WING[i]}>
              <Fitted size={2.2}>
                <ShipModel type={model} position={ORIGIN} scale={1} />
              </Fitted>
            </group>
          ))}
        </Suspense>
      </ModelBoundary>
    </group>
  );
}

function SystemHero({ system }: { system: StarSystem }) {
  return (
    <>
      {system.planets.map((planet, i) => (
        <group key={planet.id} position={[i * HERO_SPACING * 2, 0, 0]}>
          <PlanetHero planet={planet} radius={2} />
        </group>
      ))}
    </>
  );
}

/** The full-size planet or fleet. It grows out of its map marker as the camera comes down. */
export function Hero({ resolved }: { resolved: Resolved }) {
  const ref = useRef<THREE.Group>(null);
  const position = resolved.kind === 'fleet' ? resolved.fleet.position : resolved.system.position;
  useFrame(() => {
    if (!ref.current) return;
    const close = mapCamera.now.close;
    ref.current.visible = close > 0.04;
    ref.current.scale.setScalar(0.55 + 0.45 * Math.min(1, close * 1.05));
  });
  return (
    <group ref={ref} position={position} visible={false}>
      {resolved.kind === 'fleet' ? (
        <FleetHero fleet={resolved.fleet} />
      ) : (
        <SystemHero system={resolved.system} />
      )}
    </group>
  );
}

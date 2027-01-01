import { Component, Suspense, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import { LiveShip, type ShipVersion } from '@/components/three/liveShip/LiveShip';
import { PlanetModel } from '@/components/three/ModelLoader';
import { picturesOf } from '@/components/three/modelParts';
import { useShipFile } from '@/components/three/shipFiles';
import { ProceduralPlanet } from '@/components/three/ProceduralPlanet';
import { planetSurface } from '@/config/planetPresets';
import { shipOfModel } from '@/data/shipCatalog';
import { fleetSizes, WING } from '@/utils/formation';
import { fetchAfresh } from '@/utils/fetchAfresh';
import { clearPlanetModel, getPlanetModelPath, hasPlanetModel } from '@/utils/planetModels';
import type { Planet, ShipModelType } from '@/types';

const ORIGIN = new THREE.Vector3();

/**
 * A model that fails to load must not take the whole scene down with it. Its files are asked for
 * once more, past what the browser has stored, and again whenever it is next needed.
 */
export class ModelBoundary extends Component<
  {
    children: ReactNode;
    fallback?: ReactNode;
    files?: string[];
    /** Drops what was kept of a file, where it has a loader of its own. */
    clear?: (file: string) => void;
  },
  { failed: boolean }
> {
  state = { failed: false };
  private retried = false;
  private gone = false;
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidMount() {
    this.gone = false;
  }
  componentWillUnmount() {
    this.gone = true;
  }
  componentDidCatch() {
    const { files = [], clear = (file) => useGLTF.clear(file) } = this.props;
    const forget = () => files.forEach(clear);
    if (this.retried || !files.length) return forget();
    this.retried = true;
    void Promise.all(files.map(fetchAfresh)).then((arrived) => {
      forget();
      if (arrived.every(Boolean) && !this.gone) this.setState({ failed: false });
    });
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
    // Every model is measured anew. Another one's measurements would put it off centre.
    <ModelBoundary
      key={planet.id}
      fallback={drawn}
      files={[getPlanetModelPath(planet.id)]}
      clear={clearPlanetModel}
    >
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

/** The ships whose pictures a renderer already holds. */
const uploaded = new WeakMap<THREE.WebGLRenderer, WeakSet<THREE.Object3D>>();

/**
 * Hands a ship's pictures to the graphics chip one a frame before the ship is shown. All in one go
 * they would hold up the flight towards it.
 */
function Uploaded({
  url,
  waiting,
  children,
}: {
  url: string;
  waiting: ReactNode;
  children: ReactNode;
}) {
  const scene = useShipFile(url);
  const gl = useThree((s) => s.gl);
  const [ready, setReady] = useState(() => uploaded.get(gl)?.has(scene) ?? false);
  const left = useRef<THREE.Texture[]>(null);
  useFrame(() => {
    if (ready) return;
    left.current ??= picturesOf(scene);
    const next = left.current.pop();
    if (next) return gl.initTexture(next);
    uploaded.set(gl, (uploaded.get(gl) ?? new WeakSet()).add(scene));
    setReady(true);
  });
  return (
    <>
      {!ready && waiting}
      <group visible={ready}>{children}</group>
    </>
  );
}

/** One ship, a unit long. A file that could not be loaded is asked for again next time. */
function FleetShip({
  type,
  version,
  waiting = null,
}: {
  type: ShipModelType;
  version: ShipVersion;
  waiting?: ReactNode;
}) {
  const { model } = shipOfModel(type);
  const url = model[version];
  return (
    <ModelBoundary key={url} fallback={waiting} files={[url]}>
      <Suspense fallback={waiting}>
        <Uploaded url={url} waiting={waiting}>
          <LiveShip model={model} version={version} />
        </Uploaded>
      </Suspense>
    </ModelBoundary>
  );
}

/** The lead ship with the fleet's other ships behind it. */
export function Formation({
  lead,
  escorts,
  waiting,
}: {
  lead: ShipModelType;
  escorts: ShipModelType[];
  /** Stands in for the lead ship, a unit long, until its first file is here. */
  waiting?: ReactNode;
}) {
  const sizes = fleetSizes(lead, escorts);
  return (
    <>
      <group scale={sizes.lead}>
        {/* The light version arrives sooner, and stays if the full one cannot be loaded. */}
        <FleetShip
          type={lead}
          version="full"
          waiting={<FleetShip type={lead} version="light" waiting={waiting} />}
        />
      </group>
      {escorts.map((type, i) => (
        <group key={i} position={WING[i]} scale={sizes.escorts[i]}>
          <FleetShip type={type} version="light" />
        </group>
      ))}
    </>
  );
}

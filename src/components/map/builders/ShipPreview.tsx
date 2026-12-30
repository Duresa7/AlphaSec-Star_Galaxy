import {
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { useReducedMotion } from 'framer-motion';
import * as THREE from 'three';
import { LiveShip } from '@/components/three/liveShip/LiveShip';
import { LetGo } from '@/components/three/LetGo';
import { ModelBoundary } from '@/components/three/models';
import { fetchAfresh } from '@/utils/fetchAfresh';
import { useShipFile } from '@/components/three/shipFiles';
import { shipCatalog, type ShipCatalogEntry } from '@/data/shipCatalog';
import { Lights } from '../scene/Backdrop';

/** The pointer has to rest on a ship this long, so that crossing the list loads nothing. */
const REST_MS = 140;
const TURN_PER_SECOND = 0.3;
/** As large as the longest ship can be drawn without being cut off as it turns. */
const FILL = 1.2;
const VIEW = { fov: 24, position: new THREE.Vector3(1.1, 0.55, 1.2) };

/** A small picture of a ship. `scripts/ships/stills.mjs` takes it from the live preview below. */
export function ShipPreview({ ship }: { ship: ShipCatalogEntry }) {
  const [tries, setTries] = useState(0);
  const again = async () => {
    if (!tries && (await fetchAfresh(ship.still))) setTries(1);
  };
  return (
    <span className="p-ship-preview" data-ship={ship.id} aria-hidden="true">
      <img
        key={tries}
        src={ship.still}
        alt=""
        width={432}
        height={264}
        decoding="async"
        onError={() => void again()}
      />
    </span>
  );
}

function Turntable({
  ship,
  turning,
  onDrawn,
}: {
  ship: ShipCatalogEntry;
  turning: boolean;
  onDrawn: () => void;
}) {
  const scene = useShipFile(ship.model.light);
  const size = useMemo(
    () => new THREE.Box3().setFromObject(scene).getSize(new THREE.Vector3()).length(),
    [scene],
  );
  const table = useRef<THREE.Group>(null);
  const frames = useRef(0);
  useFrame((_, dt) => {
    // It takes over from the picture once it has been drawn, and only then begins to turn.
    if (++frames.current === 3) onDrawn();
    if (turning && table.current && frames.current > 3) {
      table.current.rotation.y += Math.min(dt, 0.05) * TURN_PER_SECOND;
    }
  });
  return (
    <group ref={table} scale={FILL / size}>
      <LiveShip model={ship.model} version="light" />
    </group>
  );
}

/** A ship as it looks in the lists. */
export function PreviewCanvas({
  ship,
  awake = true,
  turning = true,
  onDrawn,
}: {
  ship: ShipCatalogEntry;
  awake?: boolean;
  turning?: boolean;
  onDrawn: () => void;
}) {
  return (
    <Canvas
      frameloop={awake ? 'always' : 'never'}
      camera={VIEW}
      dpr={[1, 2]}
      gl={{ alpha: true, preserveDrawingBuffer: true, toneMapping: THREE.ACESFilmicToneMapping }}
      onCreated={({ camera }) => camera.lookAt(0, 0, 0)}
    >
      <Lights />
      <LetGo />
      <ModelBoundary key={ship.id} files={[ship.model.light]}>
        <Suspense fallback={null}>
          <Turntable ship={ship} turning={turning} onDrawn={onDrawn} />
        </Suspense>
      </ModelBoundary>
    </Canvas>
  );
}

interface Frame {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Brings the ship that is pointed at, or whose controls are in use, to life. One canvas moves from
 * picture to picture, so there is never more than one, and it draws only while it can be seen.
 */
export function LivePreviews({ children }: { children: ReactNode }) {
  const still = useReducedMotion() ?? false;
  const box = useRef<HTMLDivElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const resting = useRef<number>(undefined);
  const [ship, setShip] = useState<ShipCatalogEntry>();
  const [frame, setFrame] = useState<Frame>();
  const [pointed, setPointed] = useState(false);
  const [drawn, setDrawn] = useState<string>();
  const [onScreen, setOnScreen] = useState(true);
  useEffect(() => () => window.clearTimeout(resting.current), []);

  const pictureOf = (id: string) => box.current?.querySelector<HTMLElement>(`[data-ship="${id}"]`);
  const point = (event: SyntheticEvent) => {
    const picture = (event.target as Element).closest('li')?.querySelector('[data-ship]');
    const next = shipCatalog.find((s) => s.id === picture?.getAttribute('data-ship'));
    window.clearTimeout(resting.current);
    if (!next || still) return;
    resting.current = window.setTimeout(() => {
      setShip(next);
      setPointed(true);
    }, REST_MS);
  };
  const leave = () => {
    window.clearTimeout(resting.current);
    setPointed(false);
  };

  const id = ship?.id;
  useLayoutEffect(() => {
    const picture = id && pictureOf(id);
    if (!picture || !box.current) return;
    const place = () => {
      const a = picture.getBoundingClientRect();
      const b = box.current!.getBoundingClientRect();
      setFrame({ left: a.left - b.left, top: a.top - b.top, width: a.width, height: a.height });
    };
    place();
    const watcher = new ResizeObserver(place);
    watcher.observe(box.current);
    return () => watcher.disconnect();
  }, [id]);

  const placed = Boolean(ship && frame);
  useEffect(() => {
    if (!placed || !view.current) return;
    const watcher = new IntersectionObserver(([seen]) => setOnScreen(seen.isIntersecting));
    watcher.observe(view.current);
    return () => watcher.disconnect();
  }, [placed]);

  const live = pointed && !still;
  const shown = live && drawn === id;
  useLayoutEffect(() => {
    const picture = shown && id && pictureOf(id);
    if (!picture) return;
    picture.dataset.live = '';
    return () => void delete picture.dataset.live;
  }, [shown, id]);

  return (
    <div
      ref={box}
      className="b-live"
      onPointerOver={point}
      onPointerCancel={leave}
      // A finger that is lifted leaves too. What it touched stays alive until the next touch.
      onPointerLeave={(e) => e.pointerType !== 'touch' && leave()}
      onFocus={point}
    >
      {children}
      {ship && frame && (
        <div
          ref={view}
          className="b-live-view"
          style={{ ...frame, visibility: shown ? 'visible' : 'hidden' }}
          aria-hidden="true"
        >
          <PreviewCanvas ship={ship} awake={live && onScreen} onDrawn={() => setDrawn(ship.id)} />
        </div>
      )}
    </div>
  );
}

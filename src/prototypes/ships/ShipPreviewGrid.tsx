import { Suspense, useLayoutEffect, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Environment, OrbitControls } from '@react-three/drei';
import { EffectClock, LiveShipModel } from './LiveShipModel';
import { LoadBoundary } from './LoadBoundary';
import { REVIEW_SHIPS, STAGE_NOTE, type ReviewShip } from './ships';
import { useOnScreen, useStillLights } from './useStageState';

/** Reports the first frame that has the ship in it. */
function FirstFrame({ onDrawn }: { onDrawn: () => void }) {
  const frames = useRef(0);
  useFrame(() => {
    frames.current += 1;
    if (frames.current === 2) onDrawn();
  });
  return null;
}

interface Frame {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * The one live preview. It moves to whichever card is pointed at, so the page never
 * holds more than a single drawing surface. Lights, camera and size match
 * ShipCardPreview in FleetLogisticsModal.
 */
function LivePreview({
  ship,
  frame,
  effects,
}: {
  ship: ReviewShip;
  frame: Frame;
  effects: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const awake = useOnScreen(box);
  const [drawn, setDrawn] = useState<string>();
  return (
    <div
      ref={box}
      data-live-preview={ship.id}
      className="fleet-ship-card-preview"
      style={{ position: 'absolute', ...frame, opacity: drawn === ship.id ? 1 : 0 }}
    >
      <Canvas
        frameloop={awake ? 'always' : 'never'}
        camera={{ position: [1.5, 0.9, 2.2], fov: 32 }}
        className="fleet-ship-preview-canvas"
        gl={{ alpha: true, antialias: true }}
      >
        <EffectClock still={false} />
        <ambientLight intensity={0.6} />
        <directionalLight position={[5, 5, 5]} intensity={1.2} color="#ffffff" />
        <pointLight position={[-3, 2, -3]} intensity={0.4} color="#4DD0E1" />
        <LoadBoundary>
          <Suspense fallback={null}>
            <Environment preset="night" background={false} />
          </Suspense>
        </LoadBoundary>
        <LoadBoundary key={ship.id}>
          <Suspense fallback={null}>
            <group scale={2} rotation={[0, -Math.PI / 5, 0]}>
              <LiveShipModel url={ship.files.light.url} quality="light" effects={effects} />
            </group>
            <FirstFrame onDrawn={() => setDrawn(ship.id)} />
            <OrbitControls
              enableZoom={false}
              enablePan={false}
              autoRotate
              autoRotateSpeed={1.5}
              minPolarAngle={Math.PI / 3}
              maxPolarAngle={Math.PI / 2.2}
            />
          </Suspense>
        </LoadBoundary>
      </Canvas>
      <span className="fleet-ship-class-badge">{ship.shipClass}</span>
    </div>
  );
}

interface ShipPreviewGridProps {
  effects: boolean;
  onPick: (id: string) => void;
}

export function ShipPreviewGrid({ effects, onPick }: ShipPreviewGridProps) {
  const grid = useRef<HTMLDivElement>(null);
  const cards = useRef<Record<string, HTMLDivElement | null>>({});
  const [active, setActive] = useState<ReviewShip>();
  const [frame, setFrame] = useState<Frame>();
  // With reduced motion the pictures stay pictures: lit, and still.
  const still = useStillLights();

  useLayoutEffect(() => {
    const card = active && cards.current[active.id];
    if (!card || !grid.current) return;
    const place = () => {
      if (!grid.current) return;
      const a = card.getBoundingClientRect();
      const b = grid.current.getBoundingClientRect();
      setFrame({ left: a.left - b.left, top: a.top - b.top, width: a.width, height: a.height });
    };
    place();
    const watcher = new ResizeObserver(place);
    watcher.observe(grid.current);
    return () => watcher.disconnect();
  }, [active]);

  return (
    <div className="mx-auto w-full max-w-[1060px] px-4 pb-10">
      <div ref={grid} className="relative" onPointerLeave={() => setActive(undefined)}>
        <div className="fleet-ship-grid">
          {REVIEW_SHIPS.map((ship) => (
            <div
              key={ship.id}
              className="fleet-ship-card"
              onPointerEnter={() => setActive(ship)}
              onFocus={() => setActive(ship)}
            >
              <div
                ref={(element) => {
                  cards.current[ship.id] = element;
                }}
                className="fleet-ship-card-preview"
              >
                <img src={ship.still} alt="" className="fleet-ship-preview-canvas object-cover" />
                <span className="fleet-ship-class-badge">{ship.shipClass}</span>
              </div>
              <div className="fleet-ship-card-info">
                <h2 className="fleet-ship-card-name">{ship.name}</h2>
                <p className="fleet-ship-card-desc">{STAGE_NOTE[ship.stage] ?? ship.note}</p>
                <button
                  type="button"
                  className="fleet-ship-add-btn"
                  aria-label={`View ${ship.name} large`}
                  onClick={() => onPick(ship.id)}
                >
                  View large
                </button>
              </div>
            </div>
          ))}
        </div>
        {active && frame && !still && <LivePreview ship={active} frame={frame} effects={effects} />}
      </div>
    </div>
  );
}

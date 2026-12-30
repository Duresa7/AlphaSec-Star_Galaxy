import { Suspense } from 'react';
import { Canvas } from '@react-three/fiber';
import { Environment, OrbitControls, useGLTF } from '@react-three/drei';
import { LoadBoundary } from './LoadBoundary';
import { REVIEW_SHIPS } from './ships';

function PreviewModel({ url }: { url: string }) {
  const { scene } = useGLTF(url);
  return (
    <group scale={2} rotation={[0, -Math.PI / 5, 0]}>
      <primitive object={scene.clone()} />
    </group>
  );
}

/** Copies the lights, camera and card size of ShipCardPreview in FleetLogisticsModal. */
function PreviewCanvas({ url }: { url: string }) {
  return (
    <Canvas
      camera={{ position: [1.5, 0.9, 2.2], fov: 32 }}
      className="fleet-ship-preview-canvas"
      gl={{ alpha: true, antialias: true }}
    >
      <ambientLight intensity={0.6} />
      <directionalLight position={[5, 5, 5]} intensity={1.2} color="#ffffff" />
      <pointLight position={[-3, 2, -3]} intensity={0.4} color="#4DD0E1" />
      <LoadBoundary>
        <Suspense fallback={null}>
          <Environment preset="night" background={false} />
        </Suspense>
      </LoadBoundary>
      <LoadBoundary>
        <Suspense fallback={null}>
          <PreviewModel url={url} />
        </Suspense>
      </LoadBoundary>
      <OrbitControls
        enableZoom={false}
        enablePan={false}
        autoRotate
        autoRotateSpeed={1.5}
        minPolarAngle={Math.PI / 3}
        maxPolarAngle={Math.PI / 2.2}
      />
    </Canvas>
  );
}

export function ShipPreviewGrid({ onPick }: { onPick: (id: string) => void }) {
  return (
    <div className="mx-auto w-full max-w-[1060px] px-4 pb-10">
      <div className="fleet-ship-grid">
        {REVIEW_SHIPS.map((ship) => (
          <div key={ship.id} className="fleet-ship-card">
            <div className="fleet-ship-card-preview">
              <PreviewCanvas url={ship.model} />
              <span className="fleet-ship-class-badge">{ship.shipClass}</span>
            </div>
            <div className="fleet-ship-card-info">
              <h2 className="fleet-ship-card-name">{ship.name}</h2>
              <p className="fleet-ship-card-desc">{ship.note}</p>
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
    </div>
  );
}

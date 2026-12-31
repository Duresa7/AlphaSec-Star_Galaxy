import { Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { LiveShip } from '../../src/components/three/liveShip/LiveShip';
import { shipCatalog } from '../../src/data/shipCatalog';
import shots from './shots.json';
import { drawSky } from './sky';

type Three = [number, number, number];
interface Shot {
  layer: string;
  ships: { ship: string; layer: string; at: Three; turn: Three; size: number }[];
}

declare global {
  interface Window {
    /** Draws one layer of a picture. Lit ships stand before black, so that their glow shows. */
    show: (name: keyof typeof shots, layer: string, lit: boolean) => Promise<void>;
    /** The point ships fly towards, in screen heights from the middle, and that direction. */
    heading: (name: keyof typeof shots) => { towards: [number, number]; direction: Three };
  }
}

const FOV = 30;
/** Flames need a moment to burn. */
const FRAMES = 50;

const headingOf = (turn: number[]) =>
  new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(...(turn as Three)));

window.heading = (name) => {
  const { x, y, z } = headingOf(shots[name].ships[0].turn);
  const focal = 0.5 / Math.tan((FOV * Math.PI) / 360);
  return { towards: [(x / -z) * focal, (-y / -z) * focal], direction: [x, y, z] };
};

function Ready({ onReady }: { onReady: () => void }) {
  const [frames] = useState({ left: FRAMES });
  const scene = useThree((s) => s.scene);
  useFrame(() => {
    let meshes = 0;
    scene.traverse((o) => void (o instanceof THREE.Mesh && meshes++));
    if (meshes && frames.left-- === 0) onReady();
  });
  return null;
}

function Ships({
  name,
  layer,
  lit,
  done,
}: {
  name: string;
  layer: string;
  lit: boolean;
  done: () => void;
}) {
  const shot = shots[name as keyof typeof shots];
  const sun = new THREE.Vector3(...(shot.lightFrom as Three)).multiplyScalar(30);
  return (
    <Canvas
      camera={{ position: [0, 0, 10], fov: FOV, near: 0.05, far: 500 }}
      dpr={1}
      style={{ background: lit ? '#000' : undefined }}
      gl={{ alpha: true, preserveDrawingBuffer: true, toneMapping: THREE.ACESFilmicToneMapping }}
    >
      <ambientLight intensity={0.16} color={shot.fill} />
      <directionalLight position={sun} intensity={3.6} color={shot.light} />
      <directionalLight position={[-8, -14, 4]} intensity={0.7} color={shot.bounce} />
      <Environment resolution={64} frames={1} environmentIntensity={0.35}>
        <Lightformer form="rect" intensity={2} position={[6, 5, 1]} scale={[7, 3, 1]} />
        <Lightformer
          form="rect"
          intensity={0.6}
          color={shot.bounce}
          position={[-6, -3, -5]}
          scale={6}
        />
      </Environment>
      <Suspense fallback={null}>
        {(shot.ships as Shot['ships'])
          .filter((ship) => ship.layer === layer)
          .map(({ ship, at, turn, size }, i) => (
            <group key={i} position={at} rotation={turn} scale={size}>
              <LiveShip model={shipCatalog.find(({ id }) => id === ship)!.model} effects={lit} />
            </group>
          ))}
        <Ready onReady={done} />
      </Suspense>
    </Canvas>
  );
}

function SkyLayer({ name, done }: { name: keyof typeof shots; done: () => void }) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (canvas) void drawSky(canvas, shots[name].sky).then(done);
  }, [canvas, name, done]);
  return <canvas ref={setCanvas} width={window.innerWidth} height={window.innerHeight} />;
}

export function Pictures() {
  const [now, setNow] = useState<{
    name: keyof typeof shots;
    layer: string;
    lit: boolean;
    done: () => void;
  }>();
  window.show = (name, layer, lit) =>
    new Promise((done) => flushSync(() => setNow({ name, layer, lit, done })));
  if (!now) return null;
  const key = `${now.name} ${now.layer} ${now.lit}`;
  return now.layer === 'sky' ? <SkyLayer key={key} {...now} /> : <Ships key={key} {...now} />;
}

createRoot(document.getElementById('root')!).render(<Pictures />);

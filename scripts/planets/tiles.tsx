import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Canvas } from '@react-three/fiber';
import { ProceduralPlanet } from '../../src/components/three/ProceduralPlanet';
import { WORLD_PRESETS } from '../../src/config/worlds';

/** The side of each world that shows best what it is. */
const TURNS: Record<string, number> = {
  'storm-jungle': 3.2,
  'city-world': 1.6,
  'smugglers-moon': 3.2,
  'storm-giant': 3.2,
  'forest-mountains': 1.6,
  'island-chains': 1.6,
};

declare global {
  interface Window {
    tiles: string[];
    show: (id: string) => Promise<void>;
  }
}

export function Tile() {
  const [now, setNow] = useState<{ id: string; done: () => void }>();
  window.show = (id) => new Promise((done) => flushSync(() => setNow({ id, done })));
  const world = WORLD_PRESETS.find(({ id }) => id === now?.id);
  if (!now || !world) return null;
  const { appearance } = world;
  return (
    <Canvas
      key={now.id}
      camera={{ position: [4, 4, 8], fov: appearance.rings ? 20 : 14.4 }}
      dpr={1}
      gl={{ alpha: true, preserveDrawingBuffer: true }}
    >
      <group rotation-y={TURNS[now.id] ?? 0}>
        <ProceduralPlanet
          appearance={{
            ...appearance,
            world: { ...appearance.world, moons: 0 },
          }}
          rotate={false}
          onReady={() => window.setTimeout(now.done, 200)}
        />
      </group>
    </Canvas>
  );
}

window.tiles = WORLD_PRESETS.map(({ id }) => id);
createRoot(document.getElementById('root')!).render(<Tile />);

// A crowd of real LiveShip components, as the map would mount them. Driven by ../check-live.mjs.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Canvas, useThree } from '@react-three/fiber';
import {
  AMBIENT_LIGHT,
  BACKGROUND_COLOR,
  DIRECTIONAL_LIGHT,
  HEMISPHERE_LIGHT,
} from '/src/config/lightingConfig.ts';
import { LiveShip } from '/src/components/three/liveShip/LiveShip.tsx';

const root = createRoot(globalThis.document.getElementById('root'));
globalThis.errors = [];

function Expose() {
  globalThis.three = useThree();
  return null;
}
const StandIn = ({ name }) => (
  <mesh name={name}>
    <boxGeometry args={[0.3, 0.1, 0.8]} />
    <meshStandardMaterial color="#456" />
  </mesh>
);

/** Shows ships in rows: [{ url, version }]. */
globalThis.show = (ships) => {
  const across = Math.ceil(Math.sqrt(ships.length * 1.6));
  const down = Math.ceil(ships.length / across);
  const sun = DIRECTIONAL_LIGHT.galaxy;
  const sky = HEMISPHERE_LIGHT.galaxy;
  flushSync(() =>
    root.render(
      <StrictMode>
        <Canvas camera={{ position: [0, across * 1.15, across * 0.6], fov: 50, near: 0.01 }}>
          <color attach="background" args={[BACKGROUND_COLOR]} />
          <hemisphereLight args={[sky.skyColor, sky.groundColor, sky.intensity * 3]} />
          <ambientLight {...AMBIENT_LIGHT.galaxy} />
          <directionalLight
            position={sun.position}
            intensity={sun.intensity * 2}
            color={sun.color}
          />
          <Expose />
          {ships.map(({ url, version = 'light' }, i) => (
            <group
              key={i}
              position={[
                ((i % across) - (across - 1) / 2) * 1.05,
                0,
                (Math.floor(i / across) - (down - 1) / 2) * 1.25,
              ]}
              rotation={[0, 0.6, 0]}
            >
              <LiveShip
                model={url}
                version={version}
                fallback={<StandIn name="stand-in" />}
                onError={() => globalThis.errors.push(url)}
              />
            </group>
          ))}
        </Canvas>
      </StrictMode>,
    ),
  );
};

/** What is on the screen and on the graphics chip right now. */
globalThis.state = () => {
  const { gl, scene } = globalThis.three;
  const count = { ships: 0, standIns: 0 };
  const times = [];
  scene.traverse((node) => {
    if (node.name === 'live_lamps') {
      count.ships++;
      times.push(node.material.uniforms.uTime.value);
    }
    if (node.name === 'stand-in') count.standIns++;
  });
  return {
    ...count,
    moments: new Set(times.map((t) => t.toFixed(3))).size,
    programs: gl.info.programs.length,
    geometries: gl.info.memory.geometries,
    textures: gl.info.memory.textures,
    calls: gl.info.render.calls,
    triangles: gl.info.render.triangles,
    errors: globalThis.errors,
  };
};

import { Suspense, useEffect, useState } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { ShipCatalogEntry } from '@/data/shipCatalog';
import { ModelBoundary } from '@/components/three/models';

const WIDTH = 288;
const HEIGHT = 176;
const pictures = new Map<string, string>();
let studio: { renderer: THREE.WebGLRenderer; scene: THREE.Scene } | undefined;

/** One small renderer draws every ship once, instead of one live 3D view for each in the list. */
function getStudio() {
  if (studio) return studio;
  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(WIDTH, HEIGHT, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const lighting = new THREE.PMREMGenerator(renderer);
  scene.environment = lighting.fromScene(new RoomEnvironment()).texture;
  scene.environmentIntensity = 0.7;
  const key = new THREE.DirectionalLight('#fff1dc', 2.4);
  key.position.set(4, 5, 5);
  scene.add(key);
  studio = { renderer, scene };
  return studio;
}

function photograph(model: THREE.Object3D): string {
  const { renderer, scene } = getStudio();
  const ship = model.clone();
  const box = new THREE.Box3().setFromObject(ship);
  const size = box.getSize(new THREE.Vector3()).length();
  const middle = box.getCenter(new THREE.Vector3());
  const camera = new THREE.PerspectiveCamera(24, WIDTH / HEIGHT, size / 100, size * 10);
  camera.position.copy(middle).add(new THREE.Vector3(1.1, 0.55, 1.2).multiplyScalar(size));
  camera.lookAt(middle);
  scene.add(ship);
  renderer.render(scene, camera);
  scene.remove(ship);
  return renderer.domElement.toDataURL('image/png');
}

function Picture({ path }: { path: string }) {
  const { scene } = useGLTF(path);
  const [picture, setPicture] = useState(pictures.get(path));
  useEffect(() => {
    if (pictures.has(path)) return;
    const taken = photograph(scene);
    pictures.set(path, taken);
    setPicture(taken);
  }, [path, scene]);
  return picture ? <img src={picture} alt="" width={WIDTH} height={HEIGHT} /> : null;
}

/** A small still of a ship, drawn from the light version of its model. */
export function ShipPreview({ ship }: { ship: ShipCatalogEntry }) {
  return (
    <span className="p-ship-preview" aria-hidden="true">
      <ModelBoundary>
        <Suspense fallback={null}>
          <Picture path={ship.model.light} />
        </Suspense>
      </ModelBoundary>
    </span>
  );
}

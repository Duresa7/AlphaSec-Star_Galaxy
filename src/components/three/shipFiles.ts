import { useEffect } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';

/*
 * One open ship takes about 200 MB of graphics memory, so ships nobody looks at are let go. They
 * are not downloaded again: the browser keeps the files.
 */

/** How many files out of sight are kept, so that going back and forth stays quick. */
const SPARE = 2;
const TIDY_AFTER_MS = 1000;
/** For how long they are. */
const KEEP_MS = 120_000;

interface ShipFile {
  scene: THREE.Object3D;
  /** How many places show it, on any canvas. */
  users: number;
  /** Lets go of it once nobody has shown it for a while. */
  timer?: number;
}
const inUse = new Map<string, ShipFile>();
/** The files nobody uses, the one left longest ago first. */
let spare: string[] = [];

/** The surfaces of a model and everything drawn on them. */
function partsOf(scene: THREE.Object3D) {
  const shapes = new Set<THREE.BufferGeometry>();
  const pictures = new Set<THREE.Texture>();
  scene.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    if (node.geometry instanceof THREE.BufferGeometry) shapes.add(node.geometry);
    for (const material of [node.material].flat()) {
      for (const value of Object.values(material as object)) {
        if (value instanceof THREE.Texture) pictures.add(value);
      }
    }
  });
  return { shapes, pictures };
}

export const picturesOf = (scene: THREE.Object3D) => [...partsOf(scene).pictures];

function tidy() {
  while (spare.length > SPARE) letGo(spare[0]);
}

function letGo(url: string) {
  spare = spare.filter((other) => other !== url);
  const file = inUse.get(url);
  inUse.delete(url);
  if (!file) return;
  window.clearTimeout(file.timer);
  useGLTF.clear(url);
  free(file.scene);
}

function free(scene: THREE.Object3D) {
  const { shapes, pictures } = partsOf(scene);
  for (const part of [...shapes, ...pictures]) part.dispose();
}

/** Loads a ship's file and keeps it for as long as the component is there. */
export function useShipFile(url: string) {
  const { scene } = useGLTF(url);
  useEffect(() => {
    const known = inUse.get(url);
    // It may have been let go of just before this, and then be there a second time.
    const file: ShipFile = known?.scene === scene ? known : { scene, users: 0 };
    inUse.set(url, file);
    window.clearTimeout(file.timer);
    file.users += 1;
    spare = spare.filter((other) => other !== url);
    return () => {
      file.users -= 1;
      if (file.users) return;
      if (inUse.get(url) !== file) return free(scene);
      spare.push(url);
      file.timer = window.setTimeout(() => letGo(url), KEEP_MS);
      // Whatever takes its place may be about to use one of the others.
      window.setTimeout(tidy, TIDY_AFTER_MS);
    };
  }, [url, scene]);
  return scene;
}

import { useEffect } from 'react';
import { useGLTF } from '@react-three/drei';
import type * as THREE from 'three';
import { partsOf } from './modelParts';

/*
 * One open ship takes about 200 MB of graphics memory, so ships nobody looks at are let go. They
 * are not downloaded again: the browser keeps the files.
 */

/** How many files out of sight are kept, so that going back and forth stays quick. */
const SPARE = 2;
const TIDY_AFTER_MS = 1000;

const inUse = new Map<string, { scene: THREE.Object3D; users: number }>();
/** The files nobody uses, the one left longest ago first. */
let spare: string[] = [];

function tidy() {
  while (spare.length > SPARE) {
    const url = spare.shift()!;
    const file = inUse.get(url);
    inUse.delete(url);
    if (!file) continue;
    useGLTF.clear(url);
    const { shapes, pictures } = partsOf(file.scene);
    for (const part of [...shapes, ...pictures]) part.dispose();
  }
}

/** Loads a ship's file and keeps it for as long as the component is there. */
export function useShipFile(url: string) {
  const { scene } = useGLTF(url);
  useEffect(() => {
    const file = inUse.get(url) ?? { scene, users: 0 };
    inUse.set(url, file);
    file.users += 1;
    spare = spare.filter((other) => other !== url);
    return () => {
      file.users -= 1;
      if (file.users) return;
      spare.push(url);
      // Whatever takes its place may be about to use one of the others.
      window.setTimeout(tidy, TIDY_AFTER_MS);
    };
  }, [url, scene]);
  return scene;
}

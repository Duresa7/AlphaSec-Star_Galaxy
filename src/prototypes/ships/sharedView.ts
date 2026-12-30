import * as THREE from 'three';

/** One camera shared by the two halves of the comparison. */
export interface SharedView {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

export function createSharedView(): SharedView {
  return { position: new THREE.Vector3(3.3, 2.7, 7.2), target: new THREE.Vector3() };
}

import * as THREE from 'three';

/** The surfaces of a model and everything drawn on them. */
export function partsOf(scene: THREE.Object3D) {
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

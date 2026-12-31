import type * as THREE from 'three';

/** How often to ask the chip whether it has finished. */
const ASK_MS = 10;

type Known = { currentProgram?: { isReady: () => boolean } };

/**
 * Has the chip build how something is drawn, off to the side, and waits until it has. Unlike the
 * renderer's own way of doing this, it does not fail when what it waits for is let go meanwhile,
 * as when someone closes a builder that has just opened.
 */
export async function buildAhead(
  gl: THREE.WebGLRenderer,
  scene: THREE.Object3D,
  camera: THREE.Camera,
) {
  const materials = gl.compile(scene, camera) as Set<THREE.Material>;
  do {
    await new Promise((done) => window.setTimeout(done, ASK_MS));
    for (const material of materials) {
      const { currentProgram } = gl.properties.get(material) as Known;
      if (!currentProgram || currentProgram.isReady()) materials.delete(material);
    }
  } while (materials.size);
}

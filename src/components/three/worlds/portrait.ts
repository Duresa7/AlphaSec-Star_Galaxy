import * as THREE from 'three';
import { RING_INNER, RING_OUTER } from '@/components/three/proceduralPlanetMaterial';
import { Bake, workshopOf, type Detailed } from './bake';
import {
  createAirMaterial,
  createAroundMaterial,
  createCloudMaterial,
  createLandMaterial,
  createRingMaterial,
  createShared,
  RING_LAYERS,
  showLook,
  showPictures,
} from './materials';
import { CLOSE_BY, lostRocks } from './rocks';
import { evenBall, RING_TILT, rockShape } from './shapes';

/** Corners along each side of a face. */
const CORNERS = 76;

/**
 * One detailed planet that takes on the looks of many in turn, to have its picture taken. It is
 * drawn as it is up close, without what is too far from it to fit. Everything it needs is used
 * again for the next, so that sixty of them take no more room than one.
 */
export function createPortrait(gl: THREE.WebGLRenderer) {
  const shared = createShared();
  const land = createLandMaterial(shared);
  const cloud = createCloudMaterial(shared);
  const air = createAirMaterial(shared);
  const solid = createAroundMaterial(shared);
  const rings = RING_LAYERS.map((layer) => createRingMaterial(shared, layer));
  const ringShape = new THREE.RingGeometry(RING_INNER, RING_OUTER, 96);
  shared.uRingUp.value.set(0, 0, 1).applyEuler(RING_TILT);

  const scene = new THREE.Scene();
  // It brings its own light. These are here so that it is built as it is up close.
  scene.add(new THREE.DirectionalLight(), new THREE.DirectionalLight());
  const clouds = new THREE.Mesh(evenBall(48), cloud);
  clouds.renderOrder = 1;
  const shell = new THREE.Mesh(evenBall(24), air);
  shell.renderOrder = 2;
  const around = new THREE.Group();
  around.rotation.copy(RING_TILT);
  rings.forEach((material, i) => {
    const layer = new THREE.Mesh(ringShape, material);
    layer.position.z = RING_LAYERS[i] * 0.004;
    layer.renderOrder = 3 + i;
    around.add(layer);
  });
  let rocks = new THREE.InstancedMesh(rockShape(), solid, 1);
  scene.add(new THREE.Mesh(evenBall(CORNERS), land), clouds, shell, around, rocks);

  const bakes = new Map<number, Bake>();
  let now: Bake | undefined;

  function scatter({ seed, world }: Detailed) {
    scene.remove(rocks);
    rocks.dispose();
    const places = lostRocks(seed, world.debris, CLOSE_BY);
    rocks = new THREE.InstancedMesh(rockShape(), solid, places.length);
    rocks.frustumCulled = false;
    places.forEach((place, i) => rocks.setMatrixAt(i, place));
    rocks.visible = places.length > 0;
    scene.add(rocks);
  }

  return {
    scene,
    /** Starts on another planet, with so many pixels along each face of its land. */
    begin(look: Detailed, side: number, pieces: number) {
      now?.rest();
      now = bakes.get(side);
      if (now) now.begin(look);
      else bakes.set(side, (now = new Bake(workshopOf(gl), look, side, pieces)));
      showLook(shared, look);
      clouds.visible = look.clouds > 0 || look.world.storms > 0;
      shell.visible = look.atmosphere > 0;
      around.visible = look.rings > 0;
      scatter(look);
    },
    /** Works on it with so much effort, in pixels of land. Says whether it is there in full. */
    work(effort: number) {
      if (!now?.work(now.piecesFor(effort))) return false;
      showPictures(shared, now.pictures, CORNERS);
      return true;
    },
    /** Puts it down unfinished. */
    rest: () => now?.rest(),
    /** Lets go of what is large and quickly made again. */
    clear() {
      for (const bake of bakes.values()) bake.dispose();
      bakes.clear();
      now = undefined;
    },
    dispose() {
      this.clear();
      rocks.dispose();
      ringShape.dispose();
      for (const material of [land, cloud, air, solid, ...rings]) material.dispose();
    },
  };
}

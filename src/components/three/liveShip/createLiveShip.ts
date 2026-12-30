import * as THREE from 'three';
import { clock, createShipTime, wobble } from './clock';
import { createFlames, type EnginePoint } from './flames';
import { createLamps, type LampPoint, type LampType } from './lamps';
import { lookFor } from './looks';
import { createWindowMaterial, patchHull, type SurfaceUniforms } from './surfaces';

export interface LiveShip {
  object: THREE.Group;
  /** Off shows the same ship with steady lights and a still exhaust. */
  setEffects: (on: boolean) => void;
  /** Call once per drawn frame, after the clock has moved. */
  update: () => void;
  dispose: () => void;
}

interface Points {
  engines: EnginePoint[];
  lamps: LampPoint[];
}

/** Reads the named points the build scripts put in every model. */
function readPoints(scene: THREE.Object3D): Points {
  const points: Points = { engines: [], lamps: [] };
  scene.traverse((node) => {
    const { kind, radius, depth, type, size } = node.userData;
    if (kind === 'engine') {
      points.engines.push({
        position: node.position.clone(),
        quaternion: node.quaternion.clone(),
        radius: radius as number,
        depth: depth as number,
        core: node.userData.core as number[],
        rounding: node.userData.rounding as number,
        hole: node.userData.hole as number,
        power: node.userData.power as number,
      });
    } else if (kind === 'light') {
      points.lamps.push({
        position: node.position.clone(),
        normal: new THREE.Vector3(0, 0, 1).applyQuaternion(node.quaternion),
        type: type as LampType,
        size: size as number,
      });
    }
  });
  return points;
}

/** Brings any exported ship to life. It needs nothing beyond what is in the file. */
export function createLiveShip(
  scene: THREE.Object3D,
  quality: 'full' | 'light',
  moment = 0,
): LiveShip {
  const time = createShipTime(moment);
  scene.updateMatrixWorld(true);
  const object = new THREE.Group();
  let ship: THREE.Object3D | undefined;
  scene.traverse((node) => {
    if (node.userData.scheme) ship ??= node;
  });
  const info = ship?.userData ?? {};
  const look = lookFor(ship?.name ?? '');
  const points = readPoints(scene);

  const body = new THREE.Color().setRGB(...look.flame.body).multiplyScalar(2.6);
  const bay = new THREE.Color().setRGB(...((info.bay as [number, number, number]) ?? [1, 1, 1]));
  const uniforms: SurfaceUniforms = {
    uEngineLight: { value: body.clone() },
    uBayLight: { value: bay.multiplyScalar(1.5) },
    uBay: { value: 1 },
    uLive: { value: 1 },
    uBelly: { value: look.belly ?? 0.1 },
  };

  const owned: { dispose: () => void }[] = [];
  const still: THREE.Object3D[] = [];
  const live: THREE.Object3D[] = [];
  let throat: THREE.MeshStandardMaterial | undefined;

  scene.traverse((node) => {
    if (!(node as THREE.Mesh).isMesh) return;
    const part = node as THREE.Mesh;
    const source = part.material as THREE.MeshStandardMaterial;
    const geometry = part.geometry as THREE.BufferGeometry;
    // Our own name for the second set of coordinates, so three.js ignores it.
    const baked = geometry.getAttribute('uv1');
    if (baked) {
      geometry.setAttribute('aGlow', baked);
      geometry.deleteAttribute('uv1');
    }
    let material: THREE.Material = source;
    if (source.name === 'hull') material = patchHull(source, uniforms, time, false);
    else if (source.name === 'plates' || source.name === 'accent') {
      material = patchHull(source, uniforms, time, true);
      for (const map of [source.map, source.normalMap]) if (map) map.anisotropy = 8;
    } else if (source.name === 'windows') material = createWindowMaterial(uniforms, time, look);
    else if (source.name === 'engine_glow') material = throat = source.clone();
    if (material !== source) owned.push(material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = source.name;
    mesh.matrixAutoUpdate = false;
    // Armour first: it hides most of the machinery, which then costs nothing.
    if (source.name === 'plates' || source.name === 'accent') mesh.renderOrder = -1;
    mesh.matrix.copy(node.matrixWorld);
    object.add(mesh);
    if (source.name === 'exhaust') still.push(mesh);
  });

  if (points.engines.length) {
    const flames = createFlames(points.engines, look.flame, quality === 'full' ? 18 : 9, time);
    live.push(flames);
    owned.push(flames.geometry, flames.material as THREE.Material);
  }
  if (points.lamps.length || points.engines.length) {
    const lamps = createLamps(points.lamps, points.engines, look, time);
    live.push(lamps);
    owned.push(lamps.geometry, lamps.material as THREE.Material);
  }
  if (live.length) object.add(...live);

  const seed = moment + points.engines.length + points.lamps.length * 0.37;
  const glow = throat?.emissiveIntensity ?? 1;
  let on = true;
  const setEffects = (value: boolean) => {
    on = value;
    uniforms.uLive.value = value ? 1 : 0;
    for (const part of live) part.visible = value;
    // Models without engine points keep their still exhaust.
    for (const part of still) part.visible = !value || !points.engines.length;
  };
  setEffects(true);
  time.update();

  return {
    object,
    setEffects,
    update() {
      const t = time.update();
      const flicker = on ? wobble(t, seed, look.flame.flicker) : 1;
      uniforms.uEngineLight.value.copy(body).multiplyScalar(flicker);
      if (throat) throat.emissiveIntensity = glow * (on ? 0.35 * flicker : 1);
      const breath = 0.1 * Math.sin(t * 0.41 + seed) + 0.05 * Math.sin(t * 0.97 + seed * 2);
      uniforms.uBay.value = on && clock.motion.value ? 0.95 + breath : 1;
    },
    dispose() {
      for (const item of owned) item.dispose();
    },
  };
}

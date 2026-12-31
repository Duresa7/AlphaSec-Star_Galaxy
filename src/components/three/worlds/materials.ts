import * as THREE from 'three';
import {
  ATMOSPHERE_SHELL,
  RING_INNER,
  RING_OUTER,
  seedOffset,
} from '@/components/three/proceduralPlanetMaterial';
import type { WorldKind } from '@/config/worlds';
import { SUN_POSITION } from '@/config/lightingConfig';
import { RELIEF, type Detailed, type Pictures } from './bake';
import {
  AIR_FRAGMENT,
  AIR_VERTEX,
  CLOUD_FRAGMENT,
  AROUND_FRAGMENT,
  AROUND_VERTEX,
  CLOUD_VERTEX,
  LAND_FRAGMENT,
  LAND_VERTEX,
  RING_FRAGMENT,
  RING_VERTEX,
} from './viewShaders';

const value = <T>(initial: T) => ({ value: initial });

/** What the layers of one planet have in common. Each reads what it needs. */
export const createShared = () => ({
  uLightDir: value(new THREE.Vector3(...SUN_POSITION).normalize()),
  uHeight: value<THREE.CubeTexture | null>(null),
  uColor: value<THREE.CubeTexture | null>(null),
  uNormal: value<THREE.CubeTexture | null>(null),
  uCloud: value<THREE.CubeTexture | null>(null),
  uRelief: value(0),
  uLevel: value(0),
  uBlur: value(0),
  uAir: value(new THREE.Color()),
  uGlow: value(new THREE.Color()),
  uCloudColor: value(new THREE.Color()),
  uBoltColor: value(new THREE.Color()),
  uBolt: value(new THREE.Vector4()),
  uAirAmount: value(0),
  uHaze: value(0),
  uLights: value(0),
  uAlways: value(0),
  uCloudAt: value(0),
  uThick: value(0),
  uCloudy: value(0),
  uShell: value(ATMOSPHERE_SHELL),
  uCloudTurn: value(new THREE.Vector2(1, 0)),
  /** How far what glows has run. */
  uStream: value(0),
  uRings: value(0),
  uRingColor: value(new THREE.Color()),
  /** Where the bands and gaps of the rings are. */
  uRingWay: value(new THREE.Vector4()),
  /** Straight up from the rings, as the turning land sees it. */
  uRingUp: value(new THREE.Vector3(0, 1, 0)),
  /** Where the planet is in the scene, and how large. */
  uHome: value(new THREE.Vector4(0, 0, 0, 1)),
});
export type Shared = ReturnType<typeof createShared>;

const RING_SIZE = { RING_INNER: RING_INNER.toFixed(3), RING_OUTER: RING_OUTER.toFixed(3) };

export const createLandMaterial = (uniforms: Shared) =>
  new THREE.ShaderMaterial({
    vertexShader: LAND_VERTEX,
    fragmentShader: LAND_FRAGMENT,
    defines: { SHADOW_STEPS: 5, ...RING_SIZE },
    uniforms,
  });

export const createCloudMaterial = (uniforms: Shared) =>
  new THREE.ShaderMaterial({
    vertexShader: CLOUD_VERTEX,
    fragmentShader: CLOUD_FRAGMENT,
    defines: { CLOUD_STEPS: 4 },
    uniforms,
    transparent: true,
    depthWrite: false,
  });

export const createAirMaterial = (uniforms: Shared) =>
  new THREE.ShaderMaterial({
    vertexShader: AIR_VERTEX,
    fragmentShader: AIR_FRAGMENT,
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
  });

export const createAroundMaterial = (uniforms: Shared) =>
  new THREE.ShaderMaterial({
    vertexShader: AROUND_VERTEX,
    fragmentShader: AROUND_FRAGMENT,
    uniforms,
  });

/** The rings are a few thin layers above each other, so that they have a body from the side. */
export const RING_LAYERS = [-1, 0, 1];
export const createRingMaterial = (uniforms: Shared, layer: number) =>
  new THREE.ShaderMaterial({
    vertexShader: RING_VERTEX,
    fragmentShader: RING_FRAGMENT,
    defines: RING_SIZE,
    uniforms: { ...uniforms, uLayer: value(layer) },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

/** Their light comes from the ground, or from so deep down that the sun never gets there. */
const GLOWS_BY_DAY: WorldKind[] = ['sprawl', 'lava', 'ice', 'crystal', 'broken'];

/** Everything that needs no new pictures. */
export function showLook(u: Shared, look: Detailed) {
  const { world } = look;
  const { relief, level } = RELIEF[world.kind];
  u.uRelief.value = relief;
  u.uLevel.value = level;
  u.uAir.value.set(look.atmosphereColor);
  u.uGlow.value.set(look.nightLightColor);
  u.uBoltColor.value.set(look.nightLightColor);
  u.uCloudColor.value.set(look.cloudColor);
  u.uAirAmount.value = Math.min(1, look.atmosphere);
  u.uHaze.value = world.haze;
  u.uLights.value = look.nightLights;
  u.uAlways.value = GLOWS_BY_DAY.includes(world.kind) ? 1 : 0;
  u.uCloudAt.value = relief * 0.08 + 0.006 + 0.045 * world.cloudHeight;
  u.uThick.value = 0.012 + 0.03 * world.cloudHeight;
  u.uRings.value = look.rings;
  u.uRingColor.value.set(look.ringColor);
  const { x, y, z } = seedOffset(look.seed + 313);
  u.uRingWay.value.set(x, y, z, x / 64);
  u.uCloudy.value = look.clouds > 0 || world.storms > 0 ? 1 : 0;
}

export function showPictures(u: Shared, pictures: Pictures, across: number) {
  u.uHeight.value = pictures.height;
  u.uColor.value = pictures.color;
  u.uNormal.value = pictures.normal;
  u.uCloud.value = pictures.cloud;
  // A corner stands for the land around it, or thin peaks would flicker in and out.
  u.uBlur.value = Math.max(0, Math.log2(pictures.heightSide / across));
}

let samples: THREE.Group | undefined;
/** One of everything a detailed planet is drawn with, to build it before it is needed. */
export function sampleMaterials() {
  if (samples) return samples;
  const shared = createShared();
  const shape = new THREE.SphereGeometry(1, 4, 4);
  const around = createAroundMaterial(shared);
  samples = new THREE.Group();
  for (const material of [
    createLandMaterial(shared),
    createCloudMaterial(shared),
    createAirMaterial(shared),
    createRingMaterial(shared, 0),
    around,
  ]) {
    samples.add(new THREE.Mesh(shape, material));
  }
  // Many of the same are drawn in one go, which is built separately.
  samples.add(new THREE.InstancedMesh(shape, around, 1));
  return samples;
}

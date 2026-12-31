import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  ATMOSPHERE_SHELL,
  CLOUD_SHELL,
  createAtmosphereMaterial,
  createCloudMaterial,
  createRingMaterial,
  createSurfaceMaterial,
  planetLayers,
  RING_INNER,
  RING_OUTER,
  RING_TILT,
  updateAtmosphereMaterial,
  updateCloudMaterial,
  updateRingMaterial,
  updateSurfaceMaterial,
} from '@/components/three/proceduralPlanetMaterial';
import type { PlanetAppearance } from '@/types';
import { MARKER_VIEW, type MarkerPicture } from './markerPictures';
import { developer } from './markerShapes';
import {
  hangPicture,
  holdPicture,
  nextSitting,
  PICTURE_SIDES,
  releasePicture,
  type Held,
  type PictureSize,
  type Sitting,
} from './pictureStore';
import type { Marker } from './markers';

/** Fewer corners than up close, and still round at this size. */
const DETAIL = 48;

/** One planet that takes on the looks of each in turn, with the layers it has up close. */
function createModel(first: PlanetAppearance) {
  const surface = createSurfaceMaterial(first);
  const clouds = createCloudMaterial(first);
  const atmosphere = createAtmosphereMaterial(first);
  const rings = createRingMaterial(first);
  const ball = (radius: number, detail: number, material: THREE.Material) =>
    new THREE.Mesh(new THREE.SphereGeometry(radius, detail, detail), material);
  const layers = {
    surface: ball(1, DETAIL, surface),
    clouds: ball(CLOUD_SHELL, DETAIL * 0.75, clouds),
    atmosphere: ball(ATMOSPHERE_SHELL, DETAIL * 0.5, atmosphere),
    rings: new THREE.Mesh(new THREE.RingGeometry(RING_INNER, RING_OUTER, DETAIL * 2), rings),
  };
  layers.rings.rotation.set(...RING_TILT);
  const scene = new THREE.Scene();
  // A planet brings its own light. These are here so that it is built as it is up close.
  scene.add(new THREE.DirectionalLight(), new THREE.DirectionalLight(), ...Object.values(layers));
  return {
    scene,
    wear(appearance: PlanetAppearance) {
      updateSurfaceMaterial(surface, appearance);
      updateCloudMaterial(clouds, appearance);
      updateAtmosphereMaterial(atmosphere, appearance);
      updateRingMaterial(rings, appearance);
      for (const [layer, shown] of Object.entries(planetLayers(appearance))) {
        layers[layer as keyof typeof layers].visible = shown;
      }
    },
    dispose() {
      for (const { geometry, material } of Object.values(layers)) {
        geometry.dispose();
        material.dispose();
      }
    },
  };
}

function createStudio(gl: THREE.WebGLRenderer) {
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), developer());
  paper.frustumCulled = false;
  const flat = new THREE.OrthographicCamera();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 60);
  camera.position.set(...MARKER_VIEW.planet.eye);
  camera.lookAt(0, 0, 0);
  const negative = (size: PictureSize) =>
    new THREE.WebGLRenderTarget(PICTURE_SIDES[size], PICTURE_SIDES[size], {
      type: THREE.HalfFloatType,
      samples: 4,
    });
  /** They take up room only while pictures are being taken. */
  const negatives = { small: negative('small'), large: negative('large') };
  let model: ReturnType<typeof createModel> | undefined;
  let ready = false;

  return {
    /** Building how a planet is drawn takes a moment the first time. Nothing waits for it. */
    prepare({ appearance }: Sitting) {
      if (model) return ready;
      model = createModel(appearance);
      const go = () => void (ready = true);
      const before = gl.getRenderTarget();
      gl.setRenderTarget(negatives.small);
      gl.compileAsync(model.scene, camera).then(go, go);
      gl.setRenderTarget(before);
      return false;
    },
    take({ appearance, reach, size }: Sitting) {
      const side = PICTURE_SIDES[size];
      const print = new THREE.WebGLRenderTarget(side, side, {
        depthBuffer: false,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
      });
      const before = {
        target: gl.getRenderTarget(),
        color: gl.getClearColor(new THREE.Color()),
        alpha: gl.getClearAlpha(),
      };
      model!.wear(appearance);
      camera.zoom = 1 / reach;
      camera.updateProjectionMatrix();
      gl.setClearColor('#000000', 0);
      gl.setRenderTarget(negatives[size]);
      gl.clear();
      gl.render(model!.scene, camera);
      paper.material.uniforms.uNegative.value = negatives[size].texture;
      gl.setRenderTarget(print);
      gl.render(paper, flat);
      gl.setRenderTarget(before.target);
      gl.setClearColor(before.color, before.alpha);
      return print;
    },
    clear() {
      negatives.small.dispose();
      negatives.large.dispose();
    },
    dispose() {
      this.clear();
      model?.dispose();
      paper.geometry.dispose();
      paper.material.dispose();
    },
  };
}

/** What a picture costs, and what a frame has to spare. The map has to stay smooth on the way. */
const COST = { small: 1, large: 4 };
const TO_SPARE = { still: 8, moving: 4 };
/** Of its height, how far the camera may drift within a frame and still count as still. */
const DRIFT = 0.0005;
/** Frames without work after which the room is cleared. */
const IDLE = 180;

/** Frames after the map has appeared before pictures are prepared that nobody has asked for yet. */
const REST = 20;

/** Has a small picture of everything on the map at hand, so that zooming in finds them there. */
function usePrepared(markers: Marker[]) {
  const ready = useRef(new Map<string, Held>());
  const left = useRef<MarkerPicture[]>([]);
  useEffect(() => {
    const wanted = new Map(
      markers.flatMap(({ picture }) => (picture ? [[picture.key, picture]] : [])),
    );
    for (const [key, held] of ready.current) {
      if (wanted.has(key)) continue;
      releasePicture(held);
      ready.current.delete(key);
    }
    left.current = [...wanted.values()].filter(({ key }) => !ready.current.has(key));
  }, [markers]);
  useEffect(() => {
    const all = ready.current;
    return () => {
      for (const held of all.values()) releasePicture(held);
      all.clear();
    };
  }, []);
  return () => {
    const next = left.current.pop();
    if (next) ready.current.set(next.key, holdPicture(next, 'small'));
  };
}

/**
 * Takes the pictures of planets that have no file of their own, a few in every frame, and prepares
 * those of the whole map while there is nothing else to do.
 */
export function PictureStudio({ markers, idle: resting }: { markers: Marker[]; idle: boolean }) {
  const prepareNext = usePrepared(markers);
  const gl = useThree((s) => s.gl);
  const studio = useRef<ReturnType<typeof createStudio>>(null);
  const idle = useRef(0);
  const seen = useRef(new THREE.Vector3());
  const since = useRef(0);
  useEffect(
    () => () => {
      studio.current?.dispose();
      studio.current = null;
    },
    [gl],
  );
  useFrame(({ camera }) => {
    const moving = seen.current.distanceTo(camera.position) > camera.position.y * DRIFT;
    seen.current.copy(camera.position);
    let left = moving ? TO_SPARE.moving : TO_SPARE.still;
    idle.current += 1;
    if (idle.current === IDLE) studio.current?.clear();
    since.current = resting ? since.current + 1 : 0;
    if (since.current > REST && !nextSitting()) prepareNext();
    for (let next = nextSitting(); next && left > 0; next = nextSitting()) {
      studio.current ??= createStudio(gl);
      idle.current = 0;
      if (!studio.current.prepare(next)) return;
      left -= COST[next.size];
      const print = studio.current.take(next);
      hangPicture(next.key, print.texture, () => print.dispose());
    }
  });
  return null;
}

import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { buildAhead } from '@/components/three/buildAhead';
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
import { canBake, isDetailed, workshopOf, type Detailed } from '@/components/three/worlds/bake';
import { createPortrait } from '@/components/three/worlds/portrait';
import type { PlanetAppearance } from '@/types';
import { isCloseUp } from '../core/selection';
import { MARKER_VIEW, type MarkerPicture } from './markerPictures';
import { developer } from './markerShapes';
import {
  hangPicture,
  holdPicture,
  isNeeded,
  isWaiting,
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

/** Pixels along each face of a detailed planet's land. A little sharper than its picture shows. */
const LAND_SIDE = { small: 96, large: 256 } as const;
/** How finely each face is divided, so that no piece holds up a frame. */
const LAND_PIECES = { small: 1, large: 3 } as const;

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
  let portrait: ReturnType<typeof createPortrait> | undefined;
  let portraitReady = false;
  /** The detailed planet being worked on. They take several frames each, one after the other. */
  let subject: Sitting | null = null;

  /** Has the chip build how something is drawn, off to the side. */
  const build = (scene: THREE.Scene, go: () => void) => {
    const before = gl.getRenderTarget();
    gl.setRenderTarget(negatives.small);
    void buildAhead(gl, scene, camera).then(go, go);
    gl.setRenderTarget(before);
  };

  return {
    /** Building how a planet is drawn takes a moment the first time. Nothing waits for it. */
    prepare({ appearance }: Sitting) {
      if (!model) {
        model = createModel(appearance);
        build(model.scene, () => void (ready = true));
      }
      return ready;
    },
    take(sitting: Sitting) {
      model!.wear(sitting.appearance);
      return this.photograph(model!.scene, sitting);
    },
    /**
     * Works on the picture of a detailed planet, with so much effort. Hands it over once
     * all of it is there, and never before.
     */
    portray(next: Sitting, effort: number) {
      if (!portrait) {
        portrait = createPortrait(gl);
        build(portrait.scene, () => void (portraitReady = true));
      }
      if (subject && !isWaiting(subject)) this.rest();
      if (!subject) {
        const look = next.appearance as Detailed;
        if (!portraitReady || !workshopOf(gl).isReady(look.world.kind)) return null;
        subject = next;
        portrait.begin(look, LAND_SIDE[next.size], LAND_PIECES[next.size]);
      }
      if (!portrait.work(effort)) return null;
      const done = subject;
      subject = null;
      return { key: done.key, print: this.photograph(portrait.scene, done) };
    },
    get isPortraying() {
      return subject !== null;
    },
    /** Puts an unfinished one down. It stays in line, and is started again. */
    rest() {
      if (subject) portrait?.rest();
      subject = null;
    },
    photograph(scene: THREE.Scene, { reach, size }: Sitting) {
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
      camera.zoom = 1 / reach;
      camera.updateProjectionMatrix();
      gl.setClearColor('#000000', 0);
      gl.setRenderTarget(negatives[size]);
      gl.clear();
      gl.render(scene, camera);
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
      this.rest();
      portrait?.clear();
    },
    dispose() {
      this.clear();
      model?.dispose();
      portrait?.dispose();
      paper.geometry.dispose();
      paper.material.dispose();
    },
  };
}

type Studio = ReturnType<typeof createStudio>;

/** Whether the tools for detailed planets are in use, other than for a picture. */
const busyElsewhere = (gl: THREE.WebGLRenderer, studio: Studio | null) =>
  !studio?.isPortraying && workshopOf(gl).isBusy;

/** What a picture costs, and what a frame has to spare. The map has to stay smooth on the way. */
const COST = { small: 1, large: 4 };
const TO_SPARE = { still: 8, moving: 4 };
/**
 * How much of a detailed planet is worked on in a frame, in pixels of its land: some four
 * thousandths of a second on a chip without memory of its own. While the map moves only those in
 * sight are worked on, and more slowly.
 */
const EFFORT = { still: 30_000, moving: 13_000 };
/** Of its height, how far the camera may drift within a frame and still count as still. */
const DRIFT = 0.0005;
/** Frames without work after which the room is cleared. */
const IDLE = 180;

/** Frames after the map has appeared before pictures are prepared that nobody has asked for yet. */
const REST = 20;

/** Frames in which nothing moves around an opened place before pictures go on being taken. */
const CALM = 20;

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
  const studio = useRef<Studio>(null);
  const idle = useRef(0);
  const seen = useRef(new THREE.Vector3());
  const since = useRef(0);
  const calm = useRef(0);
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
    const able = canBake(gl);
    const detailed = ({ appearance }: Sitting) => able && isDetailed(appearance);
    const plain = (sitting: Sitting) => !detailed(sitting);
    // Detailed ones take a while. The others are not kept waiting by them.
    if (since.current > REST && !nextSitting(plain)) prepareNext();
    for (let next = nextSitting(plain); next && left > 0; next = nextSitting(plain)) {
      studio.current ??= createStudio(gl);
      idle.current = 0;
      if (!studio.current.prepare(next)) break;
      left -= COST[next.size];
      const print = studio.current.take(next);
      hangPicture(next.key, print.texture, () => print.dispose());
    }
    // Whatever is open close by is made with the same tools, and goes first.
    calm.current =
      isCloseUp() && !moving && !busyElsewhere(gl, studio.current) ? calm.current + 1 : 0;
    if (isCloseUp() && calm.current < CALM) return studio.current?.rest();
    // Building a kind of land for the first time holds up the picture, so that waits for a moment
    // in which nothing moves. Those nobody needs yet leave it to whoever builds them ahead.
    const next = nextSitting((sitting) => {
      if (!detailed(sitting)) return false;
      const needed = isNeeded(sitting);
      const built = workshopOf(gl).wasBuilt(sitting.appearance.world!.kind);
      return moving ? needed && built : needed || built;
    });
    if (!next) return;
    studio.current ??= createStudio(gl);
    idle.current = 0;
    const done = studio.current.portray(next, moving ? EFFORT.moving : EFFORT.still);
    if (done) hangPicture(done.key, done.print.texture, () => done.print.dispose());
  });
  return null;
}

import * as THREE from 'three';
import { DEFAULT_MAP_POSE, DISTANCE_LIMITS, type CameraPose } from '@/components/three/cameraRig';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { clamp } from '@/utils/math';

/**
 * What the interface needs to know about the camera, frame by frame. Kept outside React because it
 * changes sixty times a second. The camera itself is owned by CameraController.
 */

export const MAP_FOV = 60;
/** How briskly the picture slides to its new middle, and what is in it changes size along with it. */
export const FRAMING_SPEED = 7;
const HALF_VIEW = Math.tan((MAP_FOV * Math.PI) / 360);

/** How many pixels something of a size takes up at some distance from the camera. */
export const paintedRadius = (size: number, distance: number, screen: number) =>
  (size * screen) / (2 * distance * HALF_VIEW);

/** Pixels along each edge of the screen that an interface covers. */
export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** How far something sticks up from the bottom. It hides things, but the view ignores it. */
  lip?: number;
}

const NONE: Insets = { left: 0, right: 0, top: 0, bottom: 0 };

export const mapView = {
  camera: null as THREE.PerspectiveCamera | null,
  width: window.innerWidth,
  height: window.innerHeight,
  /** The place being shown or approached, as named by the camera. Null on the galaxy map. */
  placeId: null as string | null,
  /** How far the camera still has to travel, as it looks on screen. Zero when still. */
  remaining: 0,
  /** What the current interface covers. */
  insets: NONE,
  /** What it covered when the view was last framed. */
  framed: NONE,
  /** The view was framed anew around something already in sight, which eases to its new size. */
  easing: false,
  /** The map opens above its middle, as it used to, and not with the whole galaxy in view. */
  opensClose: false,
  /** Asks for the opening view at once, without a move. Cleared when it has been taken. */
  startOver: true,
  /** Where the middle of the view is drawn, in pixels from the middle of the screen. */
  offset: { x: 0, y: 0 },
};

/** Run after every frame's marker positions are known. Pins interface pieces to the map. */
export const frameListeners = new Set<() => void>();

/** Where a held marker or a new planet would land. Null means the middle of the view. */
export const landing: { point: { x: number; z: number } | null } = { point: null };

/**
 * Centres the view in the part of the screen nothing covers. Called when the camera sets off
 * somewhere, and never just because the interface changed: the galaxy stays put under that.
 */
export function reframe() {
  mapView.framed = mapView.insets;
  mapView.easing = false;
}

/** The same for an interface that made or took room itself, around what stays in sight. */
export function reframeInPlace() {
  mapView.framed = mapView.insets;
  mapView.easing = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Shows the opening view, framed for everything that has loaded and the look around it. */
export function startOver() {
  reframe();
  mapView.startOver = true;
}

const freeArea = ({ left, right, top, bottom }: Insets) => ({
  width: Math.max(160, mapView.width - left - right),
  height: Math.max(160, mapView.height - top - bottom),
});

export const framedOffset = () => {
  const { left, right, top, bottom } = mapView.framed;
  return { x: (left - right) / 2, y: (top - bottom) / 2 };
};

/** Radius at which something `distance` away fills `share` of the uncovered area. */
export function radiusFilling(share: number, distance: number) {
  const free = freeArea(mapView.framed);
  return ((share * Math.min(free.width, free.height)) / mapView.height) * distance * HALF_VIEW;
}

/** On a screen this low the strip along the top is needed too. */
const LOW = 120;
/** With less than this there is nothing to see, whatever is done. */
const HIDDEN = 40;

/** What is in sight, in pixels from the middle of the view. */
export interface Sight {
  left: number;
  right: number;
  down: number;
  up: number;
}

/** What something has to fit into to be seen whole, and how large things look there. */
export function framedView(): { sight: Sight; pixelsPerUnit: number } {
  const { left, right, top, bottom, lip = 0 } = mapView.framed;
  const { width, height } = mapView;
  const pixelsPerUnit = height / 2 / HALF_VIEW;
  const middle = { x: (left + width - right) / 2, y: (top + height - bottom) / 2 };
  const floor = height - bottom - lip;
  const ceiling = floor - top < LOW ? 0 : top;
  if (floor - ceiling < HIDDEN) {
    const free = freeArea(mapView.framed);
    const [x, y] = [free.width / 2, free.height / 2];
    return { sight: { left: -x, right: x, down: -y, up: y }, pixelsPerUnit };
  }
  return {
    sight: {
      left: left - middle.x,
      right: width - right - middle.x,
      down: middle.y - floor,
      up: middle.y - ceiling,
    },
    pixelsPerUnit,
  };
}

const EDGE = 14;
const FARTHEST = 420;
/** Nothing this close to the middle half counts as far away, however tight that half is. */
const LEAST_REACH = 200;

/**
 * From where to where most things lie along one axis. Something far beyond the rest, such as a
 * fleet someone parked in deep space, would otherwise shrink the galaxy into a corner.
 */
function extent(values: number[]): [number, number] {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (share: number) => sorted[Math.round(share * (sorted.length - 1))];
  const reach = Math.max(2 * (at(0.75) - at(0.25)), LEAST_REACH);
  const near = sorted.filter((v) => v >= at(0.25) - reach && v <= at(0.75) + reach);
  return [near[0], near[near.length - 1]];
}

type Charted = Pick<ReturnType<typeof useGalaxyDataStore.getState>, 'systems' | 'fleets'>;

function areaOf({ systems, fleets }: Charted) {
  const points = [...systems, ...fleets].map((item) => item.position);
  if (!points.length) return null;
  return { x: extent(points.map((p) => p.x)), z: extent(points.map((p) => p.z)) };
}

let measured: (Charted & { area: ReturnType<typeof areaOf> }) | undefined;

/** Where the charted galaxy lies. Asked in every frame, and it only changes with what is on it. */
function chartedArea() {
  const { systems, fleets } = useGalaxyDataStore.getState();
  if (measured?.systems !== systems || measured.fleets !== fleets) {
    measured = { systems, fleets, area: areaOf({ systems, fleets }) };
  }
  return measured.area;
}

/** Straight above the charted galaxy, close enough to fill the uncovered area. */
export function wholeGalaxy(): CameraPose {
  const area = chartedArea();
  if (!area) return DEFAULT_MAP_POSE;
  const {
    x: [x0, x1],
    z: [z0, z1],
  } = area;
  const free = freeArea(mapView.insets);
  const perPixel = Math.max((x1 - x0 + EDGE * 2) / free.width, (z1 - z0 + EDGE * 2) / free.height);
  return {
    ...DEFAULT_MAP_POSE,
    target: { x: (x0 + x1) / 2, y: 0, z: (z0 + z1) / 2 },
    distance: clamp(
      (perPixel * mapView.height) / (2 * HALF_VIEW),
      DISTANCE_LIMITS.topdown.min,
      FARTHEST,
    ),
  };
}

/** Where the map opens, and where it goes back to. */
export const homePose = () => (mapView.opensClose ? DEFAULT_MAP_POSE : wholeGalaxy());

const ASK_AGAIN_MS = 500;
const asked = { at: -Infinity, distance: 0 };

/** How far away the whole galaxy is in view. Cheap enough to ask in every frame. */
export function galaxyDistance() {
  const now = performance.now();
  if (now - asked.at > ASK_AGAIN_MS) {
    asked.at = now;
    asked.distance = wholeGalaxy().distance;
  }
  return asked.distance;
}

/** How much of the map one pixel covers, seen from a height. */
export const unitsPerPixel = (height: number) => (2 * height * HALF_VIEW) / mapView.height;

const ray = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hit = new THREE.Vector3();

/** The spot on the map under a pixel. */
export function ground(px: number, py: number): { x: number; z: number } | null {
  if (!mapView.camera) return null;
  pointer.set((px / mapView.width) * 2 - 1, -(py / mapView.height) * 2 + 1);
  ray.setFromCamera(pointer, mapView.camera);
  const point = ray.ray.intersectPlane(plane, hit);
  return point ? { x: point.x, z: point.z } : null;
}

export const middlePixel = () => ({
  x: mapView.width / 2 + mapView.offset.x,
  y: mapView.height / 2 + mapView.offset.y,
});

/** The spot in the middle of the view, where a crosshair points. */
export const middleSpot = () => {
  const { x, y } = middlePixel();
  return ground(x, y) ?? { x: 0, z: 0 };
};

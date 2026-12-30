import * as THREE from 'three';
import { DEFAULT_MAP_POSE, DISTANCE_LIMITS, type CameraPose } from '@/components/three/cameraRig';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { clamp } from '@/utils/math';

/**
 * What the interface needs to know about the camera, frame by frame. Kept outside React because it
 * changes sixty times a second. The camera itself is owned by CameraController.
 */

export const MAP_FOV = 60;
const HALF_VIEW = Math.tan((MAP_FOV * Math.PI) / 360);

/** Pixels along each edge of the screen that an interface covers. */
export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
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

const EDGE = 14;
const FARTHEST = 420;

/** Straight above everything that has been charted, close enough to fill the uncovered area. */
export function homePose(): CameraPose {
  const { systems, fleets } = useGalaxyDataStore.getState();
  const points = [...systems, ...fleets].map((item) => item.position);
  if (!points.length) return DEFAULT_MAP_POSE;
  const xs = points.map((p) => p.x);
  const zs = points.map((p) => p.z);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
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

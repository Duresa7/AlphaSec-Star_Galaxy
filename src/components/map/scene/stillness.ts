import type * as THREE from 'three';
import { mapView } from './mapView';

/*
 * Most of the time nobody touches the map, and then a frame comes out like the one before it.
 * These tell when that is so.
 */

/** Less than the graphics chip can tell apart, and more than the camera trembles at rest. */
const SAME = { place: 1e-6, turn: 1e-9 };

/** Tells whether the camera or the screen has changed since it last said so. */
export function watchView() {
  const seen = new Float64Array(34).fill(NaN);
  return (camera: THREE.Camera) => {
    const view = camera.matrixWorldInverse.elements;
    const lens = camera.projectionMatrix.elements;
    let same = seen[32] === mapView.width && seen[33] === mapView.height;
    for (let i = 0; same && i < 16; i++) {
      // The last column of the view is where things are, and the rest is how they are turned.
      same =
        Math.abs(view[i] - seen[i]) <= (i >= 12 ? SAME.place : SAME.turn) &&
        Math.abs(lens[i] - seen[16 + i]) <= SAME.turn;
    }
    if (same) return false;
    seen.set(view);
    seen.set(lens, 16);
    seen[32] = mapView.width;
    seen[33] = mapView.height;
    return true;
  };
}

/**
 * Whether a name has become wider or narrower than when it got its place. Nobody tells of that: a
 * font may arrive late, or the browser translates the page.
 */
export function isResized(
  places: ReadonlyMap<string, { w: number; h: number }>,
  names: ReadonlyMap<string, HTMLElement>,
) {
  for (const [id, { w, h }] of places) {
    const name = names.get(id);
    if (name && (name.offsetWidth !== w || name.offsetHeight !== h)) return true;
  }
  return false;
}

/** After so many seconds everything that eases to its place is there. */
const SETTLES = 2;
/** Even then it is looked at again this often, in case something changed that nobody told of. */
export const LOOKS_AGAIN = 1;
/** A frame that took long, or came after a pause, counts for no more than this. */
const LONGEST_FRAME = 0.1;

/** Tells when a frame can be left out, as nothing it goes by has changed for a while. */
export function createRest() {
  const viewChanged = watchView();
  let known: unknown[] = [];
  let quiet = 0;
  let since = 0;
  return (camera: THREE.Camera, dt: number, goesBy: unknown[]) => {
    const moved = viewChanged(camera);
    if (moved || goesBy.length !== known.length || goesBy.some((v, i) => v !== known[i])) {
      known = goesBy;
      quiet = since = 0;
      return false;
    }
    const seconds = Math.min(dt, LONGEST_FRAME);
    quiet += seconds;
    since += seconds;
    if (quiet < SETTLES) return false;
    if (since < LOOKS_AGAIN) return true;
    since = 0;
    return false;
  };
}

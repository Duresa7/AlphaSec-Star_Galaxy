import * as THREE from 'three';
import type { ShipModelType } from '@/types';
import { formationCorners, TABLE } from '@/utils/formation';
import type { Sight } from './mapView';

/** Where the camera ends up at a fleet, from its framing of the place, and roughly which way that is. */
const EYE = new THREE.Vector3(6, 4, 12);
export const FLEET_DISTANCE = EYE.length();
const AZIMUTH = 0.46;

/** Turns the fleet three quarters towards whoever arrives. */
export const FLEET_TURN = AZIMUTH + Math.PI + 0.75;
export const FLEET_SCALE = 0.38;

const FORWARD = EYE.clone().negate().normalize();
const RIGHT = new THREE.Vector3().crossVectors(FORWARD, new THREE.Vector3(0, 1, 0)).normalize();
const UP = new THREE.Vector3().crossVectors(RIGHT, FORWARD);
const UPRIGHT = new THREE.Vector3(0, 1, 0);

/** The nearest edge of the table under the ships. */
const RIM = [-0.5, 0, 0.5].map((turn) => {
  const angle = AZIMUTH + turn;
  const { radius, y } = TABLE;
  return new THREE.Vector3(Math.sin(angle) * radius, y, Math.cos(angle) * radius).multiplyScalar(
    FLEET_SCALE,
  );
});

/** Pixels between the outermost ship and the edge, or less where there is little room. */
const MARGIN = 12;
const ROUNDS = 6;

/**
 * Fits a whole formation into the part of the screen nothing covers. Where there is room, nothing
 * changes. Where there is not, it first moves over and then shrinks, as little as it takes. The
 * camera flies as it always does.
 *
 * With a table under them, the ships also move up, as far as there is room above them, until the
 * nearest edge of it can be seen.
 */
export function fitFleet({
  lead,
  escorts,
  radius,
  sight,
  pixelsPerUnit,
  table = false,
}: {
  lead: ShipModelType;
  escorts: ShipModelType[];
  /** The size it has when there is room. */
  radius: number;
  sight: Sight;
  /** How many pixels a unit takes up at a distance of one. */
  pixelsPerUnit: number;
  table?: boolean;
}) {
  const corners = formationCorners(lead, escorts).map((corner) => {
    const point = new THREE.Vector3(...corner);
    return point.multiplyScalar(FLEET_SCALE).applyAxisAngle(UPRIGHT, FLEET_TURN);
  });
  const position = new THREE.Vector3();
  const point = new THREE.Vector3();
  let scale = radius;

  /** From where to where it reaches, in pixels from the middle. */
  const extent = (axis: THREE.Vector3, points = corners) => {
    let least = Infinity;
    let most = -Infinity;
    for (const corner of points) {
      point.copy(corner).multiplyScalar(scale).add(position);
      const at = (point.dot(axis) * pixelsPerUnit) / (FLEET_DISTANCE + point.dot(FORWARD));
      least = Math.min(least, at);
      most = Math.max(most, at);
    }
    return { least, most, size: most - least };
  };

  const across = extent(RIGHT);
  const along = extent(UP);
  const whole =
    across.least >= sight.left &&
    across.most <= sight.right &&
    along.least >= sight.down &&
    along.most <= sight.up;
  const raise = () => {
    if (!table) return { scale, position };
    const hidden = sight.down - extent(UP, RIM).least;
    const free = sight.up - MARGIN - extent(UP).most;
    const by = Math.max(0, Math.min(hidden, free));
    position.addScaledVector(UP, (by * FLEET_DISTANCE) / pixelsPerUnit);
    return { scale, position };
  };
  if (whole) return raise();

  const within = (from: number, to: number) => {
    const margin = Math.min(MARGIN, (to - from) / 10);
    return { from: from + margin, to: to - margin };
  };
  const room = [
    { axis: RIGHT, ...within(sight.left, sight.right) },
    { axis: UP, ...within(sight.down, sight.up) },
  ];
  // What is nearer looks larger, so every step changes the next one a little.
  for (let i = 0; i < ROUNDS; i++) {
    scale *= Math.min(1, ...room.map(({ axis, from, to }) => (to - from) / extent(axis).size));
    for (const { axis, from, to } of room) {
      const { least, most } = extent(axis);
      const over = Math.max(0, most - to) + Math.min(0, least - from);
      position.addScaledVector(axis, (-over * FLEET_DISTANCE) / pixelsPerUnit);
    }
  }
  return raise();
}

import type { ViewMode } from '@/types';

/**
 * Decides where the map camera is, with no React, three.js or browser involved.
 *
 * Moves are critically damped springs solved exactly for the elapsed time, so
 * they look the same at any frame rate and pick up from the current position
 * and speed when redirected. While nothing is moving, OrbitControls owns the
 * camera and the rig only supplies the limits.
 */

export interface Point {
  x: number;
  y: number;
  z: number;
}

/** What the camera looks at, and from where. Angles are in radians, as in OrbitControls. */
export interface CameraPose {
  target: Point;
  distance: number;
  /** Tilt away from looking straight down. */
  polar: number;
  azimuth: number;
}

export interface CameraLimits {
  minDistance: number;
  maxDistance: number;
  minPolar: number;
  maxPolar: number;
  minAzimuth: number;
  maxAzimuth: number;
}

export interface CameraView {
  mode: ViewMode;
  /** What is open. Null on the galaxy map. */
  placeId: string | null;
  position: Point | null;
}

/** Near-zero tilt that keeps the galaxy map vertical. */
const UPRIGHT = 0.001;

/** How much each +/- button press zooms, relative to the current distance. */
const BUTTON_ZOOM_STEP = 0.15;

/** Longest time one frame may advance a move, so a stall while a scene loads pauses it. */
const MAX_STEP_SECONDS = 0.05;

export const DISTANCE_LIMITS: Record<ViewMode, { min: number; max: number }> = {
  topdown: { min: 20, max: 250 },
  system: { min: 3, max: 80 },
  fleet: { min: 3, max: 40 },
};

/** Spring speeds per second. Travel leads the descent, which gives the way in its sweep. */
const SPEED = {
  open: { travel: 8.5, orbit: 4.6 },
  back: { travel: 9, orbit: 9 },
};

export const DEFAULT_MAP_POSE: CameraPose = {
  target: { x: 0, y: 0, z: 0 },
  distance: 70,
  polar: UPRIGHT,
  azimuth: 0,
};

function lookingFrom(offset: Point): Omit<CameraPose, 'target'> {
  const distance = Math.hypot(offset.x, offset.y, offset.z);
  return {
    distance,
    polar: Math.acos(offset.y / distance),
    azimuth: Math.atan2(offset.x, offset.z),
  };
}

const PLACE_FRAMING = {
  system: lookingFrom({ x: 10, y: 10, z: 20 }),
  fleet: lookingFrom({ x: 6, y: 4, z: 12 }),
};

// Distance is animated as a logarithm so that zooming looks even all the way in.
const AXES = ['x', 'y', 'z', 'zoom', 'polar', 'azimuth'] as const;
type Axis = (typeof AXES)[number];
type AxisValues = Record<Axis, number>;

const STILL: AxisValues = { x: 0, y: 0, z: 0, zoom: 0, polar: 0, azimuth: 0 };

/** Below these the rest of a move is invisible. x, y and z are relative to the distance. */
const SETTLED = 0.0002;

function toAxes({ target, distance, polar, azimuth }: CameraPose): AxisValues {
  return { ...target, zoom: Math.log(distance), polar, azimuth };
}

function toPose({ x, y, z, zoom, polar, azimuth }: AxisValues): CameraPose {
  return { target: { x, y, z }, distance: Math.exp(zoom), polar, azimuth };
}

/** Exact solution of a critically damped spring after `dt` seconds. */
export function stepSpring(
  value: number,
  velocity: number,
  goal: number,
  speed: number,
  dt: number,
): [value: number, velocity: number] {
  const offset = value - goal;
  const drift = velocity + speed * offset;
  const decay = Math.exp(-speed * dt);
  return [goal + (offset + drift * dt) * decay, (velocity - speed * drift * dt) * decay];
}

/** The same direction as `angle`, expressed within half a turn of `goal`. */
function nearestTurn(angle: number, goal: number): number {
  const turn = 2 * Math.PI;
  return angle - turn * Math.round((angle - goal) / turn);
}

function samePoint(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

function shift(pose: CameraPose, by: Point): CameraPose {
  const { x, y, z } = pose.target;
  return { ...pose, target: { x: x + by.x, y: y + by.y, z: z + by.z } };
}

export interface CameraRig {
  /** Opens a view. Does nothing unless the view, the place or the place's position changed. */
  show: (view: CameraView) => void;
  reset: () => void;
  /** The opening view, at once. For before anything has been on screen. */
  startOver: () => void;
  /** One press of a zoom button: -1 zooms in, 1 zooms out. */
  zoomBy: (delta: number) => void;
  /** A drag takes over every axis, including the point being approached. */
  takeOver: () => void;
  /** During a move, only changes in distance from OrbitControls steer the rig. */
  sync: (pose: CameraPose) => void;
  step: (seconds: number) => void;
  isMoving: () => boolean;
  /** How far the current move still has to go, as it looks on screen. Zero when still. */
  remaining: () => number;
  pose: () => CameraPose;
  limits: () => CameraLimits;
}

export function createCameraRig(
  prefersReducedMotion: () => boolean = () => false,
  homePose: () => CameraPose = () => DEFAULT_MAP_POSE,
  /** From how far away the whole map is in view, which may be further than it opens. */
  farthest: () => number = () => homePose().distance,
): CameraRig {
  let view: CameraView | null = null;
  let current = toAxes(homePose());
  let velocity = STILL;
  let move: { goal: AxisValues; speed: { travel: number; orbit: number } } | null = null;
  let mapPose = homePose();
  let distanceLimits = DISTANCE_LIMITS.topdown;

  const mode = () => view?.mode ?? 'topdown';

  /** The whole map is always within reach, however far out the screen needs it to be. */
  const limitsOf = (of: ViewMode) => {
    const { min, max } = DISTANCE_LIMITS[of];
    return { min, max: of === 'topdown' ? Math.max(max, farthest()) : max };
  };

  // Taking over mid-move can leave the camera outside the new view's range.
  // Widen the range to fit, then close it as the user moves back inside.
  const fitDistanceLimits = (previous: { min: number; max: number }) => {
    const { min, max } = limitsOf(mode());
    const distance = Math.exp(current.zoom);
    distanceLimits = {
      min: Math.min(min, Math.max(previous.min, distance)),
      max: Math.max(max, Math.min(previous.max, distance)),
    };
  };

  const stop = () => {
    move = null;
    velocity = STILL;
    fitDistanceLimits({ min: 0, max: Infinity });
  };

  const moveTo = (pose: CameraPose, speed: { travel: number; orbit: number }) => {
    const goal = toAxes(pose);
    if (prefersReducedMotion()) {
      current = goal;
      stop();
      return;
    }
    current = { ...current, azimuth: nearestTurn(current.azimuth, goal.azimuth) };
    move = { goal, speed };
  };

  /** Where the galaxy map is, or is heading if it is still moving there. */
  const mapPlace = (): CameraPose => {
    const { target, distance } = toPose(move?.goal ?? current);
    const { min, max } = limitsOf('topdown');
    return {
      target,
      distance: Math.min(max, Math.max(min, distance)),
      polar: UPRIGHT,
      azimuth: 0,
    };
  };

  const show = (next: CameraView) => {
    const previous = view;
    if (next.mode === 'topdown') {
      if (previous?.mode === 'topdown') return;
      view = next;
      if (previous) {
        // The old detail frame covers the scene swap. Reveal the map already
        // upright, so neither scrolling nor dragging can leave a turn to finish.
        current = { ...current, y: 0, polar: UPRIGHT, azimuth: 0 };
        velocity = STILL;
        moveTo(mapPose, SPEED.back);
      }
      return;
    }
    // Still loading, or gone: there is nowhere to go yet.
    if (!next.position) return;

    const position = { x: next.position.x, y: next.position.y, z: next.position.z };
    if (previous?.mode === next.mode && previous.placeId === next.placeId && previous.position) {
      if (samePoint(previous.position, position)) return;
      // The open place was moved. Travel with it, keeping the user's own angle and zoom.
      const by = {
        x: position.x - previous.position.x,
        y: position.y - previous.position.y,
        z: position.z - previous.position.z,
      };
      view = { ...next, position };
      current = toAxes(shift(toPose(current), by));
      if (move) move = { ...move, goal: toAxes(shift(toPose(move.goal), by)) };
      return;
    }

    if (previous?.mode === 'topdown') mapPose = mapPlace();
    view = { ...next, position };
    const pose = { target: position, ...PLACE_FRAMING[next.mode] };
    if (previous) {
      moveTo(pose, SPEED.open);
    } else {
      current = toAxes(pose);
      stop();
    }
  };

  const zoomTo = (distance: number) => {
    // An opening fleet can still be farther away than its normal maximum,
    // or a returning map closer than its minimum. Never snap to that boundary.
    const { min, max } = move ? limitsOf(mode()) : distanceLimits;
    const before = current.zoom;
    const near = move && before < Math.log(min) ? DISTANCE_LIMITS.fleet.min : min;
    const far = move && before > Math.log(max) ? limitsOf('topdown').max : max;
    const zoom = Math.log(Math.min(far, Math.max(near, distance)));
    const change = zoom - before;
    if (change === 0 && !move) return;
    current = { ...current, zoom };

    if (!move) {
      fitDistanceLimits(distanceLimits);
      return;
    }

    // Adding the same log-distance to both ends preserves every frame of
    // the return, including its speed. Reversing takes the zoom over for good.
    const { goal, speed } = move;
    const pullingOut = mode() === 'topdown' && change > 0 && goal.zoom > before;
    const end = pullingOut ? Math.min(Math.log(max), goal.zoom + change) : zoom;
    // Near the far limit, too much carried speed would overshoot and rebound.
    const rate = pullingOut ? Math.max(0, Math.min(velocity.zoom, speed.orbit * (end - zoom))) : 0;
    velocity = { ...velocity, zoom: rate, polar: 0, azimuth: 0 };
    move.goal = { ...goal, zoom: end, polar: current.polar, azimuth: current.azimuth };
  };

  const settled = (goal: AxisValues) => {
    const distance = Math.exp(current.zoom);
    return AXES.every((axis) => {
      const scale = axis === 'x' || axis === 'y' || axis === 'z' ? distance : 1;
      return (
        Math.abs(current[axis] - goal[axis]) < SETTLED * scale &&
        Math.abs(velocity[axis]) < SETTLED * scale * 10
      );
    });
  };

  const remaining = () => {
    if (!move) return 0;
    const { goal } = move;
    const distance = Math.exp(current.zoom);
    return Math.max(
      ...AXES.map((axis) => {
        const scale = axis === 'x' || axis === 'y' || axis === 'z' ? distance : 1;
        return Math.abs(current[axis] - goal[axis]) / scale;
      }),
    );
  };

  const spring = (axis: Axis, goal: number, speed: number, dt: number) => {
    const [value, rate] = stepSpring(current[axis], velocity[axis], goal, speed, dt);
    current = { ...current, [axis]: value };
    velocity = { ...velocity, [axis]: rate };
  };

  const step = (seconds: number) => {
    const dt = Math.min(Math.max(seconds, 0), MAX_STEP_SECONDS);
    if (!move) return;
    const { goal, speed } = move;
    for (const axis of AXES) {
      const isTravel = axis === 'x' || axis === 'y' || axis === 'z';
      spring(axis, goal[axis], isTravel ? speed.travel : speed.orbit, dt);
    }
    if (settled(goal)) {
      current = goal;
      stop();
    }
  };

  return {
    show,
    reset: () => moveTo(homePose(), SPEED.back),
    startOver: () => {
      current = toAxes(homePose());
      stop();
    },
    zoomBy: (delta) => zoomTo(Math.exp(current.zoom) * (1 + BUTTON_ZOOM_STEP * delta)),
    takeOver: stop,
    sync: (pose) => {
      if (move) {
        // Ignore round-off from converting the rendered pose back to spherical coordinates.
        if (Math.abs(Math.log(pose.distance) - current.zoom) > 1e-9) zoomTo(pose.distance);
        return;
      }
      const { polar, azimuth } = current;
      current = toAxes(pose);
      // On the map the rig owns the angle and the controls only follow it.
      if (mode() === 'topdown') current = { ...current, polar, azimuth };
      fitDistanceLimits(distanceLimits);
    },
    step,
    isMoving: () => move !== null,
    remaining,
    pose: () => toPose(current),
    limits: () => {
      if (move) {
        return {
          minDistance: 0,
          maxDistance: Infinity,
          minPolar: 0,
          maxPolar: Math.PI,
          minAzimuth: -Infinity,
          maxAzimuth: Infinity,
        };
      }
      const distance = { minDistance: distanceLimits.min, maxDistance: distanceLimits.max };
      if (mode() !== 'topdown') {
        return {
          ...distance,
          minPolar: 0,
          maxPolar: Math.PI,
          minAzimuth: -Infinity,
          maxAzimuth: Infinity,
        };
      }
      const { polar, azimuth } = current;
      return {
        ...distance,
        minPolar: polar,
        maxPolar: polar,
        minAzimuth: azimuth,
        maxAzimuth: azimuth,
      };
    },
  };
}

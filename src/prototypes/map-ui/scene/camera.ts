import * as THREE from 'three';

/**
 * The map camera as a set of critically damped springs. Every change only moves the goal, so a
 * flight can be grabbed, reversed or redirected at any moment without a jump.
 */

export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface FlightStyle {
  /** Resting angle from straight down, in radians. */
  mapPolar: number;
  closePolar: number;
  closeYaw: number;
  /** Roughly a third of how long a flight takes, in seconds. */
  smooth: number;
  /** How high the camera climbs when crossing between two distant places. */
  hop: number;
}

const KEYS = ['x', 'z', 'logd', 'polar', 'yaw', 'ox', 'oy', 'close'] as const;
type Key = (typeof KEYS)[number];
type Pose = Record<Key, number>;

const HOME_LOG = Math.log(170);
const pose = (): Pose => ({
  x: 0,
  z: 0,
  logd: HOME_LOG,
  polar: 0.001,
  yaw: 0,
  ox: 0,
  oy: 0,
  close: 0,
});

export const FOV = 50;
const TAN = Math.tan((FOV * Math.PI) / 360);
const MAP_MIN = Math.log(12);
const MAP_MAX = Math.log(340);
const PAN_LIMIT = 175;
const HAND_SMOOTH = 0.055;

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const scratch = {
  ray: new THREE.Raycaster(),
  ndc: new THREE.Vector2(),
  plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
  hit: new THREE.Vector3(),
  look: new THREE.Vector3(),
};

function smoothDamp(from: number, to: number, velocity: number, time: number, dt: number) {
  // The exact solution of a critically damped spring, so 30 and 144 frames a second land alike.
  const omega = 2 / time;
  const decay = Math.exp(-omega * dt);
  const change = from - to;
  const temp = (velocity + omega * change) * dt;
  return { value: to + (change + temp) * decay, velocity: (velocity - omega * temp) * decay };
}

const bound = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

class MapCamera {
  now = pose();
  goal = pose();
  private speed = pose();
  private smooth = 0.4;
  private hop = 0;
  private focusLog = Math.log(12);
  private focusRadius = 2;
  private lastMap: Pick<Pose, 'x' | 'z' | 'logd'> | null = null;
  size = { w: window.innerWidth, h: window.innerHeight };
  insets: Insets = { left: 0, right: 0, top: 0, bottom: 0 };
  style: FlightStyle = { mapPolar: 0.001, closePolar: 1.1, closeYaw: 0.4, smooth: 0.4, hop: 0.3 };
  camera: THREE.PerspectiveCamera | null = null;
  /** Called when reduced motion turns a flight into a cut, so the page can cross-fade it. */
  onCut: (() => void) | null = null;
  onLeaveClose: (() => void) | null = null;
  /** 0 when still, 1 at full flight speed. */
  rush = 0;

  constructor() {
    Object.assign(this.speed, { logd: 0, polar: 0 });
  }

  private depart() {
    this.smooth = this.style.smooth;
    if (reducedMotion()) {
      this.now = { ...this.goal };
      for (const k of KEYS) this.speed[k] = 0;
      this.onCut?.();
    }
  }

  /** The hand always wins: freeze the flight where it is and follow the pointer from there. */
  private grab() {
    if (this.goal.close === 1) {
      // Mid-dive the approach carries on; only the turning follows the hand.
      if (Math.abs(this.goal.logd - this.now.logd) < 0.12) this.smooth = HAND_SMOOTH;
      return;
    }
    if (this.smooth !== HAND_SMOOTH) {
      this.now.logd = Math.log(this.distance());
      const { ox, oy } = this.goal;
      this.goal = { ...this.now, ox, oy, close: 0, polar: this.style.mapPolar, yaw: 0 };
      for (const k of KEYS) this.speed[k] = 0;
      this.smooth = HAND_SMOOTH;
    }
  }

  private distance() {
    const gap = Math.hypot(this.goal.x - this.now.x, this.goal.z - this.now.z);
    return Math.exp(this.now.logd) + (this.smooth === HAND_SMOOTH ? 0 : gap * this.hop);
  }

  setInsets(insets: Insets) {
    this.insets = insets;
    this.goal.ox = (insets.left - insets.right) / 2;
    this.goal.oy = (insets.top - insets.bottom) / 2;
    if (this.goal.close === 1) this.fitFocus();
  }

  /** Distance at which the planet or fleet fills about half of the uncovered area. */
  private fitFocus() {
    const free = this.free();
    const share = Math.min(free.h, free.w * 1.1) * 0.5;
    this.focusLog = Math.log((this.focusRadius * this.size.h) / (TAN * share));
    this.goal.logd = this.focusLog;
  }

  private free() {
    const { w, h } = this.size;
    const { left, right, top, bottom } = this.insets;
    return { w: Math.max(160, w - left - right), h: Math.max(160, h - top - bottom) };
  }

  /** Frames a rectangle of the galaxy in the part of the screen no panel covers. */
  home(bounds: { x: number; z: number; rx: number; rz: number }) {
    const free = this.free();
    const perUnit = Math.min(free.w / (2 * bounds.rx), free.h / (2 * bounds.rz));
    // Tilting the view brings the near edge closer, so it needs room and a nudge towards it.
    const tilt = Math.sin(this.style.mapPolar);
    const distance = bound((this.size.h / (2 * TAN * perUnit)) * (1 + tilt * 0.12), 70, 300);
    this.goal = {
      ...this.goal,
      x: bounds.x,
      z: bounds.z + bounds.rz * tilt * 0.3,
      logd: Math.log(distance),
      polar: this.style.mapPolar,
      yaw: 0,
      close: 0,
    };
    this.lastMap = null;
    this.hop = 0;
    this.depart();
  }

  glideTo(point: { x: number; z: number }) {
    const fromClose = this.goal.close === 1;
    const logd = fromClose ? (this.lastMap?.logd ?? HOME_LOG) : this.goal.logd;
    this.goal = {
      ...this.goal,
      x: point.x,
      z: point.z,
      logd: Math.min(logd, Math.log(105)),
      polar: this.style.mapPolar,
      yaw: 0,
      close: 0,
    };
    this.hop = 0;
    this.depart();
  }

  diveTo(point: { x: number; z: number }, radius: number) {
    if (this.goal.close === 0) {
      this.lastMap = { x: this.goal.x, z: this.goal.z, logd: this.goal.logd };
    }
    this.focusRadius = radius;
    this.goal = {
      ...this.goal,
      x: point.x,
      z: point.z,
      polar: this.style.closePolar,
      yaw: this.style.closeYaw,
      close: 1,
    };
    this.fitFocus();
    this.hop = this.style.hop;
    this.depart();
  }

  /** Back up to where the map was before the dive. */
  rise() {
    if (this.goal.close === 0) return;
    this.goal = {
      ...this.goal,
      ...(this.lastMap ?? { logd: HOME_LOG }),
      polar: this.style.mapPolar,
      yaw: 0,
      close: 0,
    };
    this.hop = 0;
    this.depart();
  }

  /** Runs the last arrival again: the dive when close, a short descent over the map otherwise. */
  replay() {
    if (this.goal.close === 1) {
      const map = this.lastMap ?? { x: this.goal.x, z: this.goal.z, logd: HOME_LOG };
      this.now = { ...this.now, ...map, polar: this.style.mapPolar, yaw: 0, close: 0 };
      this.hop = this.style.hop;
    } else this.now.logd = this.goal.logd + 0.45;
    for (const k of KEYS) this.speed[k] = 0;
    this.depart();
  }

  zoom(factor: number, anchor?: { x: number; y: number }) {
    const anchorWorld = anchor && this.goal.close === 0 ? this.ground(anchor.x, anchor.y) : null;
    this.grab();
    const before = Math.exp(this.goal.logd);
    if (this.goal.close === 1) {
      this.goal.logd += Math.log(factor);
      if (this.goal.logd > this.focusLog + 1.25) this.onLeaveClose?.();
      this.goal.logd = bound(this.goal.logd, this.focusLog - 0.6, this.focusLog + 1.3);
      return;
    }
    this.goal.logd = bound(this.goal.logd + Math.log(factor), MAP_MIN, MAP_MAX);
    if (anchorWorld) {
      const k = 1 - Math.exp(this.goal.logd) / before;
      this.goal.x = bound(this.goal.x + (anchorWorld.x - this.goal.x) * k, -PAN_LIMIT, PAN_LIMIT);
      this.goal.z = bound(this.goal.z + (anchorWorld.z - this.goal.z) * k, -PAN_LIMIT, PAN_LIMIT);
    }
  }

  /** Drag by screen pixels: slides the map, or turns the planet or fleet when close. */
  drag(dx: number, dy: number) {
    this.grab();
    if (this.goal.close === 1) {
      this.goal.yaw -= dx * 0.006;
      this.goal.polar = bound(this.goal.polar - dy * 0.005, 0.25, 1.5);
      return;
    }
    const perPixel = (2 * Math.exp(this.now.logd) * TAN) / this.size.h;
    this.goal.x = bound(this.goal.x - dx * perPixel, -PAN_LIMIT, PAN_LIMIT);
    this.goal.z = bound(
      this.goal.z - (dy * perPixel) / Math.cos(this.style.mapPolar),
      -PAN_LIMIT,
      PAN_LIMIT,
    );
  }

  ground(px: number, py: number): { x: number; z: number } | null {
    if (!this.camera) return null;
    scratch.ndc.set((px / this.size.w) * 2 - 1, -(py / this.size.h) * 2 + 1);
    scratch.ray.setFromCamera(scratch.ndc, this.camera);
    const hit = scratch.ray.ray.intersectPlane(scratch.plane, scratch.hit);
    return hit ? { x: hit.x, z: hit.z } : null;
  }

  /** The spot in the middle of the uncovered map. */
  centre() {
    return { x: this.goal.x, z: this.goal.z };
  }

  step(camera: THREE.PerspectiveCamera, dtRaw: number) {
    const dt = Math.min(dtRaw, 1);
    const { now, goal, speed } = this;
    const before = Math.log(this.distance());
    for (const k of KEYS) {
      const time = k === 'ox' || k === 'oy' ? Math.max(this.smooth, 0.16) : this.smooth;
      const next = smoothDamp(now[k], goal[k], speed[k], time, dt);
      now[k] = next.value;
      speed[k] = next.velocity;
    }
    const d = this.distance();
    const travel = Math.abs(Math.log(d) - before) / Math.max(dt, 0.001);
    this.rush += (bound(travel / 3, 0, 1) - this.rush) * Math.min(1, dt * 9);

    const polar = Math.max(now.polar, 0.0015);
    camera.position.set(
      now.x + d * Math.sin(polar) * Math.sin(now.yaw),
      d * Math.cos(polar),
      now.z + d * Math.sin(polar) * Math.cos(now.yaw),
    );
    camera.lookAt(scratch.look.set(now.x, 0, now.z));
    const { w, h } = this.size;
    camera.setViewOffset(w, h, -now.ox, -now.oy, w, h);
    camera.updateMatrixWorld();
    this.camera = camera;
  }
}

export const mapCamera = new MapCamera();

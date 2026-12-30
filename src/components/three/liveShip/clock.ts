import * as THREE from 'three';

/** One clock for every ship on the page, however many ships and canvases there are. */
export const clock = {
  time: 0,
  /** 1 while animating, 0 for reduced motion: everything stays lit but holds still. */
  motion: { value: 1 },
};

export function advanceClock(delta: number, reducedMotion: boolean) {
  clock.motion.value = reducedMotion ? 0 : 1;
  // A hidden tab or a stall must not make the next frame jump.
  if (!reducedMotion) clock.time += Math.min(delta, 0.1);
}

let lastFrame = 0;

/** Moves the clock with the page. Every ship calls it; only the first call in a frame counts. */
export function followPageTime(reducedMotion: boolean) {
  const now = Number(document.timeline.currentTime ?? performance.now());
  if (now === lastFrame) return;
  advanceClock((now - lastFrame) / 1000, reducedMotion);
  lastFrame = now;
}

/** One ship's own view of the clock. Shaders read these few numbers and do the rest. */
export function createShipTime(moment: number) {
  const uTime = { value: moment };
  // Scroll offsets into the repeating noise, at speeds that never line up again.
  const uFlow = { value: new THREE.Vector4() };
  return {
    uTime,
    uFlow,
    uMotion: clock.motion,
    update() {
      const t = clock.time + moment;
      uTime.value = t;
      uFlow.value.set((t * 1.13) % 1, (t * 1.871) % 1, (t * 0.2713) % 1, (t * 0.0619) % 1);
      return t;
    },
  };
}

export type ShipTime = ReturnType<typeof createShipTime>;

/** Slow uneven wobble around 1. The frequencies share no common period. */
export function wobble(t: number, seed: number, amount: number) {
  if (clock.motion.value === 0) return 1;
  const fast =
    0.45 * Math.sin(t * 11.31 + seed) +
    0.33 * Math.sin(t * 17.93 + seed * 2.7) +
    0.22 * Math.sin(t * 29.17 + seed * 4.1);
  const slow = 0.6 * Math.sin(t * 0.83 + seed * 1.9) + 0.4 * Math.sin(t * 2.21 + seed * 3.3);
  return 1 + amount * (fast * 0.6 + slow * 0.4);
}

let noise: THREE.Data3DTexture | null = null;

/** Small tiling 3D noise. Linear filtering makes it smooth, so 32 cubed is enough. */
export function noiseTexture() {
  if (noise) return noise;
  const size = 32;
  const data = new Uint8Array(size ** 3);
  let state = 1337;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const lattice = (cells: number) => {
    const values = Array.from({ length: cells ** 3 }, random);
    const at = (x: number, y: number, z: number) =>
      values[(x % cells) + (y % cells) * cells + (z % cells) * cells * cells];
    const ease = (v: number) => v * v * (3 - 2 * v);
    return (x: number, y: number, z: number) => {
      const [px, py, pz] = [x * cells, y * cells, z * cells];
      const [ix, iy, iz] = [Math.floor(px), Math.floor(py), Math.floor(pz)];
      const [fx, fy, fz] = [ease(px - ix), ease(py - iy), ease(pz - iz)];
      const mix = (a: number, b: number, t: number) => a + (b - a) * t;
      const plane = (k: number) =>
        mix(
          mix(at(ix, iy, k), at(ix + 1, iy, k), fx),
          mix(at(ix, iy + 1, k), at(ix + 1, iy + 1, k), fx),
          fy,
        );
      return mix(plane(iz), plane(iz + 1), fz);
    };
  };
  const [low, high] = [lattice(5), lattice(11)];
  let i = 0;
  for (let z = 0; z < size; z++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const [u, v, w] = [x / size, y / size, z / size];
        const value = low(u, v, w) * 0.66 + high(u, v, w) * 0.34;
        data[i++] = Math.round(Math.min(1, Math.max(0, (value - 0.5) * 1.5 + 0.5)) * 255);
      }
  noise = new THREE.Data3DTexture(data, size, size, size);
  noise.format = THREE.RedFormat;
  noise.minFilter = noise.magFilter = THREE.LinearFilter;
  noise.wrapS = noise.wrapT = noise.wrapR = THREE.RepeatWrapping;
  noise.needsUpdate = true;
  return noise;
}

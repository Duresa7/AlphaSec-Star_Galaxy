import * as THREE from 'three';
import { RING_INNER, RING_OUTER } from '@/components/three/proceduralPlanetMaterial';

/** The same numbers for the same seed, so that everybody sees the same sky. */
export function numbers(seed: number) {
  let state = (seed * 2654435761 + 1013904223) >>> 0;
  return () => {
    state = (Math.imul(state ^ (state >>> 15), 2246822519) + 1) >>> 0;
    return (state >>> 8) / 16777216;
  };
}

const place = (at: THREE.Vector3, size: number, next: () => number) =>
  new THREE.Matrix4().compose(
    at,
    new THREE.Quaternion().setFromEuler(new THREE.Euler(next() * 6.3, next() * 6.3, next() * 6.3)),
    new THREE.Vector3(size * (0.6 + next() * 0.8), size * (0.6 + next() * 0.6), size),
  );

/** On a marker they may not reach beyond the planet by more than this. */
export const CLOSE_BY = 1.14;

/** What a broken planet has lost, close by and in a loose belt. Reaches no further than `reach`. */
export function lostRocks(seed: number, amount: number, reach: number) {
  const next = numbers(seed + 5);
  return Array.from({ length: Math.round(amount * 260) }, () => {
    const around = next() * Math.PI * 2;
    const near = next() ** 2.2;
    const out = Math.min(reach, 1.1 + near * 0.55);
    const high = (next() - 0.5) * (0.75 - near * 0.4);
    const size = 0.004 + 0.034 * next() ** 5 + 0.006 * next();
    return place(
      new THREE.Vector3(Math.cos(around) * out, high * out, Math.sin(around) * out),
      size,
      next,
    );
  });
}

export function ringRocks(seed: number, amount: number) {
  const next = numbers(seed + 11);
  return Array.from({ length: Math.round(amount * 420) }, () => {
    const around = next() * Math.PI * 2;
    const out = RING_INNER + 0.05 + (RING_OUTER - RING_INNER - 0.08) * next();
    const at = new THREE.Vector3(
      Math.cos(around) * out,
      (next() - 0.5) * 0.02,
      Math.sin(around) * out,
    );
    return place(at, 0.0025 + 0.007 * next() ** 4, next);
  });
}

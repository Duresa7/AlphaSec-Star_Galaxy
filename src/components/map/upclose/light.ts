import * as THREE from 'three';

const WHITE = new THREE.Color('#fff');

/** A faction's colour as light: bright enough to be seen, however dark it was picked. */
export function lightOf(color: string, into = new THREE.Color()) {
  into.set(color);
  const { h, s, l } = into.getHSL({ h: 0, s: 0, l: 0 });
  into.setHSL(h, s, Math.min(0.72, Math.max(l, 0.5)));
  // Pure blue is dark to the eye however strong it is, so it gets some white.
  const seen = into.r * 0.21 + into.g * 0.72 + into.b * 0.07;
  return seen < 0.2 ? into.lerp(WHITE, (0.2 - seen) / (1 - seen)) : into;
}

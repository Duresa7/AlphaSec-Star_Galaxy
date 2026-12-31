import * as THREE from 'three';

const WHITE = new THREE.Color('#fff');

/** How bright a colour is to the eye. */
const seen = ({ r, g, b }: THREE.Color) => r * 0.21 + g * 0.72 + b * 0.07;

/** Mixes in some white until it is bright enough: pure blue is dark however strong it is. */
function lift(color: THREE.Color, least: number) {
  const now = seen(color);
  return now < least ? color.lerp(WHITE, (least - now) / (1 - now)) : color;
}

/** A faction's colour as it was picked, only as strong as it gets. For areas, not for thin lines. */
export function strongOf(color: string) {
  const strong = new THREE.Color(color);
  const most = Math.max(strong.r, strong.g, strong.b);
  return lift(strong.multiplyScalar(most ? 1 / most : 1), 0.11);
}

/** A faction's colour as light: bright enough to be seen, however dark it was picked. */
export function lightOf(color: string, into = new THREE.Color()) {
  into.set(color);
  const { h, s, l } = into.getHSL({ h: 0, s: 0, l: 0 });
  into.setHSL(h, s, Math.min(0.72, Math.max(l, 0.5)));
  return lift(into, 0.2);
}

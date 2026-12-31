import * as THREE from 'three';

/* What a marker is made of. A planet is round and a fleet is an arrow, from afar and close by. */

const ARROW = [
  [0, 1.05],
  [0.92, -0.85],
  [0, -0.38],
  [-0.92, -0.85],
].map(([x, y]) => new THREE.Vector2(x, y));

/** The arrow with an edge around it, rounded at its tips. */
function arrowPoints(edge: number): THREE.Vector2[] {
  if (!edge) return ARROW;
  const out = (from: THREE.Vector2, to: THREE.Vector2) =>
    new THREE.Vector2(from.y - to.y, to.x - from.x).normalize();
  return ARROW.flatMap((corner, i) => {
    const before = out(ARROW[(i + 3) % 4], corner);
    const after = out(corner, ARROW[(i + 1) % 4]);
    // The notch at the back is the only corner that points inwards.
    if (before.cross(after) > 0) {
      const middle = before.clone().add(after);
      return [corner.clone().addScaledVector(middle, (2 * edge) / middle.lengthSq())];
    }
    const from = before.angle();
    const turn = before.angleTo(after);
    return Array.from({ length: 7 }, (_, step) => {
      const angle = from - (turn * step) / 6;
      return new THREE.Vector2(Math.cos(angle), Math.sin(angle)).multiplyScalar(edge).add(corner);
    });
  });
}

const arrow = (edge = 0) => new THREE.ShapeGeometry(new THREE.Shape(arrowPoints(edge)));

export const chevron = arrow();
export const disc = new THREE.CircleGeometry(1, 40);
export const ring = new THREE.RingGeometry(1.28, 1.42, 48);
export const sheet = new THREE.PlaneGeometry(2, 2);

/*
 * Close by, the sign stays and the thing itself lies in it, so that whose it is can be told from
 * just as far away as before. What is left of the sign is an even band around it.
 */

/** How far the band reaches beyond the sign it grows out of. */
export const BAND = 0.22;
/** How far its dark backing reaches beyond that. */
const BACKED = 0.14;

/** Contested places have a broken band, so that colour is not all that says so. */
const GAPS = 8;
const GAP = 0.3;
const gaps = () => {
  const turn = (Math.PI * 2) / GAPS;
  const outer = 1 + BAND + 0.02;
  return new THREE.ShapeGeometry(
    Array.from({ length: GAPS }, (_, i) => {
      const shape = new THREE.Shape();
      shape.absarc(0, 0, outer, (i - GAP / 2) * turn, (i + GAP / 2) * turn, false);
      shape.lineTo(0, 0);
      return shape;
    }),
    4,
  );
};

export const base = {
  planet: {
    backing: new THREE.CircleGeometry(1 + BAND + BACKED, 56),
    band: new THREE.CircleGeometry(1 + BAND, 64),
    gaps: gaps(),
    well: disc,
  },
  fleet: { backing: arrow(BAND + BACKED), band: arrow(BAND), gaps: null, well: chevron },
};

export const BACKING = new THREE.Color('#04060a');

/** Lays a picture whose colours are ready for the screen over the map. */
export const pictureMaterial = () =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uPicture: { value: null }, uOpacity: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPicture;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        gl_FragColor = texture2D(uPicture, vUv) * uOpacity;
      }
    `,
  });

/**
 * Turns light into the numbers a screen wants, once, so that showing a picture is no work. What
 * only glows, such as air at the rim of a planet, becomes see-through colour.
 */
export const developer = () =>
  new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    uniforms: { uNegative: { value: null } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNegative;
      varying vec2 vUv;
      void main() {
        vec4 light = clamp(texture2D(uNegative, vUv), 0.0, 1.0);
        float solid = max(light.a, max(light.r, max(light.g, light.b)));
        vec3 colour = light.rgb / max(solid, 1e-4);
        gl_FragColor = vec4(sRGBTransferOETF(vec4(colour, 1.0)).rgb * solid, solid);
      }
    `,
  });

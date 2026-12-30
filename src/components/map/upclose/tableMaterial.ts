import * as THREE from 'three';

export const MOST_FEET = 6;
/** How finely the outer ring can be shared out between factions. */
export const RING_STEPS = 512;

const vertex = /* glsl */ `
  varying vec2 vAt;
  void main() {
    vAt = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// One flat disc of radius one. Every line keeps about the same width on screen, however far it is.
const fragment = /* glsl */ `
  uniform vec3 uTone;
  uniform float uReveal;
  uniform float uTurn;
  uniform sampler2D uSign;
  uniform vec2 uSpin;
  uniform float uSignSize;
  uniform vec2 uSignAt;
  uniform vec3 uFeet[${MOST_FEET}];
  uniform sampler2D uShares;
  uniform float uShared;
  uniform float uLight;
  varying vec2 vAt;
  const float TURN = 6.2831853;
  float ring(float r, float at, float px) {
    return 1.0 - smoothstep(px * 0.6, px * 1.7, abs(r - at));
  }
  void main() {
    float r = length(vAt);
    if (r > min(uReveal, 0.994)) discard;
    float px = fwidth(r) + 0.0004;
    float angle = atan(vAt.y, vAt.x);
    float line = ring(r, 0.985, px) + ring(r, 0.90, px) * 0.55 + ring(r, 0.62, px) * 0.4;
    // Short marks between the two outer rings, going round as slowly as a clock.
    float marks = abs(fract((angle + uTurn) * 72.0 / TURN) - 0.5);
    float markPx = (fwidth(vAt.x) + fwidth(vAt.y)) * 6.0;
    line += step(0.90, r) * step(r, 0.945) * (1.0 - smoothstep(0.05, 0.05 + markPx * 1.2, marks)) * 0.7 * (1.0 - uShared);
    // Four spokes.
    float spoke = min(abs(vAt.x), abs(vAt.y));
    line += step(0.62, r) * step(r, 0.90) * (1.0 - smoothstep(px * 0.6, px * 1.7, spoke)) * 0.35;
    // Where the sign lies outside the middle, the lines make room for it.
    vec2 at = vAt - uSignAt;
    line *= 1.0 - uShared * (1.0 - smoothstep(0.52 * uSignSize, 0.56 * uSignSize, length(at)));
    vec2 turned = vec2(at.x * uSpin.x - at.y * uSpin.y, at.x * uSpin.y + at.y * uSpin.x);
    float sign = texture2D(uSign, turned / uSignSize + 0.5).a * step(length(at), 0.6 * uSignSize);
    float feet = 0.0;
    for (int i = 0; i < ${MOST_FEET}; i++) {
      if (uFeet[i].z < 0.0) break;
      float d = distance(vAt, uFeet[i].xy);
      feet += (ring(d, 0.045, px) + (1.0 - smoothstep(0.0, 0.05, d)) * 0.35) * uFeet[i].z;
    }
    float glow = 0.05 + 0.10 * smoothstep(0.4, 1.0, r);
    vec3 light = uTone * (line * 0.6 + sign * 0.2 + feet * 0.85 + glow * 0.8);
    // Who holds how much of a planet: the outer band, shared out in their own colours.
    if (uShared > 0.5 && r > 0.93 && r < 0.98) {
      vec4 share = texture2D(uShares, vec2(fract(angle / TURN), 0.5));
      light += share.rgb * share.a * smoothstep(0.93, 0.93 + px, r) * (1.0 - smoothstep(0.98 - px, 0.98, r));
    }
    float edge = smoothstep(uReveal, uReveal - 0.06, r);
    float seen = mix(1.0, edge, step(uReveal, 0.999));
    gl_FragColor = vec4(light * uLight * seen, 0.42 * seen);
  }
`;

const nothing = new THREE.DataTexture(new Uint8Array(4), 1, 1);
nothing.needsUpdate = true;

/** Light on dark glass, so that it can be read in front of a bright part of the galaxy too. */
export const createTableMaterial = () =>
  new THREE.ShaderMaterial({
    uniforms: {
      uTone: { value: new THREE.Color() },
      uReveal: { value: 0 },
      uTurn: { value: 0 },
      uSign: { value: nothing as THREE.Texture },
      uSpin: { value: new THREE.Vector2(1, 0) },
      uSignSize: { value: 1.02 },
      uSignAt: { value: new THREE.Vector2() },
      uFeet: { value: Array.from({ length: MOST_FEET }, () => new THREE.Vector3(0, 0, -1)) },
      uShares: { value: nothing as THREE.Texture },
      uShared: { value: 0 },
      uLight: { value: 1 },
    },
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });

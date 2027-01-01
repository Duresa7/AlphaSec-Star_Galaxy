import { useLayoutEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';

/**
 * Clouds are made of random numbers on a grid, blended in between. Working such a number out takes
 * a sine, and the galaxy needs over a hundred of them for every pixel. So they are worked out once,
 * by the same chip and with the same formula, and kept in a picture that the clouds look them up in.
 * The chip blends four neighbours by itself, so one look does the work of four.
 */

/** Numbers along each side, with zero in the middle. This many take 4 MB. */
const SIZE = 2048;
const HALF = SIZE / 2;

const HASH = /* glsl */ `
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
`;

/** What a shader needs to call `noise` and `hash`. Its uniforms need `uGrid`. */
export const GRID_NOISE = /* glsl */ `
  uniform sampler2D uGrid;
  ${HASH}
  float blend(vec2 i, vec2 u) {
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }

  /** Worked out in full. The grid is a little coarser, which only very thin lines show. */
  float fineNoise(vec2 p) {
    vec2 i = floor(p), f = p - i;
    return blend(i, f * f * (3.0 - 2.0 * f));
  }

  float noise(vec2 p) {
    vec2 i = floor(p), f = p - i, u = f * f * (3.0 - 2.0 * f);
    // Off the grid, where the clouds drift to after about half an hour, there is nothing to look up.
    if (max(abs(i.x + 0.5), abs(i.y + 0.5)) > ${HALF - 1}.0) return blend(i, u);
    return textureLod(uGrid, (i + u + ${HALF}.5) / ${SIZE}.0, 0.0).r;
  }
`;

const FILL_VERTEX = /* glsl */ `
  void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FILL = /* glsl */ `
  ${HASH}
  void main() {
    gl_FragColor = vec4(hash(floor(gl_FragCoord.xy) - ${HALF}.0), 0.0, 0.0, 1.0);
  }
`;

/** One triangle that covers everything, whatever it is drawn into. */
export function coveringTriangle() {
  const corners = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]);
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(corners, 3));
}

function createNoiseGrid(gl: THREE.WebGLRenderer) {
  const target = new THREE.WebGLRenderTarget(SIZE, SIZE, {
    format: THREE.RedFormat,
    depthBuffer: false,
  });
  const fill = () => {
    const sheet = new THREE.Mesh(
      coveringTriangle(),
      new THREE.ShaderMaterial({
        vertexShader: FILL_VERTEX,
        fragmentShader: FILL,
        depthTest: false,
        depthWrite: false,
      }),
    );
    sheet.frustumCulled = false;
    const before = gl.getRenderTarget();
    gl.setRenderTarget(target);
    gl.render(sheet, new THREE.Camera());
    gl.setRenderTarget(before);
    sheet.geometry.dispose();
    sheet.material.dispose();
  };
  return { target, fill };
}

/** The grid for the canvas this is used in. */
export function useNoiseGrid(): THREE.Texture {
  const gl = useThree((s) => s.gl);
  const { target, fill } = useMemo(() => createNoiseGrid(gl), [gl]);
  useLayoutEffect(() => {
    fill();
    // A chip that was reset has forgotten it. Three has set itself up again by the time this hears of it.
    const canvas = gl.domElement;
    canvas.addEventListener('webglcontextrestored', fill);
    return () => {
      canvas.removeEventListener('webglcontextrestored', fill);
      target.dispose();
    };
  }, [gl, target, fill]);
  return target.texture;
}

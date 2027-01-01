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

  float blend(vec2 i, vec2 u) {
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
`;

/** `noise`, worked out in full. */
export const FINE_NOISE = /* glsl */ `
  ${HASH}
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    return blend(i, f * f * (3.0 - 2.0 * f));
  }
`;

/** The same `noise`, looked up in the grid that the uniforms need as `uGrid`. Too coarse for thin lines. */
export const GRID_NOISE = /* glsl */ `
  uniform sampler2D uGrid;
  ${HASH}
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
    // Off the grid, where the clouds drift to after about half an hour, there is nothing to look up.
    if (max(abs(i.x + 0.5), abs(i.y + 0.5)) > ${HALF - 1}.0) return blend(i, u);
    return textureLod(uGrid, (i + u + ${HALF}.5) / ${SIZE}.0, 0.0).r;
  }
`;

const FILL_VERTEX = /* glsl */ `
  varying vec2 v;
  void main() {
    v = position.xy;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/** A square picture painted by a shader, in which `v` goes from -1 to 1, for other shaders to read. */
function createPainting(size: number, format: THREE.PixelFormat, fragmentShader: string) {
  const target = new THREE.WebGLRenderTarget(size, size, { format, depthBuffer: false });
  const material = new THREE.ShaderMaterial({
    vertexShader: FILL_VERTEX,
    fragmentShader,
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
  });
  // One triangle that covers all of it.
  const corners = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]);
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.BufferAttribute(corners, 3));
  const sheet = new THREE.Mesh(shape, material);
  sheet.frustumCulled = false;
  const camera = new THREE.Camera();
  return {
    texture: target.texture,
    paint(gl: THREE.WebGLRenderer) {
      const before = gl.getRenderTarget();
      gl.setRenderTarget(target);
      gl.render(sheet, camera);
      gl.setRenderTarget(before);
    },
    dispose() {
      target.dispose();
      material.dispose();
      shape.dispose();
    },
  };
}

/**
 * A painting that stays as it is. Painting one like this for every frame made an AMD chip under
 * Linux freeze and start over on one page in five. Nobody knows why, so don't.
 */
export function usePainting(size: number, format: THREE.PixelFormat, shader: string) {
  const gl = useThree((s) => s.gl);
  const painting = useMemo(() => createPainting(size, format, shader), [size, format, shader]);
  useLayoutEffect(() => {
    const paint = () => painting.paint(gl);
    paint();
    // A chip that was reset has forgotten it. Three is ready again by the time this hears of it.
    const canvas = gl.domElement;
    canvas.addEventListener('webglcontextrestored', paint);
    return () => {
      canvas.removeEventListener('webglcontextrestored', paint);
      painting.dispose();
    };
  }, [gl, painting]);
  return painting.texture;
}

const FILL = /* glsl */ `
  ${HASH}
  void main() {
    gl_FragColor = vec4(hash(floor(gl_FragCoord.xy) - ${HALF}.0), 0.0, 0.0, 1.0);
  }
`;

export const useNoiseGrid = () => usePainting(SIZE, THREE.RedFormat, FILL);

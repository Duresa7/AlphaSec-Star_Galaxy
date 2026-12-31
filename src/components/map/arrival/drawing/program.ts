export type GL = WebGL2RenderingContext;

export const FULL_SCREEN = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Returns how to use it, with what to set first. */
export function createProgram(gl: GL, vertex: string, fragment: string) {
  const program = gl.createProgram();
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || 'The graphics card gave up.');
  }
  const places = new Map<string, WebGLUniformLocation | null>();
  return (values: Record<string, number | number[]>) => {
    gl.useProgram(program);
    for (const [name, value] of Object.entries(values)) {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));
      const place = places.get(name)!;
      if (typeof value === 'number') gl.uniform1f(place, value);
      else if (value.length === 2) gl.uniform2fv(place, value);
      else gl.uniform3fv(place, value);
    }
  };
}

/** What a scene is drawn from in every frame. */
export interface Moment {
  /** Seconds since it began, and how far its ending is, from 0 to 1. */
  time: number;
  ending: number;
  /** Seconds since the map was there, or below zero. */
  arrived: number;
  /** Pixels. */
  size: [number, number];
  ratio: number;
}

export interface Scene {
  draw: (moment: Moment) => void;
  /** Seconds: how long it is seen at least, from the map being there to the ending, and the ending. */
  least: number;
  pause: number;
  ending: number;
}

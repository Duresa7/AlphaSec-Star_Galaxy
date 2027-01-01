let answer: boolean | undefined;

/** Whether this browser can draw the map. Without a graphics chip, or with it turned off, it cannot. */
export function canDraw3D(): boolean {
  if (answer === undefined) {
    const gl = document.createElement('canvas').getContext('webgl2');
    answer = gl !== null;
    // A browser keeps only a few of these, and the map needs one.
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return answer;
}

const FADE_MS = 240;

/**
 * Lays the last drawn frame over the canvas and fades it away, so that the
 * scene swapping underneath reads as a dissolve. Relies on the canvas keeping
 * its drawing buffer. The copy never takes pointer events, so it blocks nothing.
 */
export function crossfadeFrom(canvas: HTMLCanvasElement): void {
  const parent = canvas.parentElement;
  const copy = document.createElement('canvas');
  const context = copy.getContext('2d');
  if (!parent || !context || canvas.width === 0 || canvas.height === 0) return;

  copy.width = canvas.width;
  copy.height = canvas.height;
  context.drawImage(canvas, 0, 0);
  copy.setAttribute('aria-hidden', 'true');
  copy.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';

  canvas.after(copy);
  const startFade = () => {
    const fade = copy.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: FADE_MS,
      easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
    });
    fade.onfinish = () => copy.remove();
  };
  // Wait until the new scene has been drawn, or a slow first frame outlasts the fade.
  requestAnimationFrame(() => requestAnimationFrame(startFade));
}

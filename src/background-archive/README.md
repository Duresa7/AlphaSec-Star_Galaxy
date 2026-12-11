# Background archive

Landing page backgrounds we've retired, kept so they can be reused or borrowed from. Nothing here
is imported by the app, so none of it ships until something imports it again.

Each one is a hook that returns a ref for a `<canvas>` and runs its own animation loop:

```tsx
const canvasRef = useParticleBackground();

return <canvas ref={canvasRef} className="archived-background" aria-hidden="true" />;
```

```css
.archived-background {
  position: absolute;
  inset: 0;
  /* A canvas is a replaced element, so it needs an explicit size to fill its box. */
  width: 100%;
  height: 100%;
  pointer-events: none;
}
```

## Particle field: `useParticleBackground.ts`

Glass and dust shards drifting over a dark slate gradient. Particles near the pointer swirl around
it and brighten, leaving a glowing trail. Honours reduced motion with a still frame. The landing
page background from August 2026 (404ec88) until the asteroid belt replaced it. Give the canvas
`background: #07080c` to cover the moment before its first frame.

## Cosmic shader: `useShaderBackground.ts`

A WebGL2 fragment shader of warm drifting clouds threaded with light trails; its original author is
credited in the file. It sizes itself to the window rather than its element. The landing page
background from March 2026 (e7d8562) until the particle field replaced it. Give the canvas
`background: #000`.

## Photo backdrop

The first landing page (599d5c3, February 2026) used `public/homepage-bg.jpg`, with a cursor
spotlight that revealed a grayscale copy of the photo. It was built into the page layout rather
than a standalone background, so it isn't extracted here. `git show 599d5c3:src/pages/LandingPage.tsx`
has the markup and pointer handling, and the `.portfolio-hero__alt-image` and
`.portfolio-hero__spotlight-mask` rules are still in `src/index.css`.

import { EffectComposer, Bloom } from '@react-three/postprocessing';

/**
 * Bloom for close-up planet views. Enable it only where one planet fills the frame; across the
 * map it would bloom every marker for a full extra pass. No ToneMapping on purpose: a filmic
 * curve on top washes every preset out.
 *
 * Where it comes and goes, switch it off rather than unmounting it. The wrapper never disposes
 * the composer it builds, and building one anew holds up the page. Disposing it from a cleanup
 * here does not work: StrictMode tears effects down and rebuilds them while the wrapper's memo
 * keeps the same composer, so the remounted effect renders through a disposed one and the scene
 * goes black.
 */
export function PlanetEffects({ enabled = true }: { enabled?: boolean }) {
  return (
    <EffectComposer multisampling={4} enabled={enabled}>
      <Bloom
        intensity={1.3}
        luminanceThreshold={1.0}
        luminanceSmoothing={0.1}
        radius={0.6}
        mipmapBlur
      />
    </EffectComposer>
  );
}

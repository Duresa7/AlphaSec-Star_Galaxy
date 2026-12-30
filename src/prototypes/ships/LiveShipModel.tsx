import { useEffect, useLayoutEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { advanceClock, clock } from './effects/clock';
import { createLiveShip } from './effects/liveShip';

/** Moves the shared clock. Mount one per canvas that shows live ships. */
export function EffectClock({ still }: { still: boolean }) {
  useFrame(({ size, viewport }, delta) => {
    clock.uHalfHeight.value = (size.height * viewport.dpr) / 2;
    advanceClock(delta, still);
  }, -2);
  return null;
}

interface LiveShipModelProps {
  url: string;
  quality: 'full' | 'light';
  effects: boolean;
}

/** A ship with its flames, lamps and windows. Only shader values change while it runs. */
export function LiveShipModel({ url, quality, effects }: LiveShipModelProps) {
  const { scene } = useGLTF(url);
  const invalidate = useThree((state) => state.invalidate);
  const ship = useMemo(() => createLiveShip(scene, quality), [scene, quality]);
  useEffect(() => () => ship.dispose(), [ship]);
  useLayoutEffect(() => {
    ship.setEffects(effects);
    invalidate();
  }, [ship, effects, invalidate]);
  useFrame(() => ship.update(), -1);
  return <primitive object={ship.object} />;
}

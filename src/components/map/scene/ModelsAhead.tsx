import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useCalm } from '@/components/three/useCalm';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { loadNextModel } from '@/utils/planetModels';
import { useArrival } from '../arrival/arrival';

/** For how long the map has been in sight, and nobody has touched anything, before it goes on. */
const STILL_MS = 1000;

const savesData = () =>
  'connection' in navigator &&
  (navigator.connection as { saveData?: boolean } | undefined)?.saveData === true;

/**
 * Has the models of the planets on this map ready before anyone flies there, one after the other,
 * while nobody is doing anything. A hidden tab draws no frames, so it begins none either.
 */
export function ModelsAhead() {
  const systems = useGalaxyDataStore((s) => s.systems);
  const planetIds = useMemo(() => systems.flatMap((s) => s.planets.map((p) => p.id)), [systems]);
  const calm = useCalm(STILL_MS);
  const covered = useRef<number>(undefined);
  useFrame(() => {
    const now = performance.now();
    if (useArrival.getState().screen) covered.current = now;
    covered.current ??= now;
    if (now - covered.current < STILL_MS || !calm() || savesData()) return;
    loadNextModel(planetIds);
  });
  return null;
}

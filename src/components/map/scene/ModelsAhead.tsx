import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useCalm } from '@/components/three/useCalm';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { loadNextModel, unpackModels } from '@/utils/planetModels';
import { useArrival } from '../arrival/arrival';

/** For how long the map has been in sight, and nobody has touched anything, before it unpacks. */
const STILL_MS = 1000;

const savesData = () =>
  'connection' in navigator &&
  (navigator.connection as { saveData?: boolean } | undefined)?.saveData === true;

/**
 * Has the models of the planets on this map ready before anyone flies there. Their files come one
 * after the other, once the map itself is there. Unpacking them can hold up the page for a moment,
 * so that is done while the loading screen still hides the map, which never waits for it, and
 * afterwards while nobody is doing anything. A hidden tab draws no frames, so it begins nothing.
 */
export function ModelsAhead() {
  const systems = useGalaxyDataStore((s) => s.systems);
  const planetIds = useMemo(() => systems.flatMap((s) => s.planets.map((p) => p.id)), [systems]);
  const calm = useCalm(STILL_MS);
  const covered = useRef<number>(undefined);
  useFrame(() => {
    const now = performance.now();
    const { screen, map, opening } = useArrival.getState();
    if (screen) covered.current = now;
    covered.current ??= now;
    if (savesData() || (screen && !map)) return;
    const hidden = screen !== null && !opening;
    if (hidden || (now - covered.current >= STILL_MS && calm())) unpackModels(hidden);
    loadNextModel(planetIds);
  });
  return null;
}

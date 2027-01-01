import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { loadNextModel, renewPlanetModels } from '@/utils/planetModels';
import { useArrival } from '../arrival/arrival';

const savesData = () =>
  'connection' in navigator &&
  (navigator.connection as { saveData?: boolean } | undefined)?.saveData === true;

/**
 * Has the files of the planets on this map ready before anyone flies there. They come one after the
 * other, once the map itself is there. A hidden tab draws no frames, so it begins nothing.
 */
export function ModelsAhead() {
  const systems = useGalaxyDataStore((s) => s.systems);
  const planetIds = useMemo(() => systems.flatMap((s) => s.planets.map((p) => p.id)), [systems]);
  const canvas = useThree((s) => s.gl.domElement);
  useEffect(() => {
    canvas.addEventListener('webglcontextrestored', renewPlanetModels);
    return () => {
      canvas.removeEventListener('webglcontextrestored', renewPlanetModels);
      renewPlanetModels();
    };
  }, [canvas]);
  useFrame(() => {
    const { screen, map } = useArrival.getState();
    if (savesData() || (screen && !map)) return;
    loadNextModel(planetIds);
  });
  return null;
}

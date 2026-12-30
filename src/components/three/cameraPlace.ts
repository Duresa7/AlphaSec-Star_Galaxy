import type { GalaxyDataStore, GalaxySelectionStore } from '@/types';

type Selection = Pick<
  GalaxySelectionStore,
  'viewMode' | 'selectedSystemId' | 'selectedPlanetId' | 'selectedFleetId'
>;

const NOWHERE = { placeId: null, x: 0, y: 0, z: 0 };

/** The only map data the camera follows: which place is open, and where it is. */
export function selectCameraPlace(
  { systems, fleets }: Pick<GalaxyDataStore, 'systems' | 'fleets'>,
  { viewMode, selectedSystemId, selectedPlanetId, selectedFleetId }: Selection,
): { placeId: string | null; x: number; y: number; z: number } {
  if (viewMode === 'system') {
    const system = systems.find((s) => s.id === selectedSystemId);
    if (!system) return NOWHERE;
    // With no planet selected the view shows the first, so selecting it is not a move.
    const planetId = selectedPlanetId ?? system.planets[0]?.id ?? '';
    const { x, y, z } = system.position;
    return { placeId: `${system.id}/${planetId}`, x, y, z };
  }
  if (viewMode === 'fleet') {
    const fleet = fleets.find((f) => f.id === selectedFleetId);
    if (!fleet) return NOWHERE;
    const { x, y, z } = fleet.position;
    return { placeId: fleet.id, x, y, z };
  }
  return NOWHERE;
}

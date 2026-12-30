import type { Fleet, Planet } from '@/types';
import { PLANET_PRESETS } from '@/config/planetPresets';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';

type PlanetPatch = Parameters<
  ReturnType<typeof useGalaxyDataStore.getState>['updatePlanetStats']
>[2];

export const editPlanet = (planet: Planet, patch: PlanetPatch) =>
  useGalaxyDataStore.getState().updatePlanetStats(planet.systemId, planet.id, patch);

export const editFleet = (
  { id }: Fleet,
  patch: Parameters<ReturnType<typeof useGalaxyDataStore.getState>['updateFleetStats']>[1],
) => useGalaxyDataStore.getState().updateFleetStats(id, patch);

/** The template a surface still looks like, if any. */
export const presetOf = (appearance: Planet['appearance']) =>
  PLANET_PRESETS.find(
    ({ appearance: a }) =>
      appearance &&
      a.surface === appearance.surface &&
      a.colorLow === appearance.colorLow &&
      a.colorMid === appearance.colorMid &&
      a.colorHigh === appearance.colorHigh &&
      a.renderStyle === appearance.renderStyle,
  )?.id ?? null;

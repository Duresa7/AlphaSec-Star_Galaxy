import type { Fleet, Planet } from '@/types';
import { PLANET_PRESETS } from '@/config/planetPresets';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';

type PlanetPatch = Parameters<
  ReturnType<typeof useGalaxyDataStore.getState>['updatePlanetStats']
>[2];

/*
 * `contested` means someone else changed the same thing while this edit was being made. Then it is
 * measured from what was on screen, so that what they did meanwhile is not taken for undone here.
 */

export function editPlanet(planet: Planet, patch: PlanetPatch, contested?: boolean) {
  const { systems, updatePlanetStats } = useGalaxyDataStore.getState();
  const system = contested && systems.find((s) => s.id === planet.systemId);
  const seen = system
    ? { ...system, planets: system.planets.map((p) => (p.id === planet.id ? planet : p)) }
    : undefined;
  return updatePlanetStats(planet.systemId, planet.id, patch, contested, seen);
}

export const editFleet = (
  fleet: Fleet,
  patch: Parameters<ReturnType<typeof useGalaxyDataStore.getState>['updateFleetStats']>[1],
  contested?: boolean,
) =>
  useGalaxyDataStore
    .getState()
    .updateFleetStats(fleet.id, patch, contested, contested ? fleet : undefined);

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

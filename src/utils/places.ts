import type { Planet, StarSystem } from '@/types';

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * A system holding one planet of the same name is a single place, which people
 * know as the planet. Returns that planet, or null when the system and its
 * planets are worth telling apart.
 */
export function getSolePlanet(system: StarSystem): Planet | null {
  const [planet] = system.planets;
  return system.planets.length === 1 && sameName(planet.name, system.name) ? planet : null;
}

/** The planet a system view is about, or null when it is about the system itself. */
export function getOpenPlanet(system: StarSystem, selectedPlanetId: string | null): Planet | null {
  return system.planets.find((p) => p.id === selectedPlanetId) ?? getSolePlanet(system);
}

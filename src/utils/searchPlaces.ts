import type { Fleet, SearchResult, StarSystem } from '@/types';
import { getSolePlanet } from '@/utils/places';

const MIN_QUERY_LENGTH = 2;
const MAX_RESULTS = 10;

/** Finds places by name, listing each one once. */
export function searchPlaces(
  searchQuery: string,
  systems: StarSystem[],
  fleets: Fleet[],
): SearchResult[] {
  const query = searchQuery.toLowerCase().trim();
  if (query.length < MIN_QUERY_LENGTH) return [];

  const matches = (name: string) => name.toLowerCase().includes(query);
  const results: SearchResult[] = [];

  for (const system of systems) {
    const solePlanet = getSolePlanet(system);

    if (matches(system.name) && !solePlanet) {
      results.push({ type: 'system', id: system.id, name: system.name });
    }
    for (const planet of system.planets) {
      if (!matches(planet.name)) continue;
      results.push({
        type: 'planet',
        id: planet.id,
        name: planet.name,
        parentSystemId: system.id,
        ...(solePlanet ? {} : { parentName: system.name }),
      });
    }
  }

  for (const fleet of fleets) {
    if (matches(fleet.name)) results.push({ type: 'fleet', id: fleet.id, name: fleet.name });
  }

  return results.slice(0, MAX_RESULTS);
}

import type { Fleet, SearchResult, StarSystem } from '@/types';
import { fold } from '@/utils/fold';
import { getSolePlanet } from '@/utils/places';

const MIN_QUERY_LENGTH = 2;
const MAX_RESULTS = 10;

/** Finds places by name, listing each one once. */
export function searchPlaces(
  searchQuery: string,
  systems: StarSystem[],
  fleets: Fleet[],
): SearchResult[] {
  const query = fold(searchQuery);
  if (query.length < MIN_QUERY_LENGTH) return [];

  const matches = (name: string) => fold(name).includes(query);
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

  // Names that start with what was typed come first, so a short name is never cut from the list.
  const rank = ({ name }: SearchResult) => {
    const text = fold(name);
    return text.startsWith(query) ? 0 : text.includes(` ${query}`) ? 1 : 2;
  };
  return results.sort((a, b) => rank(a) - rank(b)).slice(0, MAX_RESULTS);
}

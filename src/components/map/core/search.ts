import type { Fleet, StarSystem } from '@/types';
import { fold } from '@/utils/fold';
import { getSolePlanet } from '@/utils/places';
import { searchPlaces } from '@/utils/searchPlaces';
import type { Marker } from '../scene/markers';
import type { Selection } from './selection';
import { count } from './text';

export interface SearchHit {
  key: string;
  kind: 'planet' | 'system' | 'fleet';
  name: string;
  /** What it is, in full words. */
  detail: string;
  faction: string;
  selection: Selection;
}

const describeFleet = (fleet: Fleet) => `Fleet, ${count(fleet.shipCount, 'ship')}`;

/** The search results as the interface lists them, one entry for each place. */
export function findPlaces(query: string, systems: StarSystem[], fleets: Fleet[]): SearchHit[] {
  return searchPlaces(query, systems, fleets).flatMap((result): SearchHit[] => {
    if (result.type === 'fleet') {
      const fleet = fleets.find((f) => f.id === result.id);
      return fleet ? [fleetHit(fleet)] : [];
    }
    const system = systems.find((s) => s.id === (result.parentSystemId ?? result.id));
    if (!system) return [];
    if (result.type === 'system') return [systemHit(system)];
    const planet = system.planets.find((p) => p.id === result.id);
    if (!planet) return [];
    return [
      {
        // Planets of two systems can share an ID in old rows.
        key: `planet-${system.id}-${planet.id}`,
        kind: 'planet',
        name: planet.name,
        detail: result.parentName ? `Planet in ${result.parentName}` : 'Planet',
        faction: planet.faction,
        selection: { kind: 'system', id: system.id, planetId: planet.id },
      },
    ];
  });
}

export const fleetHit = (fleet: Fleet): SearchHit => ({
  key: `fleet-${fleet.id}`,
  kind: 'fleet',
  name: fleet.name,
  detail: describeFleet(fleet),
  faction: fleet.faction,
  selection: { kind: 'fleet', id: fleet.id },
});

/** A system as one result. One that is really a single planet is called a planet. */
export const systemHit = (system: StarSystem): SearchHit => ({
  key: `system-${system.id}`,
  kind: getSolePlanet(system) ? 'planet' : 'system',
  name: system.name,
  detail: getSolePlanet(system) ? 'Planet' : `System, ${count(system.planets.length, 'planet')}`,
  faction: system.faction,
  selection: { kind: 'system', id: system.id },
});

/** While searching, the map keeps what matches bright. Regions count too. */
export function markerMatches({ system, name }: Marker, rawQuery: string): boolean {
  const query = fold(rawQuery);
  if (query.length < 2) return true;
  if (fold(name).includes(query)) return true;
  return Boolean(
    system &&
    (system.region.replace(/_/g, ' ').includes(query) ||
      system.planets.some((p) => fold(p.name).includes(query))),
  );
}

import type { Fleet, StarSystem } from '@/types';
import type { Selection } from './store';

export interface SearchHit {
  key: string;
  kind: 'system' | 'planet' | 'fleet';
  name: string;
  detail: string;
  faction: string;
  selection: Selection;
}

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const rank = (name: string, query: string) => {
  const text = fold(name);
  if (text.startsWith(query)) return 0;
  return text.includes(` ${query}`) ? 1 : 2;
};

/** Names of systems, planets and fleets, best match first. Accents are ignored. */
export function search(
  data: { systems: StarSystem[]; fleets: Fleet[] },
  rawQuery: string,
  limit = 12,
): SearchHit[] {
  const query = fold(rawQuery);
  if (!query) return [];
  const hits: SearchHit[] = [];
  for (const system of data.systems) {
    const single = system.planets.length === 1 && system.planets[0].name === system.name;
    if (!single && fold(system.name).includes(query)) {
      hits.push({
        key: `s-${system.id}`,
        kind: 'system',
        name: system.name,
        detail: `System, ${system.planets.length} planets`,
        faction: system.faction,
        selection: { kind: 'system', id: system.id },
      });
    }
    for (const planet of system.planets) {
      if (!fold(planet.name).includes(query)) continue;
      hits.push({
        key: `p-${planet.id}`,
        kind: 'planet',
        name: planet.name,
        detail: single ? 'Planet' : `Planet in ${system.name}`,
        faction: planet.faction,
        selection: { kind: 'planet', id: planet.id, systemId: system.id },
      });
    }
  }
  for (const fleet of data.fleets) {
    if (!fold(fleet.name).includes(query)) continue;
    hits.push({
      key: `f-${fleet.id}`,
      kind: 'fleet',
      name: fleet.name,
      detail: `Fleet, ${fleet.shipCount.toLocaleString('en-US')} ${fleet.shipCount === 1 ? 'ship' : 'ships'}`,
      faction: fleet.faction,
      selection: { kind: 'fleet', id: fleet.id },
    });
  }
  return hits
    .sort((a, b) => rank(a.name, query) - rank(b.name, query) || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/** While searching, the map keeps matching systems bright. Regions count, as they do today. */
export function systemMatches(system: StarSystem, rawQuery: string): boolean {
  const query = fold(rawQuery);
  if (query.length < 2) return true;
  return (
    fold(system.name).includes(query) ||
    system.region.replace('_', ' ').includes(query) ||
    system.planets.some((p) => fold(p.name).includes(query))
  );
}

export const fleetMatches = (fleet: Fleet, rawQuery: string): boolean => {
  const query = fold(rawQuery);
  return query.length < 2 || fold(fleet.name).includes(query);
};

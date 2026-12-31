import type { Fleet, Planet, StarSystem } from '@/types';
import {
  FLEET_STRENGTH_DIVISOR,
  FLEET_STRENGTH_HEAVY_THRESHOLD,
  FLEET_STRENGTH_LIGHT_THRESHOLD,
  FLEET_STRENGTH_SEGMENTS,
} from '@/constants/factions';
import { shipName } from '@/data/shipCatalog';
import { capitalizeFirst, formatRegion } from '@/utils/format';
import type { Resolved } from './selection';
import { count, splitList, writtenRecord } from './text';

export interface Fact {
  label: string;
  values: string[];
}

/** The lists that describe a planet: what each is called, and an example of what goes in it. */
export const PLANET_LISTS = {
  climate: ['Climate', 'Such as temperate'],
  terrain: ['Terrain', 'Such as forests'],
  nativeInhabitants: ['Inhabitants', 'Who lives here'],
  hyperlanes: ['Hyperlanes', 'Routes that pass by'],
  notable: ['Points of interest', 'Such as a city or ruin'],
} as const;
export type PlanetList = keyof typeof PLANET_LISTS;

export const WORLD_LISTS = ['climate', 'terrain', 'nativeInhabitants', 'hyperlanes'] as const;

export const systemFacts = (system: StarSystem): Fact[] => [
  { label: 'Region', values: [formatRegion(system.region)] },
  { label: 'Star', values: [capitalizeFirst(system.starType)] },
  { label: 'Importance', values: [capitalizeFirst(system.importance)] },
];

export const planetFacts = (planet: Planet, system: StarSystem): Fact[] => [
  { label: 'Region', values: [formatRegion(system.region)] },
  { label: 'Climate', values: splitList(planet.climate) },
  { label: 'Terrain', values: splitList(planet.terrain) },
  { label: 'Inhabitants', values: splitList(planet.nativeInhabitants) },
  { label: 'Hyperlanes', values: planet.hyperlanes ?? [] },
];

export const fleetFacts = (fleet: Fleet): Fact[] => [
  { label: 'Commander', values: fleet.commander ? [fleet.commander] : [] },
  { label: 'Ships', values: [fleet.shipCount.toLocaleString('en-US')] },
  { label: 'Lead ship', values: [shipName(fleet.modelType)] },
  ...(fleet.flagship ? [{ label: 'Flagship', values: [fleet.flagship] }] : []),
];

export const planetType = (planet: Planet) =>
  planet.customType || capitalizeFirst(planet.type.replace('_', ' '));

export const planetAlert = (planet: Planet): string | null => {
  if (planet.type === 'destroyed') return 'This planet has been destroyed';
  if (planet.type === 'volcanic') return 'Extreme volcanic activity';
  return null;
};

export const systemNotables = (system: StarSystem) =>
  system.planets.flatMap((p) => p.notable ?? []);

export const strength = (fleet: Fleet) => ({
  filled: Math.min(Math.ceil(fleet.shipCount / FLEET_STRENGTH_DIVISOR), FLEET_STRENGTH_SEGMENTS),
  total: FLEET_STRENGTH_SEGMENTS,
  label:
    fleet.shipCount < FLEET_STRENGTH_LIGHT_THRESHOLD
      ? 'Light task force'
      : fleet.shipCount < FLEET_STRENGTH_HEAVY_THRESHOLD
        ? 'Medium task force'
        : 'Heavy task force',
});

/** What it is, in a word or two. */
export const kindLabel = (r: Resolved) =>
  r.kind === 'fleet'
    ? 'Fleet'
    : r.kind === 'planet'
      ? planetType(r.planet)
      : `System, ${count(r.system.planets.length, 'planet')}`;

/** The first thing worth reading about it. */
export function summary(r: Resolved): string {
  if (r.kind === 'fleet') {
    const { shipCount, commander } = r.fleet;
    return [count(shipCount, 'ship'), commander && `led by ${commander}`]
      .filter(Boolean)
      .join(', ');
  }
  return writtenRecord((r.kind === 'planet' ? r.planet : r.system).description);
}

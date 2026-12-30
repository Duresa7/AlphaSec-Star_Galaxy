import type { Fleet, Planet, StarSystem } from '@/types';
import { capitalizeFirst, formatRegion } from '@/utils/format';
import type { Resolved } from '../core/store';
import { SHIP_MODELS, splitList } from './text';

export interface Fact {
  label: string;
  values: string[];
}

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
  { label: 'Ship model', values: [SHIP_MODELS[fleet.modelType]] },
  ...(fleet.flagship ? [{ label: 'Flagship', values: [fleet.flagship] }] : []),
];

export const nameOf = (r: Resolved) =>
  r.kind === 'fleet' ? r.fleet.name : r.kind === 'planet' ? r.planet.name : r.system.name;
export const factionOf = (r: Resolved) =>
  r.kind === 'fleet' ? r.fleet.faction : r.kind === 'planet' ? r.planet.faction : r.system.faction;
export const isCustom = (r: Resolved) =>
  Boolean(r.kind === 'fleet' ? r.fleet.isCustom : r.system.isCustom);
export const moveTarget = (r: Resolved) =>
  ({
    kind: 'move',
    target: r.kind === 'fleet' ? 'fleet' : 'system',
    id: r.kind === 'fleet' ? r.fleet.id : r.system.id,
    name: r.kind === 'fleet' ? r.fleet.name : r.system.name,
  }) as const;

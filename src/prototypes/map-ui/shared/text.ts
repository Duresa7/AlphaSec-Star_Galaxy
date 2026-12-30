import type { Fleet, Planet, StarSystem } from '@/types';
import { capitalizeFirst } from '@/utils/format';
import { presetForPlanetType } from '@/config/planetPresets';
import { PLANET_APPEARANCES } from '@/config/planetAppearances';
import {
  FLEET_STRENGTH_DIVISOR,
  FLEET_STRENGTH_HEAVY_THRESHOLD,
  FLEET_STRENGTH_LIGHT_THRESHOLD,
  FLEET_STRENGTH_SEGMENTS,
} from '@/constants/factions';
import type { ShipModelType } from '@/types';

export const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export const splitList = (text?: string) =>
  (text ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

export const planetType = (planet: Planet) =>
  planet.customType || capitalizeFirst(planet.type.replace('_', ' '));

export const planetColor = (planet: Planet) =>
  planet.customColor ?? PLANET_APPEARANCES[planet.type]?.color ?? '#4A7C59';

export const planetPresetId = (planet: Planet) => presetForPlanetType(planet.type).id;

export const SHIP_MODELS: Record<ShipModelType, string> = {
  republic: 'Republic',
  valor: 'Valor',
  sith: 'Sith',
  terminus: 'Terminus',
};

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

export const planetAlert = (planet: Planet): string | null => {
  if (planet.type === 'destroyed') return 'This planet has been destroyed';
  if (planet.type === 'volcanic') return 'Extreme volcanic activity';
  return null;
};

export const systemNotables = (system: StarSystem) =>
  system.planets.flatMap((p) => p.notable ?? []);

/** Faction colours can be too dark for text; this lifts only those. */
export { readableOnDark } from '@/utils/color';

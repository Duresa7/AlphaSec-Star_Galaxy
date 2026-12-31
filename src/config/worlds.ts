import type { PlanetAppearance, PlanetType } from '@/types';
import { clamp } from '@/utils/math';

/**
 * Planets with real relief and layers. Everything they need beyond a plain planet is in one field
 * of its own, `appearance.world`, so a planet without it is drawn and stored as it always was, and
 * a version of the map that does not know the field shows the plain planet underneath.
 */

export const WORLD_KINDS = [
  'canyon',
  'jungle',
  'city',
  'forest',
  'swamp',
  'ice',
  'lava',
  'islands',
  'crystal',
  'broken',
  'gas',
] as const;
export type WorldKind = (typeof WORLD_KINDS)[number];

/** How far each setting goes. All of them start at zero. */
export const WORLD_LIMITS = {
  mountains: 1,
  canyons: 1,
  craters: 1,
  rocks: 1,
  cloudHeight: 1,
  storms: 1,
  lightning: 1,
  haze: 1,
  debris: 1,
  moons: 3,
  station: 1,
} as const;
export type WorldSetting = keyof typeof WORLD_LIMITS;
export const WORLD_SETTINGS = Object.keys(WORLD_LIMITS) as WorldSetting[];
/** These are counted, not measured. */
const COUNTED: WorldSetting[] = ['moons', 'station'];

export type DetailedWorld = { kind: WorldKind } & Record<WorldSetting, number>;

/** A stored world, checked. One of a kind this version does not know is not drawn. */
export function readWorld(value: unknown): DetailedWorld | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const stored = value as Record<string, unknown>;
  const kind = WORLD_KINDS.find((known) => known === stored.kind);
  if (!kind) return undefined;
  const world: DetailedWorld = { kind, ...NOTHING };
  for (const key of WORLD_SETTINGS) {
    const number = stored[key];
    if (typeof number !== 'number' || !Number.isFinite(number)) continue;
    const kept = clamp(number, 0, WORLD_LIMITS[key]);
    world[key] = COUNTED.includes(key) ? Math.round(kept) : kept;
  }
  return world;
}

const NOTHING: Record<WorldSetting, number> = {
  mountains: 0,
  canyons: 0,
  craters: 0,
  rocks: 0,
  cloudHeight: 0.4,
  storms: 0,
  lightning: 0,
  haze: 0.3,
  debris: 0,
  moons: 0,
  station: 0,
};

export interface WorldPreset {
  id: string;
  label: string;
  description: string;
  planetType: PlanetType;
  appearance: PlanetAppearance & { world: DetailedWorld };
}

const PLAIN = {
  renderStyle: 'procedural',
  seed: 1337,
  waterLevel: 0,
  iceCaps: 0,
  clouds: 0,
  cloudColor: '#f2f6fa',
  atmosphere: 0.6,
  nightLights: 0,
  nightLightColor: '#ffcc66',
  rings: 0,
  ringColor: '#d8c3a0',
  roughness: 0.9,
} as const;

export const WORLD_PRESETS: WorldPreset[] = [
  {
    id: 'canyon-desert',
    label: 'Canyon desert',
    description: 'Dune seas, dark mesas and deep gorges, like Tatooine',
    planetType: 'desert',
    appearance: {
      ...PLAIN,
      surface: 'dunes',
      colorLow: '#d9b384',
      colorMid: '#7a5648',
      colorHigh: '#b98a66',
      clouds: 0.24,
      cloudColor: '#fff4e6',
      atmosphere: 0.5,
      atmosphereColor: '#b9c4e6',
      world: {
        ...NOTHING,
        kind: 'canyon',
        mountains: 0.45,
        canyons: 0.65,
        craters: 0.2,
        rocks: 0.55,
        haze: 0.35,
      },
    },
  },
  {
    id: 'storm-jungle',
    label: 'Storm jungle',
    description: 'Black jungle under a sky that never clears, like Dromund Kaas',
    planetType: 'jungle',
    appearance: {
      ...PLAIN,
      surface: 'landmass',
      colorLow: '#081522',
      colorMid: '#142722',
      colorHigh: '#3e434c',
      waterLevel: 0.42,
      clouds: 0.74,
      cloudColor: '#7d86b4',
      atmosphere: 0.85,
      atmosphereColor: '#3a78d6',
      nightLightColor: '#c3b2ff',
      roughness: 0.95,
      world: {
        ...NOTHING,
        kind: 'jungle',
        mountains: 0.6,
        canyons: 0.35,
        cloudHeight: 0.6,
        storms: 0.75,
        lightning: 0.7,
        haze: 0.4,
      },
    },
  },
  {
    id: 'city-world',
    label: 'City world',
    description: 'Ring districts, towers and street canyons without end, like Coruscant',
    planetType: 'city',
    appearance: {
      ...PLAIN,
      surface: 'urban',
      colorLow: '#29252c',
      colorMid: '#665a54',
      colorHigh: '#b3a596',
      clouds: 0.36,
      atmosphere: 0.65,
      atmosphereColor: '#9fb2e0',
      nightLights: 0.85,
      nightLightColor: '#ffa14d',
      roughness: 0.45,
      world: {
        ...NOTHING,
        kind: 'city',
        mountains: 0.6,
        canyons: 0.6,
        rocks: 0.75,
        haze: 0.35,
      },
    },
  },
  {
    id: 'red-tombs',
    label: 'Red desert',
    description: 'Rust-red gorges and worn peaks, like Korriban',
    planetType: 'desert',
    appearance: {
      ...PLAIN,
      surface: 'dunes',
      colorLow: '#a0522f',
      colorMid: '#5a2318',
      colorHigh: '#c87a4a',
      clouds: 0.3,
      cloudColor: '#ffd9b8',
      atmosphere: 0.6,
      atmosphereColor: '#e88a50',
      world: {
        ...NOTHING,
        kind: 'canyon',
        mountains: 0.85,
        canyons: 0.8,
        craters: 0.35,
        rocks: 0.4,
        cloudHeight: 0.35,
        haze: 0.5,
      },
    },
  },
  {
    id: 'smugglers-moon',
    label: 'Neon city',
    description: 'Stacked towers and amber smog, like Nar Shaddaa',
    planetType: 'city',
    appearance: {
      ...PLAIN,
      surface: 'urban',
      colorLow: '#1d1712',
      colorMid: '#4d3d2c',
      colorHigh: '#86704c',
      clouds: 0.42,
      cloudColor: '#d8a95a',
      atmosphere: 0.8,
      atmosphereColor: '#e0a040',
      nightLights: 1,
      nightLightColor: '#ff9a2a',
      roughness: 0.4,
      world: {
        ...NOTHING,
        kind: 'city',
        mountains: 0.9,
        canyons: 0.9,
        rocks: 0.35,
        cloudHeight: 0.3,
        haze: 0.6,
      },
    },
  },
  {
    id: 'forest-mountains',
    label: 'Forests and peaks',
    description: 'Snowy ranges, green valleys and bright seas, like Alderaan',
    planetType: 'terrestrial',
    appearance: {
      ...PLAIN,
      surface: 'landmass',
      colorLow: '#123f66',
      colorMid: '#3f6b34',
      colorHigh: '#7d7468',
      waterLevel: 0.5,
      iceCaps: 0.45,
      clouds: 0.46,
      cloudColor: '#ffffff',
      atmosphere: 0.75,
      atmosphereColor: '#7db4f0',
      roughness: 0.4,
      world: {
        ...NOTHING,
        kind: 'forest',
        mountains: 0.65,
        canyons: 0.4,
        cloudHeight: 0.35,
        storms: 0.2,
        haze: 0.35,
      },
    },
  },
  {
    id: 'bog',
    label: 'Swamp',
    description: 'Slime pools and rotting mounds, like Hutta',
    planetType: 'jungle',
    appearance: {
      ...PLAIN,
      surface: 'landmass',
      colorLow: '#2c3a14',
      colorMid: '#6f7a24',
      colorHigh: '#a5742c',
      waterLevel: 0.5,
      clouds: 0.4,
      cloudColor: '#e6d690',
      atmosphere: 0.75,
      atmosphereColor: '#c8b848',
      roughness: 0.6,
      world: {
        ...NOTHING,
        kind: 'swamp',
        mountains: 0.2,
        canyons: 0.25,
        craters: 0.1,
        rocks: 0.6,
        cloudHeight: 0.25,
        haze: 0.6,
        moons: 1,
      },
    },
  },
  {
    id: 'glaciers',
    label: 'Ice fields',
    description: 'Split glaciers and buried peaks, like Hoth',
    planetType: 'ice',
    appearance: {
      ...PLAIN,
      surface: 'icy',
      colorLow: '#1d5f96',
      colorMid: '#86b9d8',
      colorHigh: '#eef4f8',
      clouds: 0.34,
      cloudColor: '#ffffff',
      atmosphere: 0.65,
      atmosphereColor: '#a8cdf5',
      nightLights: 0.25,
      nightLightColor: '#4aa8ff',
      roughness: 0.4,
      world: {
        ...NOTHING,
        kind: 'ice',
        mountains: 0.5,
        canyons: 0.6,
        craters: 0.2,
        cloudHeight: 0.3,
        storms: 0.2,
        haze: 0.4,
      },
    },
  },
  {
    id: 'lava-rivers',
    label: 'Lava rivers',
    description: 'Black crust, volcanoes and running fire, like Mustafar',
    planetType: 'volcanic',
    appearance: {
      ...PLAIN,
      surface: 'ridged',
      colorLow: '#191416',
      colorMid: '#3a2a28',
      colorHigh: '#6a5650',
      clouds: 0.34,
      cloudColor: '#6b5a58',
      atmosphere: 0.7,
      atmosphereColor: '#e0522a',
      nightLights: 0.9,
      nightLightColor: '#ff5a14',
      roughness: 0.7,
      world: {
        ...NOTHING,
        kind: 'lava',
        mountains: 0.6,
        canyons: 0.5,
        cloudHeight: 0.4,
        haze: 0.4,
      },
    },
  },
  {
    id: 'island-chains',
    label: 'Island chains',
    description: 'Open ocean, reefs and steep green islands, like Manaan',
    planetType: 'ocean',
    appearance: {
      ...PLAIN,
      surface: 'landmass',
      colorLow: '#0f4378',
      colorMid: '#3f7a45',
      colorHigh: '#8a8274',
      waterLevel: 0.7,
      clouds: 0.42,
      cloudColor: '#ffffff',
      atmosphere: 0.8,
      atmosphereColor: '#79b8f5',
      roughness: 0.2,
      world: {
        ...NOTHING,
        kind: 'islands',
        mountains: 0.5,
        canyons: 0.3,
        rocks: 0.55,
        cloudHeight: 0.35,
        storms: 0.35,
        haze: 0.35,
      },
    },
  },
  {
    id: 'crystal-world',
    label: 'Crystal world',
    description: 'Leaning crystal forests that glow from within, like Ilum',
    planetType: 'ice',
    appearance: {
      ...PLAIN,
      surface: 'icy',
      colorLow: '#2a2f4a',
      colorMid: '#4f7fd0',
      colorHigh: '#c4e4ff',
      clouds: 0.16,
      cloudColor: '#e4e8ff',
      atmosphere: 0.7,
      atmosphereColor: '#7f9cf5',
      nightLights: 0.75,
      nightLightColor: '#58b8ff',
      roughness: 0.1,
      world: {
        ...NOTHING,
        kind: 'crystal',
        mountains: 0.3,
        canyons: 0.45,
        rocks: 0.6,
        cloudHeight: 0.5,
        haze: 0.35,
      },
    },
  },
  {
    id: 'shattered-world',
    label: 'Shattered world',
    description: 'Torn open, with its core still burning, like Malachor V',
    planetType: 'destroyed',
    appearance: {
      ...PLAIN,
      surface: 'cratered',
      colorLow: '#1b1a22',
      colorMid: '#4a4654',
      colorHigh: '#8c8494',
      clouds: 0.0,
      atmosphere: 0.45,
      atmosphereColor: '#5fd08a',
      nightLights: 0.9,
      nightLightColor: '#4dff9a',
      roughness: 0.9,
      world: {
        ...NOTHING,
        kind: 'broken',
        mountains: 0.5,
        canyons: 0.6,
        craters: 0.4,
        rocks: 0.6,
        haze: 0.25,
        debris: 0.7,
      },
    },
  },
  {
    id: 'storm-giant',
    label: 'Storm giant',
    description: 'Streaming bands and storm eyes, like Yavin',
    planetType: 'gas_giant',
    appearance: {
      ...PLAIN,
      surface: 'bands',
      colorLow: '#8a3f1c',
      colorMid: '#cf8a4a',
      colorHigh: '#f6e0bd',
      clouds: 0.0,
      cloudColor: '#fff2dc',
      atmosphere: 0.7,
      atmosphereColor: '#f0b070',
      rings: 0.8,
      ringColor: '#d8bd96',
      roughness: 0.9,
      world: {
        ...NOTHING,
        kind: 'gas',
        mountains: 0.55,
        canyons: 0.5,
        rocks: 0.8,
        haze: 0.35,
        moons: 2,
      },
    },
  },
];

/* ── What can be adjusted ────────────────────────────────── */

type PlainSetting = 'waterLevel' | 'iceCaps' | 'clouds' | 'atmosphere' | 'nightLights' | 'rings';
export type Adjustable = PlainSetting | WorldSetting;
type Names = Partial<Record<Adjustable, string>>;

/**
 * What each kind of world calls its settings. One that is not named here does nothing there, and is
 * not shown. `land` is what people see first, and `fine` is folded away.
 */
export const WORLD_WORDS: Record<
  WorldKind,
  {
    land: Names;
    fine: Names;
    colors: [low: string, mid: string, high: string];
    /** What gives off light, whose colour can be picked. */
    light?: string;
    /** Whether anything on it shines, such as water. */
    shine?: boolean;
    /** Whether it has weather of its own. */
    storms?: boolean;
  }
> = {
  canyon: {
    land: { canyons: 'Canyons', rocks: 'Mesas', mountains: 'Mountains', craters: 'Craters' },
    fine: { iceCaps: 'Ice caps' },
    colors: ['Sand', 'Rock', 'Cliffs'],
    storms: true,
  },
  jungle: {
    land: { waterLevel: 'Sea level', mountains: 'Mountains', canyons: 'Valleys' },
    fine: { craters: 'Craters', iceCaps: 'Ice caps' },
    colors: ['Water', 'Jungle', 'Rock'],
    shine: true,
    storms: true,
  },
  city: {
    land: {
      mountains: 'Tall buildings',
      canyons: 'Street canyons',
      rocks: 'Ring districts',
      nightLights: 'City lights',
      craters: 'Ruins',
    },
    fine: { iceCaps: 'Ice caps' },
    colors: ['Streets', 'Buildings', 'Roofs'],
    light: 'City lights',
    shine: true,
    storms: true,
  },
  forest: {
    land: {
      waterLevel: 'Sea level',
      mountains: 'Mountains',
      canyons: 'Valleys',
      iceCaps: 'Snow and ice',
    },
    fine: { craters: 'Craters' },
    colors: ['Water', 'Forests', 'Rock'],
    shine: true,
    storms: true,
  },
  swamp: {
    land: {
      waterLevel: 'Swamp water',
      rocks: 'Mounds',
      mountains: 'Mountains',
      canyons: 'Channels',
    },
    fine: { craters: 'Craters', iceCaps: 'Ice caps' },
    colors: ['Water', 'Moss', 'Mud'],
    shine: true,
    storms: true,
  },
  ice: {
    land: { canyons: 'Crevasses', mountains: 'Mountains', craters: 'Craters' },
    fine: { nightLights: 'Glow in the ice' },
    colors: ['Deep ice', 'Bare ice', 'Snow'],
    light: 'Glow in the ice',
    shine: true,
    storms: true,
  },
  lava: {
    land: { canyons: 'Lava rivers', mountains: 'Volcanoes', nightLights: 'Lava glow' },
    fine: { craters: 'Craters', iceCaps: 'Ice caps' },
    colors: ['Old crust', 'New crust', 'Ash'],
    light: 'Lava',
    storms: true,
  },
  islands: {
    land: { waterLevel: 'Sea level', mountains: 'Island peaks', rocks: 'Reefs' },
    fine: { canyons: 'Valleys', craters: 'Craters', iceCaps: 'Ice caps' },
    colors: ['Sea', 'Green land', 'Rock'],
    shine: true,
    storms: true,
  },
  crystal: {
    land: {
      rocks: 'Crystals',
      canyons: 'Glowing rifts',
      mountains: 'Mountains',
      nightLights: 'Inner glow',
    },
    fine: { craters: 'Craters', iceCaps: 'Ice caps' },
    colors: ['Ground', 'Crystals', 'Crystal tips'],
    light: 'Inner glow',
    shine: true,
    storms: true,
  },
  broken: {
    land: {
      rocks: 'Missing piece',
      canyons: 'Cracks',
      nightLights: 'Burning core',
      mountains: 'Mountains',
      craters: 'Craters',
    },
    fine: { iceCaps: 'Ice caps' },
    colors: ['Inside', 'Crust', 'Dust'],
    light: 'Core',
  },
  gas: {
    land: { canyons: 'Bands', rocks: 'Storm eyes', mountains: 'Turbulence' },
    fine: {},
    colors: ['Dark bands', 'Middle bands', 'Bright bands'],
  },
};

/** The furthest a slider goes. With all of it under water there would be no land left to see. */
export const mostOf = (setting: Adjustable) =>
  setting === 'waterLevel'
    ? 0.9
    : setting in WORLD_LIMITS
      ? WORLD_LIMITS[setting as WorldSetting]
      : 1;

/** A world nobody has seen: any kind, with its settings moved about but never out of proportion. */
export function surprise(
  random: () => number = Math.random,
): Pick<WorldPreset, 'planetType' | 'appearance'> {
  const { planetType, appearance } = WORLD_PRESETS[Math.floor(random() * WORLD_PRESETS.length)];
  const about = (value: number, by: number, most = 1) =>
    Math.round(clamp(value + (random() * 2 - 1) * by, 0, most) * 100) / 100;
  const world = { ...appearance.world };
  const { land } = WORLD_WORDS[world.kind];
  for (const key of ['mountains', 'canyons', 'craters', 'rocks'] as const) {
    if (land[key]) world[key] = about(Math.max(world[key], 0.15), 0.35);
  }
  world.haze = about(world.haze, 0.15);
  world.cloudHeight = about(world.cloudHeight, 0.25);
  if (WORLD_WORDS[world.kind].storms && random() < 0.35) world.storms = about(0.5, 0.35);
  world.moons = random() < 0.4 ? 1 + Math.floor(random() * 3) : 0;
  world.station = random() < 0.2 ? 1 : 0;
  // All its colours move together, so that they still suit each other.
  const turn = (random() * 2 - 1) * 28;
  return {
    planetType,
    appearance: {
      ...appearance,
      seed: Math.floor(random() * 100000),
      colorLow: turned(appearance.colorLow, turn),
      colorMid: turned(appearance.colorMid, turn),
      colorHigh: turned(appearance.colorHigh, turn),
      atmosphereColor: turned(appearance.atmosphereColor, turn),
      clouds: world.kind === 'broken' ? 0 : about(appearance.clouds, 0.2),
      waterLevel: land.waterLevel ? about(appearance.waterLevel, 0.15, 0.9) : 0,
      rings: random() < 0.25 ? about(0.7, 0.25) : 0,
      world,
    },
  };
}

/** A colour, so many degrees further around the colour wheel. */
function turned(hex: string, degrees: number) {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
  const most = Math.max(r, g, b);
  const least = Math.min(r, g, b);
  const light = (most + least) / 2;
  const range = most - least;
  if (!range) return hex;
  const strong = range / (1 - Math.abs(2 * light - 1));
  const sixth =
    most === r ? (g - b) / range : most === g ? (b - r) / range + 2 : (r - g) / range + 4;
  const hue = (((sixth * 60 + degrees) % 360) + 360) % 360;
  const part = (n: number) => {
    const k = (n + hue / 30) % 12;
    const value =
      light - strong * Math.min(light, 1 - light) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${part(0)}${part(8)}${part(4)}`;
}

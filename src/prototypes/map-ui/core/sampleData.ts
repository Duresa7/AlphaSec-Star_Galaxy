import * as THREE from 'three';
import { starSystems } from '@/data/galaxyData';
import { PLANET_PRESETS } from '@/config/planetPresets';
import type {
  FactionConfig,
  Fleet,
  FleetShipEntry,
  GalaxyRegion,
  Planet,
  PlanetType,
  ShipModelType,
  StarSystem,
} from '@/types';

export type DatasetId = 'sample' | 'worst' | 'empty';

export interface Dataset {
  systems: StarSystem[];
  fleets: Fleet[];
  factions: FactionConfig[];
  year: number;
  accountName: string;
}

// Copied from the live faction store, which cannot be imported here: it writes to the database.
const BUILTIN_FACTIONS: FactionConfig[] = [
  ['galactic_republic', 'Galactic Republic', '#FFD700', '#C8AA6E'],
  ['sith_empire', 'Sith Empire', '#DC143C', '#DC143C'],
  ['hutt_cartel', 'Hutt Cartel', '#8B9A46', '#8B9A46'],
  ['neutral', 'Neutral', '#808080', '#808080'],
  ['contested', 'Contested', '#FF8C00', '#FF8C00'],
].map(([id, label, markerColor, barColor], sortOrder) => ({
  id,
  label,
  markerColor,
  barColor,
  sortOrder,
  isBuiltin: true,
}));

const MANDALORIANS: FactionConfig = {
  id: 'mandalorian_clans',
  label: 'Mandalorian Clans',
  markerColor: '#4DB6E1',
  barColor: '#4DB6E1',
  sortOrder: 5,
  isBuiltin: false,
};

const appearanceFor = (type: PlanetType, seed: number) => {
  const preset = PLANET_PRESETS.find((p) => p.planetType === type) ?? PLANET_PRESETS[0];
  return { ...preset.appearance, seed };
};

interface CustomPlanetSeed {
  id: string;
  name: string;
  x: number;
  z: number;
  faction: string;
  type: PlanetType;
  region?: GalaxyRegion;
  importance?: StarSystem['importance'];
  markerSize?: number;
  color?: string;
  details?: Partial<Planet>;
  siblings?: Array<{ name: string; type: PlanetType } & Partial<Planet>>;
}

function customSystem(seed: CustomPlanetSeed, index: number): StarSystem {
  const planet = (
    suffix: string,
    name: string,
    type: PlanetType,
    extra: Partial<Planet> = {},
  ): Planet => ({
    id: `${seed.id}-${suffix}`,
    systemId: seed.id,
    name,
    type,
    position: new THREE.Vector3(),
    radius: 1,
    faction: seed.faction,
    description: '',
    appearance: appearanceFor(type, 900 + index * 77 + suffix.length * 13),
    ...extra,
  });
  return {
    id: seed.id,
    name: seed.name,
    position: new THREE.Vector3(seed.x, 0, seed.z),
    faction: seed.faction,
    starType: 'white',
    importance: seed.importance ?? 'minor',
    description: seed.details?.description ?? '',
    region: seed.region ?? 'unknown_regions',
    isCustom: true,
    markerSize: seed.markerSize,
    customColor: seed.color,
    planets: [
      planet('prime', seed.name, seed.type, { customColor: seed.color, ...seed.details }),
      ...(seed.siblings ?? []).map(({ name, type, ...extra }, i) =>
        planet(`moon-${i + 1}`, name, type, extra),
      ),
    ],
  };
}

const CUSTOM_PLANETS: CustomPlanetSeed[] = [
  {
    id: 'custom-vhal',
    name: 'Vhal Terestai',
    x: -58,
    z: -34,
    faction: 'mandalorian_clans',
    type: 'volcanic',
    region: 'outer_rim',
    markerSize: 2.4,
    details: {
      climate: 'Scorching, ash storms',
      terrain: 'Obsidian plains, lava rivers, forge cities',
      nativeInhabitants: 'Mandalorian clans, Taung descendants',
      hyperlanes: ['Hydian Way', 'Mandalorian Road'],
      notable: ['The Ember Forge', 'Clan Ordo Hold', 'Beskar Deeps', 'Hall of the Fallen'],
      description:
        'The clans settled Vhal after the last crusade and turned its lava rivers into forges. Every campaign fleet that leaves the Outer Rim carries plating poured here, and every clan keeps a hall on the ridge above the Ember Forge.',
      factionControl: { mandalorian_clans: 72, sith_empire: 18, neutral: 10 },
    },
  },
  {
    id: 'custom-long',
    name: 'New Alderaanian Colony of Saint Ysara',
    x: 36,
    z: 22,
    faction: 'galactic_republic',
    type: 'ocean',
    region: 'core_worlds',
    markerSize: 1.6,
    details: {
      customType: 'Archipelago refuge world',
      climate: 'Warm, monsoon season',
      terrain: 'Island chains, coral shelves',
      nativeInhabitants: 'Alderaanian settlers',
      hyperlanes: ['Commenor Run'],
      description: 'A refuge founded by displaced Alderaanian houses. Its harbours feed the fleet.',
      factionControl: { galactic_republic: 100 },
    },
  },
  {
    id: 'custom-kaeshana',
    name: 'Kaeshana',
    x: 9,
    z: -5,
    faction: 'contested',
    type: 'city',
    region: 'core_worlds',
    importance: 'major',
    markerSize: 1.9,
    details: {
      description: 'Three governments claim the capital district.',
      climate: 'Temperate',
      factionControl: {
        contested: 34,
        galactic_republic: 31,
        sith_empire: 20,
        hutt_cartel: 9,
        neutral: 6,
      },
      notable: ['Senate Annex', 'Lower Markets'],
    },
    siblings: [
      {
        name: 'Kaeshana Minor',
        type: 'barren',
        description: 'A mined-out moon used for storage.',
      },
      { name: 'The Lantern', type: 'gas_giant', description: 'Tibanna gas, tightly controlled.' },
    ],
  },
  { id: 'custom-blank', name: 'Untitled Outpost', x: -66, z: 74, faction: 'neutral', type: 'ice' },
  {
    id: 'custom-ruin',
    name: 'Malachor Remnant',
    x: -104,
    z: -12,
    faction: 'sith_empire',
    type: 'destroyed',
    region: 'unknown_regions',
    details: {
      description: 'What the Mass Shadow Generator left behind.',
      factionControl: { sith_empire: 60, neutral: 40 },
    },
  },
  // A tight cluster in the Core, where labels have to compete for space.
  ...(
    [
      ['anaxes', 'Anaxes', 6, 5, 'galactic_republic', 'terrestrial'],
      ['kuat', 'Kuat', 11, 6, 'galactic_republic', 'jungle'],
      ['duro', 'Duro', 18, 5, 'galactic_republic', 'barren'],
      ['chandrila', 'Chandrila', -4, 7, 'galactic_republic', 'ocean'],
      ['brentaal', 'Brentaal IV', 2, -8, 'neutral', 'terrestrial'],
      ['rendili', 'Rendili', 13, -6, 'galactic_republic', 'city'],
      ['corulag', 'Corulag', 20, -4, 'contested', 'terrestrial'],
      ['metellos', 'Metellos', -7, -3, 'neutral', 'city'],
      ['ixtlar', 'Ixtlar', 5, 11, 'neutral', 'desert'],
      ['fresia', 'Fresia', 23, 3, 'galactic_republic', 'ocean'],
      ['nubia', 'Nubia', 16, 11, 'hutt_cartel', 'jungle'],
      ['skako', 'Skako', -9, 3, 'contested', 'gas_giant'],
    ] as const
  ).map(([id, name, x, z, faction, type]): CustomPlanetSeed => ({
    id: `custom-${id}`,
    name,
    x,
    z,
    faction,
    type,
    region: 'core_worlds',
    importance: 'outpost',
    markerSize: 1,
    details: { description: `${name} trades under the shadow of Coruscant.` },
  })),
];

const ship = (
  catalogId: string,
  name: string,
  shipClass: string,
  modelType: ShipModelType | null,
  quantity: number,
): FleetShipEntry => ({
  catalogId,
  name,
  shipClass,
  modelType,
  quantity,
  ...(modelType ? {} : { isCustomEntry: true }),
});

const REP_FRIGATE = (n: number) =>
  ship('republic-frigate', 'Republic Frigate', 'Frigate', 'republic', n);
const REP_VALOR = (n: number) =>
  ship('republic-valor', 'Valor-class Cruiser', 'Cruiser', 'valor', n);
const SITH_DREAD = (n: number) =>
  ship('sith-dreadnought', 'Sith Dreadnought', 'Dreadnought', 'sith', n);
const SITH_TERMINUS = (n: number) =>
  ship('sith-terminus', 'Terminus-class Destroyer', 'Destroyer', 'terminus', n);

function fleet(
  id: string,
  name: string,
  x: number,
  z: number,
  faction: string,
  modelType: ShipModelType,
  composition: FleetShipEntry[],
  extra: Partial<Fleet> = {},
): Fleet {
  return {
    id: `custom-fleet-${id}`,
    name,
    faction,
    modelType,
    position: new THREE.Vector3(x, 0, z),
    shipCount: composition.reduce((sum, e) => sum + e.quantity, 0) || 1,
    composition,
    isCustom: true,
    ...extra,
  };
}

const SAMPLE_FLEETS: Fleet[] = [
  fleet(
    'coruscant-guard',
    'Coruscant Home Guard',
    -4,
    -14,
    'galactic_republic',
    'valor',
    [
      REP_VALOR(24),
      REP_FRIGATE(61),
      ship('custom-eta', 'Eta Interceptors', 'Fighter Wing', null, 48),
    ],
    { commander: 'Grand Admiral Seline Dorne', flagship: 'Resolute Dawn', markerSize: 2.6 },
  ),
  fleet(
    'fourth',
    'Fourth Outer Rim Expeditionary Fleet',
    60,
    8,
    'galactic_republic',
    'republic',
    [REP_FRIGATE(32), REP_VALOR(6)],
    { commander: 'Captain Oren Tal' },
  ),
  fleet(
    'dread',
    'Dread Armada',
    -44,
    -8,
    'sith_empire',
    'sith',
    [
      SITH_DREAD(18),
      SITH_TERMINUS(140),
      ship('custom-fury', 'Fury Interceptors', 'Fighter Wing', null, 60),
    ],
    { commander: 'Darth Malgus', flagship: 'Ravager', markerSize: 3 },
  ),
  fleet('raid', 'Quesh Blockade', 52, -54, 'sith_empire', 'terminus', [SITH_TERMINUS(22)], {
    commander: 'Moff Dracen',
  }),
  fleet('ordo', 'Clan Ordo Vanguard', -70, -46, 'mandalorian_clans', 'terminus', [
    SITH_TERMINUS(9),
    ship('custom-kandosii', 'Kandosii Dreadnaughts', 'Dreadnought', null, 5),
  ]),
  fleet('smugglers', 'Free Traders', 72, -38, 'hutt_cartel', 'republic', [
    ship('custom-barge', 'Cargo Barges', 'Transport', null, 1),
  ]),
];

function cloneSystem(system: StarSystem): StarSystem {
  return {
    ...system,
    position: system.position.clone(),
    planets: system.planets.map((p) => ({ ...p, position: p.position.clone() })),
  };
}

const sample = (): Dataset => ({
  systems: [...starSystems.map(cloneSystem), ...CUSTOM_PLANETS.map(customSystem)],
  fleets: SAMPLE_FLEETS.map((f) => ({ ...f, position: f.position.clone() })),
  factions: [...BUILTIN_FACTIONS, MANDALORIANS],
  year: 180,
  accountName: 'Kira Vanto',
});

/** Realistic extremes: long and one-letter names, other scripts, missing facts, large counts. */
const worst = (): Dataset => {
  const base = sample();
  const longFaction: FactionConfig = {
    id: 'faction_long',
    label: 'Provisional Coalition of Independent Outer Rim Systems',
    markerColor: '#0000FF',
    barColor: '#0000FF',
    sortOrder: 6,
    isBuiltin: false,
  };
  const names = [
    'Ø',
    "Kad'ikla'Vencuyanir Mandoade",
    'Đặng Thị Ngọc Hân Station',
    '王秀英',
    'Aleksandra Wiśniewska-Kowalczyk Memorial Reach',
    'Benachrichtigungseinstellungen',
  ];
  const extra: CustomPlanetSeed[] = Array.from({ length: 90 }, (_, i) => {
    const angle = i * 2.399963;
    const radius = 14 + Math.sqrt(i) * 12;
    return {
      id: `custom-worst-${i}`,
      name: names[i] ?? `Survey Marker ${1000 + i}`,
      x: Math.cos(angle) * radius,
      z: Math.sin(angle) * radius,
      faction: i % 3 === 0 || i === 4 ? longFaction.id : BUILTIN_FACTIONS[i % 5].id,
      type: (['ice', 'desert', 'city', 'barren'] as const)[i % 4],
      markerSize: i === 4 ? 6 : i % 7 === 0 ? 0.5 : 1.2,
      details:
        i === 4
          ? {
              customType: 'Decommissioned orbital manufacturing habitat',
              climate:
                'Controlled in the upper rings, freezing below the ninth deck, unmeasured in the outer hull',
              terrain: 'Plating, Ducts, Shafts, Hangars, Gardens, Cisterns, Vaults, Ruins',
              notable: Array.from({ length: 24 }, (_, n) => `Docking spindle ${n + 1}, east arm`),
              hyperlanes: ['Perlemian Trade Route', 'Corellian Trade Spine', 'Rimma Trade Route'],
              description:
                'Survey teams have catalogued this habitat eleven times and agreed on nothing. '.repeat(
                  12,
                ),
              factionControl: {
                faction_long: 41,
                galactic_republic: 22,
                sith_empire: 17,
                hutt_cartel: 11,
                neutral: 5,
                contested: 3,
                mandalorian_clans: 1,
              },
            }
          : undefined,
    };
  });
  return {
    ...base,
    systems: [...base.systems, ...extra.map(customSystem)],
    fleets: [
      ...base.fleets,
      fleet(
        'worst',
        'Combined Joint Expeditionary Strike Group Nine-Hundred and Four',
        30,
        -30,
        longFaction.id,
        'sith',
        [
          SITH_DREAD(999),
          SITH_TERMINUS(12847),
          ...Array.from({ length: 14 }, (_, i) =>
            ship(`custom-w${i}`, `Reserve auxiliary squadron ${i + 1}`, 'Transport', null, 1),
          ),
        ],
        { commander: 'Acting Vice-Admiral Konstantin Oberhauser-Wettstein' },
      ),
      fleet('nobody', 'J', 20, 40, 'neutral', 'republic', []),
    ],
    factions: [...base.factions, longFaction],
    year: 12045,
    accountName: 'Christopher Alexander Montgomery III',
  };
};

const empty = (): Dataset => ({
  systems: [],
  fleets: [],
  factions: [...BUILTIN_FACTIONS],
  year: 180,
  accountName: 'Jo',
});

const BUILDERS: Record<DatasetId, () => Dataset> = { sample, worst, empty };

export const buildDataset = (id: DatasetId): Dataset => BUILDERS[id]();

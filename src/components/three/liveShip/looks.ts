/**
 * How each ship's engines and lamps look. Everything adjustable is here, so matching a
 * reference picture means editing numbers, not shaders. Lengths and widths are in
 * nozzle sizes, so a flame always fits its engine.
 */
type Colour = [number, number, number];

export interface FlameLook {
  core: Colour;
  body: Colour;
  edge: Colour;
  length: number;
  /** Radius at the nozzle lip, and how much it widens per radius travelled. */
  width: number;
  spread: number;
  /** 1 is a soft round jet. Higher fills the whole mouth evenly, right into the corners. */
  fill: number;
  /** 0 is a clean jet, 1 is a ragged fire. */
  turbulence: number;
  /** Strength and spacing of the bright knots in a supersonic jet. */
  knots: number;
  knotSpacing: number;
  coreWidth: number;
  coreLength: number;
  brightness: number;
  flicker: number;
  /** Brightness right at the nozzle, 0 to 1, for drives whose lit ring must stay visible. */
  mouth?: number;
}

export interface ShipLook {
  flame: FlameLook;
  beacon: Colour;
  marker: Colour;
  rhythm: Rhythm;
  /** How much the underside is lifted out of the dark. 0.1 unless given. */
  belly?: number;
  /** How far windows dim when they shrink below a pixel, 0 to 1. Stops sparkle far away. */
  calm?: number;
}

type Four = [number, number, number, number];

/** How a ship's lights behave over time, so no two classes blink alike. Seconds. */
export interface Rhythm {
  /** Shortest period, extra at random, rise and fall of one swell. */
  beacon: Four;
  /** Shortest period, extra at random, gap to a second flash (0 for none), fall. */
  strobe: Four;
  /** Shortest shift of a room, extra, share of rooms that stay as they are, drift. */
  rooms: Four;
  /** 0 is electric light, 1 is an open flame. */
  lantern: number;
}

const STEADY: Rhythm = {
  beacon: [2.9, 4.3, 0.16, 0.55],
  strobe: [5.3, 6.1, 0.24, 0.09],
  rooms: [38, 97, 0.9, 0.1],
  lantern: 0,
};

const CLEAN = {
  width: 0.8,
  spread: -0.02,
  fill: 1.25,
  turbulence: 0.35,
  knots: 0.35,
  knotSpacing: 1.3,
  coreWidth: 0.5,
  coreLength: 0.3,
  brightness: 1,
  flicker: 0.05,
} satisfies Partial<FlameLook>;

const REPUBLIC_LAMPS = {
  beacon: [1, 0.12, 0.06],
  marker: [1, 0.82, 0.55],
} satisfies Partial<ShipLook>;
const SITH_LAMPS = { beacon: [1, 0.06, 0.03], marker: [0.75, 0.86, 1] } satisfies Partial<ShipLook>;

const HAMMERHEAD: ShipLook = {
  ...REPUBLIC_LAMPS,
  // Slow, soft swells: an old hull with warm lamps.
  rhythm: {
    ...STEADY,
    beacon: [4.2, 1.8, 0.7, 1.1],
    strobe: [7.5, 3, 0, 0.16],
    rooms: [45, 80, 0.88, 0.08],
  },
  // Pale yellow discs and slots with a short, soft cream exhaust.
  flame: {
    ...CLEAN,
    core: [1, 0.97, 0.72],
    body: [0.95, 0.8, 0.36],
    edge: [0.55, 0.36, 0.1],
    length: 4.2,
    fill: 1.7,
    turbulence: 0.5,
    knots: 0,
    brightness: 0.9,
    flicker: 0.07,
  },
};

export const LOOKS: Record<string, ShipLook> = {
  // Slim yellow-orange jets with clear knots, like the strike fighters of the game.
  star_guard_fighter: {
    ...REPUBLIC_LAMPS,
    rhythm: { ...STEADY, strobe: [2.5, 1.1, 0.17, 0.06] },
    belly: 0.14,
    flame: {
      ...CLEAN,
      core: [1, 0.96, 0.72],
      body: [1, 0.56, 0.12],
      edge: [0.86, 0.2, 0.03],
      length: 4.4,
      knots: 0.5,
      spread: -0.05,
      brightness: 0.85,
    },
  },
  // Two thin red-orange needles.
  supremacy_fighter: {
    ...SITH_LAMPS,
    rhythm: { ...STEADY, strobe: [1.9, 1.4, 0, 0.09] },
    belly: 0.17,
    flame: {
      ...CLEAN,
      core: [1, 0.86, 0.5],
      body: [1, 0.3, 0.07],
      edge: [0.75, 0.06, 0.02],
      length: 4.8,
      knots: 0.4,
      spread: -0.06,
      brightness: 0.85,
    },
  },
  // One heavy, short fire round a dark hub.
  extinction_bomber: {
    ...SITH_LAMPS,
    rhythm: { ...STEADY, strobe: [3.4, 1.2, 0.34, 0.12] },
    belly: 0.17,
    flame: {
      ...CLEAN,
      core: [1, 0.86, 0.56],
      body: [1, 0.36, 0.09],
      edge: [0.62, 0.09, 0.03],
      length: 2.7,
      fill: 1.5,
      turbulence: 0.55,
      knots: 0.12,
      brightness: 0.8,
      mouth: 0.45,
    },
  },
  // An even blue disc with a short, calm exhaust.
  imperial_shuttle: {
    ...SITH_LAMPS,
    rhythm: { ...STEADY, beacon: [2.4, 0.6, 0.28, 0.44] },
    belly: 0.16,
    flame: {
      ...CLEAN,
      core: [0.72, 0.88, 1],
      body: [0.16, 0.42, 1],
      edge: [0.03, 0.12, 0.85],
      length: 2.8,
      fill: 1.8,
      knots: 0.1,
      brightness: 0.75,
    },
  },
  republic_frigate: HAMMERHEAD,
  thranta_corvette: {
    rhythm: {
      ...STEADY,
      beacon: [2.1, 1.1, 0.06, 0.22],
      strobe: [3.1, 1.7, 0.16, 0.05],
      rooms: [24, 50, 0.86, 0.12],
    },
    ...REPUBLIC_LAMPS,
    // Amber rings round dark centres. The gas only brightens once it is clear of the mouth.
    flame: {
      ...CLEAN,
      core: [1, 0.9, 0.62],
      body: [1, 0.64, 0.22],
      edge: [0.6, 0.27, 0.06],
      length: 4.4,
      fill: 1.4,
      knots: 0.25,
      mouth: 0.3,
    },
  },
  valor_cruiser: {
    rhythm: {
      ...STEADY,
      beacon: [5.5, 2.5, 1.2, 1.5],
      strobe: [8, 4, 0.3, 0.1],
      rooms: [80, 160, 0.95, 0.05],
    },
    ...REPUBLIC_LAMPS,
    // Warm yellow cores, amber rims and a short golden bloom.
    flame: {
      ...CLEAN,
      core: [1, 0.86, 0.46],
      body: [1, 0.5, 0.1],
      edge: [0.75, 0.2, 0.02],
      length: 3.9,
      spread: 0.03,
      turbulence: 0.6,
      knots: 0,
      flicker: 0.08,
    },
  },
  sith_dreadnought: {
    rhythm: STEADY,
    ...SITH_LAMPS,
    // White with a pale blue falloff, filling the triangular mouths.
    flame: {
      ...CLEAN,
      core: [0.94, 0.98, 1],
      body: [0.34, 0.62, 1],
      edge: [0.07, 0.22, 0.75],
      length: 3.6,
      width: 0.92,
      fill: 2,
      coreWidth: 0.62,
      coreLength: 0.2,
      brightness: 0.62,
      knots: 0.15,
    },
  },
  terminus_destroyer: {
    calm: 0.85,
    rhythm: {
      ...STEADY,
      beacon: [6, 5, 0.04, 0.14],
      strobe: [9, 8, 0, 0.05],
      rooms: [60, 140, 0.93, 0.06],
    },
    ...SITH_LAMPS,
    // Bright white centres with short, tight blue halos.
    flame: {
      ...CLEAN,
      core: [0.95, 0.98, 1],
      body: [0.26, 0.56, 1],
      edge: [0.05, 0.18, 0.85],
      length: 3.9,
      coreWidth: 0.55,
      knots: 0.6,
    },
  },
  interdictor_cruiser: {
    belly: 0.142,
    rhythm: {
      ...STEADY,
      beacon: [7, 3, 2.2, 2.6],
      strobe: [12, 9, 0, 0.3],
      rooms: [90, 150, 0.94, 0.14],
    },
    ...SITH_LAMPS,
    // Almost white discs with a compact cool halo.
    flame: {
      ...CLEAN,
      core: [1, 1, 1],
      body: [0.62, 0.78, 0.95],
      edge: [0.14, 0.24, 0.45],
      length: 3.2,
      fill: 1.9,
      coreWidth: 0.7,
      knots: 0,
    },
  },
  hutt_cartel_cruiser: {
    belly: 0.165,
    rhythm: {
      ...STEADY,
      beacon: [3.4, 5.2, 0.9, 0.7],
      strobe: [8, 9, 0, 0.4],
      rooms: [18, 60, 0.8, 0.16],
      lantern: 1,
    },
    beacon: [1, 0.42, 0.05],
    marker: [1, 0.7, 0.3],
    // A rich, rolling green-gold fire.
    flame: {
      ...CLEAN,
      core: [1, 0.96, 0.62],
      body: [0.74, 0.76, 0.15],
      edge: [0.18, 0.46, 0.07],
      length: 4.6,
      spread: 0.09,
      turbulence: 0.85,
      knots: 0,
      flicker: 0.13,
    },
  },
};

export const lookFor = (ship: string): ShipLook => LOOKS[ship] ?? HAMMERHEAD;

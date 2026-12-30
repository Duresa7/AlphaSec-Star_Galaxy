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
}

export interface ShipLook {
  flame: FlameLook;
  beacon: Colour;
  marker: Colour;
}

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
  republic_frigate: HAMMERHEAD,
  thranta_corvette: {
    ...REPUBLIC_LAMPS,
    // Cream rings round dark centres, running to yellow-white as the gas closes up.
    flame: {
      ...CLEAN,
      core: [1, 0.96, 0.8],
      body: [1, 0.76, 0.36],
      edge: [0.6, 0.3, 0.08],
      length: 4.4,
      fill: 1.4,
      knots: 0.25,
    },
  },
  valor_cruiser: {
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
    beacon: [1, 0.42, 0.05],
    marker: [1, 0.7, 0.3],
    // Amber fire with a soft green-gold edge.
    flame: {
      ...CLEAN,
      core: [1, 0.9, 0.55],
      body: [0.9, 0.6, 0.12],
      edge: [0.34, 0.42, 0.06],
      length: 4.4,
      spread: 0.08,
      turbulence: 0.8,
      knots: 0,
      flicker: 0.14,
    },
  },
};

export const lookFor = (ship: string): ShipLook => LOOKS[ship] ?? HAMMERHEAD;

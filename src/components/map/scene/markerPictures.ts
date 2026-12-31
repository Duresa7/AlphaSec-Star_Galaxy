import * as THREE from 'three';
import { planetSurface } from '@/config/planetPresets';
import { shipOfModel, type ShipCatalogEntry } from '@/data/shipCatalog';
import type { Fleet, Planet, PlanetAppearance } from '@/types';
import { getPlanetModelPath, hasPlanetModel, planetIdsWithModel } from '@/utils/planetModels';
import { paintedRadius } from './mapView';
import { BAND } from './markerShapes';

/**
 * Close by, a marker shows the planet or the lead ship itself, as a picture. At that size nobody
 * can tell it from the model, which would take a hundred times the memory.
 */

/**
 * From where the pictures are taken, and how far they reach from the middle, for something with a
 * radius of one.
 */
export const MARKER_VIEW = {
  /** As a planet looks to whoever arrives at it. */
  planet: { eye: [10, 10, 20], reach: 1.2 },
  /** From above and a little from behind, so that its engines can be seen. */
  ship: { eye: [0, 1.5, 1], reach: 1.2 },
} as const;
/** The rings of a drawn planet reach further. */
const RINGED_REACH = 2;

export type MarkerPicture = { key: string; reach: number } & (
  | { from: 'file'; url: string }
  /** A planet someone designed, or one without a model. It is photographed here, once. */
  | { from: 'design'; appearance: PlanetAppearance }
);

const planetFile = (planetId: string) =>
  getPlanetModelPath(planetId)
    .replace('/planets/', '/planets/markers/v1/')
    .replace('.glb', '.webp');

/** Seen from above. The pictures for lists, from the side, are in the folder next to it. */
export const shipFile = (ship: ShipCatalogEntry) => ship.still.replace('/stills/', '/markers/');

/** What `scripts/ships/markers.mjs` takes pictures of, besides the ships. */
export const picturedPlanets = planetIdsWithModel.map((id) => ({ id, picture: planetFile(id) }));

const file = (url: string, reach: number): MarkerPicture => ({
  from: 'file',
  key: url,
  url,
  reach,
});

export function planetPicture(planet: Planet): MarkerPicture {
  if (hasPlanetModel(planet.id)) return file(planetFile(planet.id), MARKER_VIEW.planet.reach);
  const appearance = planetSurface(planet);
  const ringed = appearance.rings > 0 && appearance.renderStyle !== 'holo';
  return {
    from: 'design',
    key: JSON.stringify(appearance),
    appearance,
    reach: ringed ? RINGED_REACH : MARKER_VIEW.planet.reach,
  };
}

/** The lead ship that is also seen when the fleet is opened. */
export const fleetPicture = ({ modelType }: Pick<Fleet, 'modelType'>): MarkerPicture =>
  file(shipFile(shipOfModel(modelType)), MARKER_VIEW.ship.reach);

/* ── How large, and when ─────────────────────────────────── */

/** Sizes are thought of on a screen this high, so that every screen shows the same map. */
const SCREEN = 900;
/** Up to here a marker grows along with the map. Beyond it, slower and slower. */
const GROWS_FREELY = 20;
const mostOf = (size: number) => 34 + size * 7;

/** The size a marker is drawn at, given the size it would have if it were painted on the map. */
export function drawnRadius(painted: number, size: number, screen: number) {
  const unit = screen / SCREEN;
  const r = painted / unit;
  if (r <= GROWS_FREELY) return painted;
  const room = mostOf(size) - GROWS_FREELY;
  return unit * (GROWS_FREELY + room * (1 - Math.exp((GROWS_FREELY - r) / room)));
}

export type MarkerKind = 'system' | 'fleet';

/** Close by, a fleet is at least as large as most planets, however small its marker is from afar. */
const FLEET_CLOSE_BY = 1.25;
/** From where to where it grows to that. */
const GROWS = { from: 95, to: 55 };

/** How much of being close by there is at some height, from nothing to one. */
export const closeness = (height: number) =>
  THREE.MathUtils.smoothstep(GROWS.from - height, 0, GROWS.from - GROWS.to);

/** The size a marker counts as at some height. */
export const sizeAt = (kind: MarkerKind, size: number, height: number) =>
  kind === 'system' ? size : size + Math.max(0, FLEET_CLOSE_BY - size) * closeness(height);

/**
 * How large something has to be painted before there is anything to see of it. Below that a plain
 * sign says more. Small ones never get large, so for them a little less has to do.
 */
const worthIt = (size: number) => (size < 1 ? 8.5 : 12);
/** However large, everything is a sign while the whole galaxy is in sight. */
const HIGHEST = 125;
/** The gap keeps it from flickering for whoever stops right there. */
const LINGER = 1.1;
/** Pictures are asked for this much earlier, so that they are there when they are needed. */
const EARLY = 1.4;

/** Sizes that are about the same count as one, or neighbours would turn one after the other. */
const roughly = (size: number) => 2 ** Math.round(Math.log2(size));

const turnsAt = (kind: MarkerKind, own: number) => {
  const size = roughly(sizeAt(kind, own, 0));
  // The same sum gives the pixels at some height, and the height for so many pixels.
  return Math.min(HIGHEST, paintedRadius(size, worthIt(size), SCREEN));
};

/**
 * Whether a marker shows the real thing, by how high the camera is above the map. Wherever they
 * are in the picture, markers of about one size turn together.
 */
export const showsReal = (kind: MarkerKind, size: number, height: number, already: boolean) =>
  height <= turnsAt(kind, size) * (already ? LINGER : 1);

/** Whether it is about to. */
export const soonReal = (kind: MarkerKind, size: number, height: number) =>
  height <= Math.min(HIGHEST * LINGER, turnsAt(kind, size) * EARLY);

/** Pixels of a band in the colour of its side: always enough to see, and never a slab. */
const WIDTH = { least: 3.5, most: 7, share: 0.26 };

const LEAST_ROOM = 0.5;

/** The radius left inside the band around a planet, for a sign with a radius of one. */
export function insideBand(drawn: number, screen: number) {
  const r = (drawn * SCREEN) / screen;
  const width = Math.min(WIDTH.most, Math.max(WIDTH.least, r * WIDTH.share));
  // From afar a sign is hardly wider than its band.
  return Math.max(LEAST_ROOM, 1 + BAND - width / r);
}

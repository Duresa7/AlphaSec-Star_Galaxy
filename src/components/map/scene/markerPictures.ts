import { planetSurface } from '@/config/planetPresets';
import { shipOfModel, type ShipCatalogEntry } from '@/data/shipCatalog';
import type { Fleet, Planet, PlanetAppearance } from '@/types';
import { getPlanetModelPath, hasPlanetModel, planetIdsWithModel } from '@/utils/planetModels';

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
  /** The sign of its class, for a ship nobody has built a model of. */
  | { from: 'sign'; shipClass: string }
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

export function fleetPicture({
  composition = [],
  modelType,
}: Pick<Fleet, 'composition' | 'modelType'>): MarkerPicture {
  const { reach } = MARKER_VIEW.ship;
  const modelled = !composition.length || composition.some((entry) => entry.modelType);
  if (modelled) return file(shipFile(shipOfModel(modelType)), reach);
  const most = composition.reduce((a, b) => ((b.quantity || 0) > (a.quantity || 0) ? b : a));
  return { from: 'sign', key: `sign ${most.shipClass}`, shipClass: most.shipClass, reach };
}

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

/** How high above the map everything turns into the real thing, and into a sign again. */
const TURNS = { real: 125, sign: 137 };

/**
 * Whether markers show the real thing: not over the whole galaxy, but always close by. All of them
 * turn together, wherever they are and whatever their size, so the map never looks half done. The
 * gap keeps it from flickering for whoever stops right there.
 */
export const showsReal = (height: number, already: boolean) =>
  height <= (already ? TURNS.sign : TURNS.real);

import { shipCatalog, type ShipCatalogEntry } from '@/data/shipCatalog';
import type { FleetShipEntry, ShipModelType } from '@/types';
import { clamp } from '@/utils/math';

const isCounted = (entry: FleetShipEntry) => Number.isFinite(entry?.quantity);

/** Every time someone adds a ship of their own it gets another ID, but it is still that ship. */
export function shipKey({ catalogId, name, shipClass, isCustomEntry }: FleetShipEntry) {
  const ship = isCustomEntry ? normalizeCustomShipName(name) : [catalogId, name];
  return JSON.stringify([ship, shipClass, Boolean(isCustomEntry)]);
}

/** Everything about a list of ships that someone can change. Its order says nothing. */
export const fitting = (entries: FleetShipEntry[] = []) =>
  entries.map((entry) => JSON.stringify([shipKey(entry), entry.quantity])).sort();

const isSameShip = (a: FleetShipEntry, b: FleetShipEntry) => shipKey(a) === shipKey(b);

const counted = (entries: FleetShipEntry[]) =>
  entries.reduce((total, entry) => total + (isCounted(entry) ? entry.quantity : 0), 0);

// Older rows have a count but no manifest, or a manifest with a ship nobody counted. Never infer
// zero just from loading one, nor less than the ships it names.
export function shipTotal(entries: FleetShipEntry[] | undefined, fallback: number) {
  if (!entries?.length) return fallback;
  return entries.every(isCounted) ? counted(entries) : Math.max(fallback, counted(entries));
}

/** The total of a fleet whose list of ships changed. The uncounted ones stay part of it. */
export function shipTotalAfter(
  total: number,
  before: FleetShipEntry[] = [],
  after: FleetShipEntry[] = [],
) {
  if (!after.length) return before.length ? 0 : total;
  // A ship that has a number now, and none before, was in the total all along.
  const unknown = before.filter(
    (entry) => !isCounted(entry) && !after.some((e) => isSameShip(e, entry) && !isCounted(e)),
  );
  const known = after.filter(
    (entry) => isCounted(entry) && unknown.some((e) => isSameShip(e, entry)),
  );
  return shipTotal(after, total + counted(after) - counted(before) - counted(known));
}

export const CUSTOM_SHIP_QUANTITY_MIN = 1;
export const CUSTOM_SHIP_QUANTITY_MAX = 999;

export function normalizeCustomShipName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function clampCustomShipQuantity(value: number): number {
  if (!Number.isFinite(value)) return CUSTOM_SHIP_QUANTITY_MIN;
  return Math.min(CUSTOM_SHIP_QUANTITY_MAX, Math.max(CUSTOM_SHIP_QUANTITY_MIN, Math.round(value)));
}

interface AddOrIncrementCustomShipEntryParams {
  name: string;
  shipClass: string;
  quantityToAdd: number;
}

/**
 * Adds to the entry that has this ship already. One without a number stays as it is and the new
 * ships go beside it, because nobody knows how many it would come to.
 */
export function addOrIncrementCustomShipEntry(
  entries: FleetShipEntry[],
  { name, shipClass, quantityToAdd }: AddOrIncrementCustomShipEntryParams,
): FleetShipEntry[] {
  const normalizedName = normalizeCustomShipName(name);
  if (!normalizedName) return entries;

  const displayName = name.trim().replace(/\s+/g, ' ');
  const incrementBy = clampCustomShipQuantity(quantityToAdd);
  const existingIndex = entries.findIndex(
    (entry) =>
      entry.isCustomEntry &&
      isCounted(entry) &&
      entry.shipClass === shipClass &&
      normalizeCustomShipName(entry.name) === normalizedName,
  );

  if (existingIndex >= 0) {
    return entries.map((entry, index) =>
      index === existingIndex ? { ...entry, quantity: entry.quantity + incrementBy } : entry,
    );
  }

  const catalogId = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return [
    ...entries,
    {
      catalogId,
      name: displayName,
      shipClass,
      modelType: null,
      quantity: incrementBy,
      isCustomEntry: true,
    },
  ];
}

export function addCatalogShip(
  entries: FleetShipEntry[],
  ship: ShipCatalogEntry,
  quantity = 1,
): FleetShipEntry[] {
  // An older list can hold the same ship twice. Only one of them grows.
  const at = entries.findIndex((entry) => entry.catalogId === ship.id && isCounted(entry));
  if (at >= 0) {
    return entries.map((entry, i) =>
      i === at ? { ...entry, quantity: entry.quantity + quantity } : entry,
    );
  }
  const { id, name, shipClass, modelType } = ship;
  return [...entries, { catalogId: id, name, shipClass, modelType, quantity }];
}

/**
 * A list with the ships it shares with the known one as they are there, but for their number. A
 * ship that was taken out and added again would lose its ID and whatever else is kept with it.
 */
export function recognizeShips(entries: FleetShipEntry[], known: FleetShipEntry[] = []) {
  const kept = (entry: FleetShipEntry) => JSON.stringify({ ...entry, quantity: undefined });
  const here = new Set(entries.map(kept));
  const missing = known.filter((entry) => !here.has(kept(entry)));
  return entries.map((entry) => {
    if (known.some((other) => kept(other) === kept(entry))) return entry;
    const at = missing.findIndex((other) => isSameShip(other, entry));
    return at < 0 ? entry : { ...missing.splice(at, 1)[0], quantity: entry.quantity };
  });
}

/** Something done to a list of ships. It is handed over as such, because the list can move on. */
export type ShipsChange = (ships: FleetShipEntry[]) => FleetShipEntry[];

/**
 * Gives one ship another number, or takes it out with null. Every other entry stays as it is. The
 * ship is found again in whatever the list is by then: by what it is, and as an old list can hold
 * it twice, by its turn in the list it was `seen` in.
 */
export function countShip(
  seen: FleetShipEntry[],
  ship: FleetShipEntry,
  quantity: number | null,
): ShipsChange {
  const turn = seen.filter((entry) => isSameShip(entry, ship)).indexOf(ship);
  return (ships) => {
    const found = ships.filter((entry) => isSameShip(entry, ship))[turn];
    if (quantity === null) return ships.filter((entry) => entry !== found);
    if (!found) return [...ships, { ...ship, quantity }];
    return ships.map((entry) => (entry === found ? { ...entry, quantity } : entry));
  };
}

/** What leads a fleet whose ships have no model of their own. Everyone else flies Republic ships. */
const FACTION_SHIP: Partial<Record<string, ShipModelType>> = {
  sith_empire: 'sith',
  hutt_cartel: 'hutt',
};

/**
 * Which model leads the fleet: the ship there are most of, as long as it has a model we know. Any
 * capital ship goes before fighters and shuttles, however many of those there are.
 */
export function leadModel(entries: FleetShipEntry[], faction: string): ShipModelType {
  const isSmall = ({ modelType }: FleetShipEntry) =>
    shipCatalog.some((ship) => ship.modelType === modelType && ship.small);
  const ships = entries.filter((entry) => !entry.isCustomEntry);
  const capital = ships.filter((entry) => !isSmall(entry));
  let lead: FleetShipEntry | null = null;
  for (const entry of capital.length ? capital : ships) {
    if (!lead || (entry.quantity || 0) > (lead.quantity || 0)) lead = entry;
  }
  const known = shipCatalog.find((ship) => ship.modelType === lead?.modelType);
  return known?.modelType ?? FACTION_SHIP[faction] ?? 'republic';
}

/** How many ships fly behind the lead ship when a fleet is seen up close. */
export const MOST_ESCORTS = 5;

/** The models to show around the lead ship, a few of each kind. */
export function escortModels(entries: FleetShipEntry[], lead: ShipModelType): ShipModelType[] {
  const models = entries.flatMap((entry) =>
    // One stands in for a number that is not known.
    Array<ShipModelType>(clamp(Math.ceil(entry.quantity ?? 1) || 0, 0, 3)).fill(
      entry.modelType ?? lead,
    ),
  );
  const own = models.indexOf(lead);
  return (own < 0 ? models : models.filter((_, i) => i !== own)).slice(0, MOST_ESCORTS);
}

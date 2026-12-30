import { shipCatalog, type ShipCatalogEntry } from '@/data/shipCatalog';
import type { FleetShipEntry, ShipModelType } from '@/types';
import { clamp } from '@/utils/math';

const uncounted = (entries: FleetShipEntry[]) =>
  entries.filter((entry) => !Number.isFinite(entry?.quantity)).length;

const counted = (entries: FleetShipEntry[]) =>
  entries.reduce(
    (total, entry) => total + (Number.isFinite(entry?.quantity) ? entry.quantity : 0),
    0,
  );

// Older rows have a count but no manifest, or a manifest with a ship nobody counted. Never infer
// zero just from loading one, nor less than the ships it names.
export function shipTotal(entries: FleetShipEntry[] | undefined, fallback: number) {
  if (!entries?.length) return fallback;
  return uncounted(entries) ? Math.max(fallback, counted(entries)) : counted(entries);
}

/** The total of a fleet whose list of ships changed. The uncounted ones stay part of it. */
export function shipTotalAfter(
  total: number,
  before: FleetShipEntry[] = [],
  after: FleetShipEntry[] = [],
) {
  if (!after.length) return before.length ? 0 : total;
  // A ship that has a number now was in the total all along.
  const added = uncounted(after) < uncounted(before) ? 0 : counted(after) - counted(before);
  return shipTotal(after, total + added);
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
      entry.shipClass === shipClass &&
      normalizeCustomShipName(entry.name) === normalizedName,
  );

  if (existingIndex >= 0) {
    return entries.map((entry, index) =>
      index === existingIndex ? { ...entry, quantity: (entry.quantity || 0) + incrementBy } : entry,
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
  const at = entries.findIndex((entry) => entry.catalogId === ship.id);
  if (at >= 0) {
    return entries.map((entry, i) =>
      i === at ? { ...entry, quantity: (entry.quantity || 0) + quantity } : entry,
    );
  }
  const { id, name, shipClass, modelType } = ship;
  return [...entries, { catalogId: id, name, shipClass, modelType, quantity }];
}

/** Puts something else in the place of one entry, or nothing. Every other entry stays as it is. */
export const replaceShip = (
  entries: FleetShipEntry[],
  entry: FleetShipEntry,
  next: FleetShipEntry | null,
) => entries.flatMap((e) => (e === entry ? (next ?? []) : e));

/** What leads a fleet whose ships have no model of their own. Everyone else flies Republic ships. */
const FACTION_SHIP: Partial<Record<string, ShipModelType>> = {
  sith_empire: 'sith',
  hutt_cartel: 'hutt',
};

/** Which model leads the fleet: the ship there are most of, as long as it has a model we know. */
export function leadModel(entries: FleetShipEntry[], faction: string): ShipModelType {
  let lead: FleetShipEntry | null = null;
  for (const entry of entries) {
    if (!entry.isCustomEntry && (!lead || (entry.quantity || 0) > (lead.quantity || 0))) {
      lead = entry;
    }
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

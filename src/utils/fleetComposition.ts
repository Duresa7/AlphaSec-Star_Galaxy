import type { ShipCatalogEntry } from '@/data/shipCatalog';
import type { FleetShipEntry, ShipModelType } from '@/types';

// Older rows have a count but no manifest. Never infer zero just from loading one.
export function shipTotal(entries: FleetShipEntry[] | undefined, fallback: number) {
  if (!entries?.length || !entries.every((entry) => Number.isFinite(entry?.quantity)))
    return fallback;
  return entries.reduce((total, entry) => total + entry.quantity, 0);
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
  if (entries.some((entry) => entry.catalogId === ship.id)) {
    return entries.map((entry) =>
      entry.catalogId === ship.id ? { ...entry, quantity: (entry.quantity || 0) + quantity } : entry,
    );
  }
  const { id, name, shipClass, modelType } = ship;
  return [...entries, { catalogId: id, name, shipClass, modelType, quantity }];
}

/** Which model leads the fleet: the ship there are most of, as long as it has a model. */
export function leadModel(entries: FleetShipEntry[], faction: string): ShipModelType {
  let lead: FleetShipEntry | null = null;
  for (const entry of entries) {
    if (!entry.isCustomEntry && (!lead || entry.quantity > lead.quantity)) lead = entry;
  }
  return lead?.modelType ?? (faction === 'sith_empire' ? 'sith' : 'republic');
}

/** The models to show around the lead ship, a few of each kind. */
export function escortModels(entries: FleetShipEntry[], lead: ShipModelType): ShipModelType[] {
  const models = entries.flatMap((entry) =>
    Array<ShipModelType>(Math.min(entry.quantity, 3)).fill(entry.modelType ?? lead),
  );
  const own = models.indexOf(lead);
  return own < 0 ? models : models.filter((_, i) => i !== own);
}

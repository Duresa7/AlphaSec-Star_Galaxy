import { useMemo } from 'react';
import type { Fleet, ShipModelType } from '@/types';
import { shipCatalog, shipName } from '@/data/shipCatalog';
import { escortModels, MOST_ESCORTS } from '@/utils/fleetComposition';

export interface RosterEntry {
  key: string;
  name: string;
  shipClass: string;
  quantity: number;
  /** The kind of ship that stands for it in the picture, or null when none does. */
  type: ShipModelType | null;
  /** Why there is nothing to point at. */
  absent: string | null;
  still: string | null;
  leads: boolean;
}

/** Every line of a fleet's list of ships, and which of them can be seen flying beside it. */
export function rosterOf({
  composition = [],
  modelType,
}: Pick<Fleet, 'composition' | 'modelType'>) {
  const flying = new Set([modelType, ...escortModels(composition, modelType)]);
  let led = false;
  return composition.map((entry, i): RosterEntry => {
    const ship = shipCatalog.find((s) => s.id === entry.catalogId);
    const model = entry.modelType ?? ship?.modelType ?? null;
    const leads = !led && model === modelType;
    led ||= leads;
    return {
      key: `${i} ${entry.catalogId}`,
      name: entry.name || ship?.name || 'Unnamed ship',
      shipClass: entry.shipClass,
      quantity: entry.quantity,
      type: model && flying.has(model) ? model : null,
      absent: !model
        ? 'Has no 3D model to show'
        : flying.has(model)
          ? null
          : `Not among the ${MOST_ESCORTS + 1} ships shown`,
      still: ship?.still ?? null,
      leads,
    };
  });
}

export const useRoster = (fleet: Fleet) =>
  useMemo(
    () => rosterOf(fleet),
    // Nothing else of a fleet is in it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fleet.composition, fleet.modelType],
  );

/** A number of ships. Older lists can hold one nobody counted. */
export const numberOf = (quantity: number) =>
  Number.isFinite(quantity) ? quantity.toLocaleString('en-US') : 'Unknown';

/** What a kind of ship in the picture is called: the name in this fleet's own list if it has one. */
export function shipLabel(fleet: Pick<Fleet, 'composition' | 'modelType'>, type: string) {
  const entry = rosterOf(fleet).find((e) => e.type === type);
  const name = entry?.name ?? shipName(type as ShipModelType);
  return entry && Number.isFinite(entry.quantity) ? `${numberOf(entry.quantity)} × ${name}` : name;
}

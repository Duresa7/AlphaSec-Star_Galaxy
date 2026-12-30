import type { Planet } from '@/types';
import { clamp } from '@/utils/math';

interface NormalizeFactionControlParams {
  current: Partial<Record<string, number>>;
  editedFaction: string;
  editedValue: number;
  /** Settles ties. A faction it does not mention still keeps its share. */
  factionOrder: string[];
}

/** The least a faction can hold. Only removing it takes it off a planet. */
export const SMALLEST_SHARE = 1;

/** Who holds a planet and how much, largest first. Whoever controls it holds all when nobody is listed. */
export function sharesOf(
  planet: Pick<Planet, 'faction' | 'factionControl'>,
): Array<[id: string, share: number]> {
  const listed = Object.entries(planet.factionControl ?? {})
    .map(([id, share]): [string, number] => [id, Number(share)])
    .filter(([, share]) => Number.isFinite(share) && share > 0)
    .sort((a, b) => b[1] - a[1]);
  return listed.length ? listed : [[planet.faction, 100]];
}

/** The most one holder can have while everybody else keeps something. */
export const largestShare = (holders: number) => 100 - (holders - 1) * SMALLEST_SHARE;

export function normalizeFactionControl({
  current,
  editedFaction,
  editedValue,
  factionOrder,
}: NormalizeFactionControlParams): Partial<Record<string, number>> {
  const order = [...new Set([...factionOrder, ...Object.keys(current)])];
  const activeOtherFactions = order.filter(
    (faction) => faction !== editedFaction && (current[faction] ?? 0) > 0,
  );
  const asked = clamp(Math.round(editedValue), 0, 100);
  // A full hundred is an explicit way to say that nobody else has any.
  const clampedEditedValue =
    asked === 100 ? asked : Math.min(asked, 100 - activeOtherFactions.length * SMALLEST_SHARE);

  if (activeOtherFactions.length === 0) {
    return { [editedFaction]: 100 };
  }

  const remaining = 100 - clampedEditedValue;
  if (remaining <= 0) {
    return { [editedFaction]: 100 };
  }

  const totalOtherWeight = activeOtherFactions.reduce(
    (sum, faction) => sum + (current[faction] ?? 0),
    0,
  );
  if (totalOtherWeight <= 0) {
    return { [editedFaction]: 100 };
  }

  const baseAllocations = new Map<string, number>();
  const fractionalParts = new Map<string, number>();
  let assigned = 0;

  for (const faction of activeOtherFactions) {
    const rawAllocation = ((current[faction] ?? 0) / totalOtherWeight) * remaining;
    const baseAllocation = Math.floor(rawAllocation);
    baseAllocations.set(faction, baseAllocation);
    fractionalParts.set(faction, rawAllocation - baseAllocation);
    assigned += baseAllocation;
  }

  let remainder = remaining - assigned;
  const remainderPriority = [...activeOtherFactions].sort((left, right) => {
    const fractionalDiff = (fractionalParts.get(right) ?? 0) - (fractionalParts.get(left) ?? 0);
    if (fractionalDiff !== 0) return fractionalDiff;
    return order.indexOf(left) - order.indexOf(right);
  });

  for (let i = 0; i < remainderPriority.length && remainder > 0; i += 1) {
    const faction = remainderPriority[i];
    baseAllocations.set(faction, (baseAllocations.get(faction) ?? 0) + 1);
    remainder -= 1;
  }

  for (const faction of activeOtherFactions) {
    if ((baseAllocations.get(faction) ?? 0) >= SMALLEST_SHARE) continue;
    const [largest, share] = [...baseAllocations].reduce((a, b) => (b[1] > a[1] ? b : a));
    baseAllocations.set(largest, share - SMALLEST_SHARE);
    baseAllocations.set(faction, SMALLEST_SHARE);
  }

  const normalized: Partial<Record<string, number>> = { [editedFaction]: clampedEditedValue };
  for (const faction of activeOtherFactions) {
    normalized[faction] = baseAllocations.get(faction) ?? 0;
  }

  return normalized;
}

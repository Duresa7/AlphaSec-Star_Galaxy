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

/**
 * Shares a planet out again after one share changed, where none takes that faction off it. Nobody
 * else drops off: the change stops where the others still have a little. The planet goes to whoever
 * now holds the most, unless whoever controls it holds no share of it, as when it is contested.
 * Then only an admin's own choice changes that.
 */
export function shareOut<T extends Pick<Planet, 'faction' | 'factionControl'>>(
  planet: T,
  editedFaction: string,
  value: number,
  factionOrder: string[],
): T {
  const current = Object.fromEntries(sharesOf(planet));
  const others = Object.keys(current).filter((id) => id !== editedFaction).length;
  const most = largestShare(others + 1);
  // The last holder stays, and there is no room for more than a hundred.
  if ((value <= 0 && !others) || most < SMALLEST_SHARE) return planet;
  const editedValue = Math.min(value, most);
  const next = normalizeFactionControl({ current, editedFaction, editedValue, factionOrder });
  const shares = Object.entries(next).filter((e): e is [string, number] => Boolean(e[1]));
  const factionControl = Object.fromEntries(shares);
  let { faction } = planet;
  if (faction in current) {
    // On a tie the planet stays with whoever has it.
    for (const [id, share] of shares) {
      if (share > (factionControl[faction] ?? 0)) faction = id;
    }
  }
  return { ...planet, faction, factionControl };
}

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

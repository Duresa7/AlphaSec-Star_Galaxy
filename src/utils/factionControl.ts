import type { Planet } from '@/types';
import { clamp } from '@/utils/math';

interface NormalizeFactionControlParams {
  current: Partial<Record<string, number>>;
  editedFaction: string;
  editedValue: number;
  /** Settles ties. A faction it does not mention still keeps its share. */
  factionOrder: string[];
}

type Shares = Record<string, number>;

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
 * Who controls a planet once its shares changed: the one faction that holds more than every other.
 * It stays as it is on a tie for the most, and while whoever controls it holds no share, as when it
 * is contested. Then only an admin's own choice changes that. The database goes by the same rule
 * when it deletes a faction, in `app_private.controller_of`.
 */
function controllerOf(planet: Pick<Planet, 'faction' | 'factionControl'>, shares: Shares): string {
  const { faction } = planet;
  // Someone taken off the planet just now had a share, and lost control with it.
  const held = faction in shares || sharesOf(planet).some(([id]) => id === faction);
  if (!held) return faction;
  const most = Math.max(...Object.values(shares));
  const first = Object.keys(shares).filter((id) => shares[id] === most);
  return first.length === 1 ? first[0] : faction;
}

/**
 * Shares a planet out again after one share changed, where none takes that faction off it. Nobody
 * else drops off: the change stops where the others still have a little.
 */
export function shareOut<T extends Pick<Planet, 'faction' | 'factionControl'>>(
  planet: T,
  editedFaction: string,
  value: number,
  factionOrder: string[],
): T {
  const current: Shares = Object.fromEntries(sharesOf(planet));
  const others = Object.keys(current).filter((id) => id !== editedFaction).length;
  const most = largestShare(others + 1);
  // The last holder stays, and someone without a share has none to lose.
  if (value <= 0 && (!others || !(editedFaction in current))) return planet;
  if (most < SMALLEST_SHARE || (value <= 0 && others > 100)) {
    // An old planet can have more holders than there is room for. They can only become fewer.
    if (value > 0) return planet;
    delete current[editedFaction];
    return { ...planet, faction: controllerOf(planet, current), factionControl: current };
  }
  const editedValue = Math.min(value, most);
  const next = normalizeFactionControl({ current, editedFaction, editedValue, factionOrder });
  const shares = Object.entries(next).filter((e): e is [string, number] => Boolean(e[1]));
  const factionControl = Object.fromEntries(shares);
  if (shares.length === others + 1 && shares.every(([id, share]) => current[id] === share)) {
    return planet;
  }
  return { ...planet, faction: controllerOf(planet, factionControl), factionControl };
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

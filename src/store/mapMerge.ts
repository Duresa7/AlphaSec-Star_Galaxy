import type { Fleet, FleetShipEntry, Planet, StarSystem } from '@/types';
import { shipTotal, shipTotalAfter } from '@/utils/fleetComposition';

/*
 * Someone's unsaved work on top of a newer shared version. Whatever they changed since the version
 * they began with wins, one value, ship or tag at a time. Everything else is as shared.
 */

// The database may reorder the keys of an object.
const sorted = (_: string, value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)))
    : value;

export const equalJSON = (a: unknown, b: unknown) =>
  a === b || JSON.stringify(a, sorted) === JSON.stringify(b, sorted);

/** One of three versions: what someone began with, what they made of it, or what is shared now. */
interface Versions<T> {
  base: T;
  mine: T;
  theirs: T;
}

function mergeFields<T extends object>({ base, mine, theirs }: Versions<T>): T {
  const next = { ...theirs };
  const changed = (Object.keys({ ...base, ...mine }) as Array<keyof T>).filter(
    (key) => !equalJSON(base[key], mine[key]),
  );
  for (const key of changed) next[key] = mine[key];
  return next;
}

/** Entries that both lists know by the same key are the same thing. */
function mergeLists<T>(
  { base, mine, theirs }: Versions<Map<string, T>>,
  merge: (versions: Versions<T>) => T,
): T[] {
  const next = new Map(theirs);
  for (const key of base.keys()) if (!mine.has(key)) next.delete(key);
  for (const [key, entry] of mine) {
    const was = base.get(key);
    const their = next.get(key);
    if (was === undefined || their === undefined) {
      // Something they took away comes back only if it was changed here.
      if (!equalJSON(was, entry)) next.set(key, entry);
    } else next.set(key, merge({ base: was, mine: entry, theirs: their }));
  }
  return [...next.values()];
}

const each = <T, R>({ base, mine, theirs }: Versions<T>, read: (version: T) => R): Versions<R> => ({
  base: read(base),
  mine: read(mine),
  theirs: read(theirs),
});

/** Equal tags are interchangeable, so the second one is known by being the second. */
function byText(list: string[] = []) {
  const turns = new Map<string, number>();
  return new Map(
    list.map((text) => {
      const turn = (turns.get(text) ?? 0) + 1;
      turns.set(text, turn);
      return [`${turn} ${text}`, text];
    }),
  );
}

const byShip = (list: FleetShipEntry[] = []) =>
  new Map(
    list.map((entry) => [
      JSON.stringify([entry.catalogId, entry.name, entry.shipClass, entry.isCustomEntry]),
      entry,
    ]),
  );

const bothChanged = <T>({ base, mine, theirs }: Versions<T>) =>
  !equalJSON(base, mine) && !equalJSON(base, theirs) && !equalJSON(mine, theirs);

/**
 * Whether both changed a list in which the same ship stands twice. Nobody can say which of the two
 * was meant, so one list has to replace the other.
 */
export function shipsClash(base: unknown, mine: unknown, theirs: unknown) {
  if (!isFleet(base) || !isFleet(mine) || !isFleet(theirs)) return false;
  const lists = each({ base, mine, theirs }, (fleet) => fleet.composition);
  return (
    bothChanged(lists) &&
    Object.values(lists).some((list) => byShip(list).size < (list?.length ?? 0))
  );
}

const isItem = (value: unknown): value is StarSystem | Fleet =>
  typeof value === 'object' && value !== null;
const isFleet = (value: unknown): value is Fleet => isItem(value) && !('planets' in value);
const isSystem = (value: unknown): value is StarSystem => isItem(value) && 'planets' in value;

/** The map moves things across, never up or down. */
function mergePosition(versions: Versions<StarSystem | Fleet>) {
  const { base, mine, theirs } = each(versions, (item) => item.position);
  const across = base.x === mine.x && base.z === mine.z ? theirs : mine;
  return across.clone().setY(base.y === mine.y ? theirs.y : mine.y);
}

function mergeFleets(versions: Versions<Fleet>): Fleet {
  const { base, mine, theirs } = versions;
  const next = { ...mergeFields(versions), position: mergePosition(versions) };
  const lists = each(versions, (fleet) => fleet.composition);
  if (bothChanged(lists) && !shipsClash(base, mine, theirs)) {
    next.composition = mergeLists(each(lists, byShip), mergeFields);
  }
  // The total follows from the ships there are now, not from the ones either of them saw.
  const ships = ({ composition, shipCount }: Fleet) => [composition, shipCount];
  if (equalJSON(ships(base), ships(theirs))) next.shipCount = mine.shipCount;
  else if (next.composition?.length) {
    next.shipCount = equalJSON(next.composition, theirs.composition)
      ? shipTotal(next.composition, next.shipCount)
      : shipTotalAfter(theirs.shipCount, theirs.composition, next.composition);
  } else if (mine.composition?.length) next.shipCount = 0;
  return next;
}

/** One step of someone's work, as far as it matters for who holds a planet. */
interface HolderStep {
  fields: string[];
  planetId?: string;
  apply: (system: StarSystem) => StarSystem;
}

const holders = ({ faction, factionControl }: Planet) => ({ faction, factionControl });

/**
 * Changing one share changes the others, and can hand the planet to someone else. What that comes
 * to depends on who holds how much by now, so those steps are taken again on the newest version.
 */
function mergeHolders(
  versions: Versions<Planet>,
  systems: Versions<StarSystem>,
  steps: HolderStep[],
): Pick<Planet, 'faction' | 'factionControl'> {
  const { base, mine, theirs } = versions;
  if (!bothChanged(each(versions, holders))) {
    return holders(equalJSON(holders(base), holders(mine)) ? theirs : mine);
  }
  // With the shares as they were, there is only the choice of who controls it.
  if (equalJSON(base.factionControl, mine.factionControl)) {
    return { faction: mine.faction, factionControl: theirs.factionControl };
  }
  const sharing = ({ fields }: HolderStep) => fields.includes('factionControl');
  const choosing = (step: HolderStep) => step.fields.includes('faction') && !sharing(step);
  const own = steps.filter(
    (step) => step.planetId === mine.id && (sharing(step) || choosing(step)),
  );
  const again = (system: StarSystem, wanted: HolderStep[]) =>
    wanted
      .reduce((next, step) => step.apply(next), system)
      .planets.find((planet) => planet.id === mine.id) ?? theirs;
  const shares = own.filter(sharing);
  // Whoever controls it here was chosen if the shares alone would have come to something else, or
  // if choosing was the last thing done. Otherwise that follows from the shares there are now.
  const chosen =
    again(systems.base, shares).faction !== mine.faction ||
    (mine.faction !== base.faction && own.slice(-1).some(choosing));
  return holders(again(systems.theirs, chosen ? own : shares));
}

function mergePlanets(
  versions: Versions<Planet>,
  systems: Versions<StarSystem>,
  steps: HolderStep[],
): Planet {
  const next = { ...mergeFields(versions), ...mergeHolders(versions, systems, steps) };
  for (const key of ['hyperlanes', 'notable'] as const) {
    const lists = each(versions, (planet) => planet[key]);
    if (!bothChanged(lists)) continue;
    const list = mergeLists(each(lists, byText), ({ mine }) => mine);
    next[key] = list.length ? list : undefined;
  }
  return next;
}

function mergeSystems(versions: Versions<StarSystem>, steps: HolderStep[]): StarSystem {
  const { base, mine, theirs } = versions;
  const planets = theirs.planets.map((planet) => {
    const same = ({ id }: Planet) => id === planet.id;
    const [was, now] = [base.planets.find(same), mine.planets.find(same)];
    return was && now
      ? mergePlanets({ base: was, mine: now, theirs: planet }, versions, steps)
      : planet;
  });
  return withPlanets(
    { ...mergeFields(versions), faction: theirs.faction, position: mergePosition(versions) },
    theirs.planets,
    planets,
  );
}

/** The first planet speaks for its system, as it does when the system is loaded. */
export function withPlanets(system: StarSystem, before: Planet[], planets: Planet[]): StarSystem {
  const [first] = planets;
  const kept = !first || first.faction === before[0]?.faction;
  return { ...system, planets, faction: kept ? system.faction : first.faction };
}

/** `steps` are the ones that led from the base to this version of someone's own work. */
export function mergeWork<T>(
  base: T,
  mine: T,
  theirs: T,
  steps: HolderStep[],
): T | StarSystem | Fleet {
  if (isSystem(base) && isSystem(mine) && isSystem(theirs)) {
    return mergeSystems({ base, mine, theirs }, steps);
  }
  if (isFleet(base) && isFleet(mine) && isFleet(theirs)) return mergeFleets({ base, mine, theirs });
  return mine;
}

/** Whether there is work on a planet that the shared system no longer has. */
export function planetIsGone(base: unknown, mine: unknown, theirs: unknown) {
  if (!isSystem(base) || !isSystem(mine) || !isSystem(theirs)) return false;
  return mine.planets.some(
    (planet) =>
      !theirs.planets.some((p) => p.id === planet.id) &&
      !equalJSON(
        planet,
        base.planets.find((p) => p.id === planet.id),
      ),
  );
}

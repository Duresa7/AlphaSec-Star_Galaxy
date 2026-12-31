import type { Clash, Fleet, FleetShipEntry, Holding, Planet, StarSystem } from '@/types';
import { sharesOf } from '@/utils/factionControl';
import { equalJSON } from '@/utils/equalJSON';
import { fitting, recognizeShips, shipKey, shipTotalAfter } from '@/utils/fleetComposition';
import { splitList } from '@/utils/splitList';

/*
 * Someone's unsaved work on top of a newer shared version.
 *
 * What counts as their change is the difference between the version they began with and what they
 * have now, never the steps in between. So trying something and putting it back is no change, and
 * neither undoing nor choosing twice can alter the outcome. Whatever they did not change is as
 * shared. What they did change is taken as follows, always as something one of the two chose:
 *
 *   name, record, colour …    the whole value
 *   place on the map          across as one value, the height as another
 *   tags, climate, terrain …  each one they put in or took out
 *   ships                     each ship they added, took out or gave another number. Your own ships
 *                             are the same when name and class are. The total follows from the list
 *   list of ships and total   one pair. A total without a list stays as it is with its empty list
 *   who holds a planet        one value: who controls it together with every share, because shares
 *                             add up to a hundred and decide who may control it
 *   look of a planet          one value
 *
 * Where both changed one of the last three, or the ships cannot be matched one by one, a mixture
 * would be something nobody chose. Then keeping one's own replaces the other's, and the clash says so
 * beforehand with both versions. It also does where both gave one ship another number.
 */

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
  equal: (a: T, b: T) => boolean,
  merge: (mine: T, theirs: T) => T,
): T[] {
  const next = new Map(theirs);
  for (const key of base.keys()) if (!mine.has(key)) next.delete(key);
  for (const [key, entry] of mine) {
    const was = base.get(key);
    // Something they took away comes back only if it was changed here.
    if (was !== undefined && equal(was, entry)) continue;
    const their = next.get(key);
    next.set(key, their === undefined ? entry : merge(entry, their));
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

const byShip = (list: FleetShipEntry[]) => new Map(list.map((entry) => [shipKey(entry), entry]));

const bothChanged = <T>({ base, mine, theirs }: Versions<T>) =>
  !equalJSON(base, mine) && !equalJSON(base, theirs) && !equalJSON(mine, theirs);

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

type Ships = Pick<Fleet, 'composition' | 'shipCount'>;

const shipsOf = ({ composition, shipCount }: Fleet): Ships => ({ composition, shipCount });

const fitted = ({ composition, shipCount }: Ships) => [fitting(composition), shipCount];

/** Whether two versions differ in nothing that anyone could see or choose. */
export function sameWork(a: unknown, b: unknown) {
  if (!isFleet(a) || !isFleet(b)) return equalJSON(a, b);
  const seen = (fleet: Fleet) => ({ ...fleet, composition: undefined, ships: fitted(fleet) });
  return a === b || equalJSON(seen(a), seen(b));
}

/** Nothing if they cannot be matched one by one, or if no ship would be left of two lists. */
function mergeShips(versions: Versions<Ships>): Ships | undefined {
  const lists = each(versions, ({ composition = [] }) => composition);
  const { mine, theirs } = lists;
  const known = each(lists, byShip);
  const twice = (['base', 'mine', 'theirs'] as const).some(
    (version) => known[version].size < lists[version].length,
  );
  if (!mine.length || !theirs.length || twice) return;
  const composition = mergeLists(
    known,
    (a, b) => a.quantity === b.quantity,
    ({ quantity }, their) => ({ ...their, quantity }),
  );
  if (!composition.length) return;
  return {
    composition,
    shipCount: shipTotalAfter(versions.theirs.shipCount, theirs, composition),
  };
}

/** Ships of both lists that each of the two gave another number. */
function bothNumbered(versions: Versions<Ships>) {
  const known = each(versions, ({ composition = [] }) => byShip(composition));
  // Nobody may ever have counted a ship. That is not the same as there being none.
  const number = (ship: FleetShipEntry | undefined) => ship && [ship.quantity ?? null];
  return [...known.mine].flatMap(([key, mine]) => {
    const [base, theirs] = [known.base.get(key), known.theirs.get(key)];
    const numbers = { base: number(base), mine: number(mine), theirs: number(theirs) };
    return theirs && bothChanged(numbers) ? [{ mine, theirs }] : [];
  });
}

function mergeFleets(versions: Versions<Fleet>, clashes: Clash[]): Fleet {
  const next = { ...mergeFields(versions), position: mergePosition(versions) };
  const ships = each(versions, shipsOf);
  const [base, mine, theirs] = [ships.base, ships.mine, ships.theirs].map(fitted);
  if (equalJSON(base, mine) || equalJSON(mine, theirs)) return { ...next, ...ships.theirs };
  if (!equalJSON(base, theirs)) {
    const merged = mergeShips(ships);
    if (merged) {
      const numbers = bothNumbered(ships);
      if (numbers.length) clashes.push({ about: 'numbers', ships: numbers });
      return { ...next, ...merged };
    }
    clashes.push({ about: 'ships', mine: ships.mine, theirs: ships.theirs });
  }
  const { composition, shipCount } = ships.mine;
  return {
    ...next,
    composition: composition && recognizeShips(composition, ships.theirs.composition),
    shipCount,
  };
}

const holdingOf = ({ faction, factionControl }: Planet): Holding => ({ faction, factionControl });

/** The same shares, however they are written. */
const held = (planet: Planet) => [planet.faction, Object.fromEntries(sharesOf(planet))];

const TAGS = ['hyperlanes', 'notable'] as const;
const WRITTEN_TAGS = ['climate', 'terrain', 'nativeInhabitants'] as const;

function mergePlanets(versions: Versions<Planet>, clashes: Clash[]): Planet {
  const { base, mine, theirs } = versions;
  const holders = each(versions, held);
  const next = {
    ...mergeFields(versions),
    ...holdingOf(
      [holders.base, holders.theirs].some((other) => equalJSON(other, holders.mine))
        ? theirs
        : mine,
    ),
  };
  if (bothChanged(holders)) {
    clashes.push({
      about: 'holders',
      planet: theirs.name,
      mine: holdingOf(mine),
      theirs: holdingOf(theirs),
    });
  }
  if (bothChanged(each(versions, ({ appearance }) => appearance))) {
    clashes.push({ about: 'look', planet: theirs.name });
  }
  const tags = (read: (planet: Planet) => string[] | undefined) =>
    mergeLists(
      each(versions, (planet) => byText(read(planet))),
      () => true,
      (tag) => tag,
    );
  for (const key of TAGS) {
    if (!bothChanged({ base: base[key], mine: mine[key], theirs: theirs[key] })) continue;
    const list = tags((planet) => planet[key]);
    next[key] = list.length ? list : undefined;
  }
  for (const key of WRITTEN_TAGS) {
    if (!bothChanged({ base: base[key], mine: mine[key], theirs: theirs[key] })) continue;
    next[key] = tags((planet) => splitList(planet[key])).join(', ') || undefined;
  }
  return next;
}

function mergeSystems(versions: Versions<StarSystem>, clashes: Clash[]): StarSystem {
  const { base, mine, theirs } = versions;
  const planets = theirs.planets.map((planet) => {
    const same = ({ id }: Planet) => id === planet.id;
    const [was, now] = [base.planets.find(same), mine.planets.find(same)];
    return was && now ? mergePlanets({ base: was, mine: now, theirs: planet }, clashes) : planet;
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

/** What it comes to if someone keeps their work, and what of the other's it would replace. */
export function mergeWork<T>(
  base: T,
  mine: T,
  theirs: T,
): { value: T | StarSystem | Fleet; clashes: Clash[] } {
  const clashes: Clash[] = [];
  let value: T | StarSystem | Fleet = mine;
  if (isSystem(base) && isSystem(mine) && isSystem(theirs)) {
    value = mergeSystems({ base, mine, theirs }, clashes);
  } else if (isFleet(base) && isFleet(mine) && isFleet(theirs)) {
    value = mergeFleets({ base, mine, theirs }, clashes);
  }
  return { value, clashes };
}

/** What was changed about an item itself, or about one of its planets. */
export interface ChangedPart {
  planetId?: string;
  fields: string[];
}

function changedFields(before: object, after: object, follows: string[]) {
  const [was, now] = [before, after].map((item) => new Map<string, unknown>(Object.entries(item)));
  return [...new Set([...was.keys(), ...now.keys()])].filter(
    (key) => !follows.includes(key) && !equalJSON(was.get(key), now.get(key)),
  );
}

/** What is different between where someone began and where they ended. */
export function changedParts(before: unknown, after: unknown): ChangedPart[] {
  if (isSystem(before) && isSystem(after)) {
    // Its faction and record are those of its first planet.
    const own = changedFields(before, after, ['stored', 'planets', 'faction', 'description']);
    const planets = after.planets.flatMap((planet): ChangedPart[] => {
      const was = before.planets.find(({ id }) => id === planet.id);
      return was ? [{ planetId: planet.id, fields: changedFields(was, planet, []) }] : [];
    });
    return [{ fields: own }, ...planets].filter(({ fields }) => fields.length > 0);
  }
  if (isFleet(before) && isFleet(after)) {
    const refitted = !equalJSON(fitting(before.composition), fitting(after.composition));
    const fields = changedFields(before, after, ['stored', 'composition']);
    // The total follows from the list.
    const rest = refitted ? fields.filter((key) => key !== 'shipCount') : fields;
    return [{ fields: refitted ? [...rest, 'composition'] : rest }];
  }
  return [{ fields: ['currentYear'] }];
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

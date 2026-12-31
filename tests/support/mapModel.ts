import type { Fleet, StarSystem } from '../../src/types';
import type { Row } from './fakeSupabase';

/*
 * What should happen when several people work on one planet system or fleet, written down a second
 * time and as simply as possible. Nothing here comes from the code it is compared with: that would
 * only show that the code agrees with itself.
 */

export type Kind = 'system' | 'fleet';

/** `n` is null for a ship nobody ever counted. */
export interface Ship {
  ship: string;
  n: number | null;
}
export interface FleetState {
  name: string;
  commander: string;
  faction: string;
  lead: string;
  at: string;
  height: number;
  size: number;
  ships: Ship[];
  total: number;
}
export interface PlanetState {
  id: string;
  name: string;
  record: string;
  climate: string[];
  notable: string[];
  look: string;
  owner: string;
  shares: Record<string, number>;
}
export interface SystemState {
  name: string;
  at: string;
  height: number;
  size: number;
  planets: PlanetState[];
}
export type State = FleetState | SystemState;

export const isFleetState = (state: State): state is FleetState => 'ships' in state;

/** Order means nothing for ships and shares. */
const tidy = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    const isShips = value.some((item) => typeof item === 'object' && item && 'ship' in item);
    const items = value.map(tidy);
    return isShips ? items.sort((a, b) => compare(text(a), text(b))) : items;
  }
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .map(([key, part]): [string, unknown] => [key, tidy(part)])
      .sort(([a], [b]) => compare(a, b)),
  );
};
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const text = (value: unknown) => JSON.stringify(value);
export const comparable = (value: unknown) => tidy(value);
export const equal = (a: unknown, b: unknown) => text(tidy(a)) === text(tidy(b));

/* ── Reading what is there ───────────────────────────────── */

const number = (value: unknown) => {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};
const tags = (value: unknown) =>
  (Array.isArray(value) ? value.map(String) : String(value ?? '').split(','))
    .map((tag) => tag.trim())
    .filter(Boolean);
const words = (name: unknown) =>
  String(name ?? '')
    .trim()
    .split(/\s+/)
    .join(' ')
    .toLowerCase();

const sum = (ships: Ship[]) => ships.reduce((total, { n }) => total + (n ?? 0), 0);

interface Entry {
  catalogId?: unknown;
  name?: unknown;
  shipClass?: unknown;
  isCustomEntry?: unknown;
  quantity?: unknown;
}
/** A ship of one's own is known by its name and class, any other by what it is in the catalogue. */
export const shipName = ({ catalogId, name, shipClass, isCustomEntry }: Entry) =>
  isCustomEntry
    ? `own ${words(name)} (${String(shipClass)})`
    : `${String(catalogId)} ${String(name ?? '')}`;

export const readShips = (list: unknown): Ship[] =>
  (Array.isArray(list) ? (list as Array<Entry | null>) : [])
    .filter((entry) => entry !== null)
    .map((entry) => ({ ship: shipName(entry), n: number(entry.quantity) }));

function totalOf(ships: Ship[], said: number) {
  if (!ships.length) return said;
  return ships.some(({ n }) => n === null) ? Math.max(said, sum(ships)) : sum(ships);
}

/** A share is a number, or one written out the plain way. "5e1" and "0x32" are no shares. */
const shareIn = (value: unknown) =>
  typeof value === 'string' && !/^\s*[+-]?[\d.]+\s*$/.test(value) ? null : number(value);

const readShares = (shares: unknown) =>
  Object.fromEntries(
    Object.entries((shares ?? {}) as Row)
      .map(([id, share]): [string, number] => [id, shareIn(share) ?? 0])
      .filter(([, share]) => share > 0),
  );

function readLook(value: unknown) {
  const look = value as { surface?: string; waterLevel?: number; clouds?: number } | undefined;
  return look ? `${look.surface} ${look.waterLevel}/${look.clouds}` : 'plain';
}

const readPlanet = (p: Row): PlanetState => ({
  id: String(p.id),
  name: String(p.name),
  record: String(p.description ?? ''),
  climate: tags(p.climate),
  notable: tags(p.notable),
  look: readLook(p.appearance),
  owner: String(p.faction),
  shares: readShares(p.factionControl),
});

/** The server gives back 15 digits of whatever is stored, so nobody can know of more. */
export const placeOf = (x: unknown, z: unknown) =>
  [x, z].map((n) => Number(Number(n).toPrecision(15))).join('/');

/** A row of the shared map. */
export function readRow(kind: Kind, row: Row): State {
  const common = {
    name: String(row.name),
    at: placeOf(row.position_x, row.position_z),
    height: Number(row.position_y),
    size: Number(row.marker_size),
  };
  if (kind === 'system') {
    return { ...common, planets: (row.planets as Row[]).map(readPlanet) };
  }
  const ships = readShips(row.composition);
  return {
    ...common,
    commander: String(row.commander ?? ''),
    faction: String(row.faction),
    lead: String(row.model_type),
    ships,
    total: totalOf(ships, Number(row.ship_count)),
  };
}

/** What someone's map shows. */
export function readItem(item: StarSystem | Fleet): State {
  const common = {
    name: item.name,
    at: placeOf(item.position.x, item.position.z),
    height: item.position.y,
    size: item.markerSize ?? 0,
  };
  if ('planets' in item) {
    return { ...common, planets: item.planets.map((p) => readPlanet({ ...p })) };
  }
  return {
    ...common,
    commander: item.commander ?? '',
    faction: item.faction,
    lead: item.modelType,
    ships: readShips(item.composition),
    total: item.shipCount,
  };
}

/* ── What one person does ────────────────────────────────── */

/** The total of a fleet whose list went from one to another. */
export function totalAfter(before: Ship[], total: number, after: Ship[]) {
  if (!after.length) return before.length ? 0 : total;
  if (after.every(({ n }) => n !== null)) return sum(after);
  // Ships without a number are the part of the total that no entry explains. A ship that is given
  // a number comes out of that part.
  let hidden = Math.max(0, total - sum(before));
  for (const { ship, n } of before) {
    if (n !== null || after.some((a) => a.ship === ship && a.n === null)) continue;
    hidden -= after.reduce((sum, a) => sum + (a.ship === ship ? (a.n ?? 0) : 0), 0);
  }
  return sum(after) + Math.max(0, hidden);
}

/** The one faction with the most has the planet. A tie, or an owner without a share, stays. */
export function ownerAfter(owner: string, shares: Record<string, number>, had = owner in shares) {
  const ranked = Object.entries(shares).sort((a, b) => b[1] - a[1]);
  const alone = ranked.length > 0 && ranked[0][1] !== ranked[1]?.[1];
  return had && alone ? ranked[0][0] : owner;
}

/** Whether these shares can come of giving a faction this share. Rounding leaves some room. */
export function isSplit(
  before: Record<string, number>,
  faction: string,
  value: number,
  after: Record<string, number>,
) {
  const others = Object.keys(before).filter((id) => id !== faction);
  const rest = others.reduce((total, id) => total + before[id], 0);
  const given = !others.length ? 100 : Math.min(value, 100 - others.length);
  const holders = given > 0 ? [...others, faction] : others;
  if (!equal(Object.keys(after).sort(), holders.sort())) return false;
  if (Object.values(after).reduce((a, b) => a + b, 0) !== 100) return false;
  if (given > 0 && after[faction] !== given) return false;
  return others.every((id) => {
    const due = (before[id] / rest) * (100 - given);
    // Nobody drops below one, which the largest holder makes up for.
    return Math.abs(after[id] - due) <= others.length;
  });
}

/* ── Two people on one item ──────────────────────────────── */

/** The one of the two that changed something. If both did, it is the person's own. */
const pick = <T>(base: T, mine: T, theirs: T) => (equal(base, mine) ? theirs : mine);

const clashing = (base: unknown, mine: unknown, theirs: unknown) =>
  !equal(base, mine) && !equal(base, theirs) && !equal(mine, theirs);

const times = (list: string[], tag: string) => list.filter((t) => t === tag).length;

/** Theirs in the order they have it, without what was taken out and with what was put in. */
function keepTags(base: string[], mine: string[], theirs: string[]) {
  if (!clashing(base, mine, theirs)) return pick(base, mine, theirs);
  const next: string[] = [];
  const turns = new Map<string, number>();
  for (const tag of theirs) {
    const turn = (turns.get(tag) ?? 0) + 1;
    turns.set(tag, turn);
    const takenOut = times(base, tag) >= turn && times(mine, tag) < turn;
    if (!takenOut) next.push(tag);
  }
  for (const [i, tag] of mine.entries()) {
    const turn = times(mine.slice(0, i + 1), tag);
    if (turn > times(base, tag) && turn > times(theirs, tag)) next.push(tag);
  }
  return next;
}

type Fitted = Pick<FleetState, 'ships' | 'total'>;

/** Null where one of the two lists has to replace the other. */
function keepShips(base: Fitted, mine: Fitted, theirs: Fitted): Fitted | null {
  const lists = [base, mine, theirs].map(({ ships }) => ships);
  const unclear = lists.some((l) => new Set(l.map(({ ship }) => ship)).size < l.length);
  if (unclear || !mine.ships.length || !theirs.ships.length) return null;
  const ships: Ship[] = [];
  for (const ship of new Set(lists.flat().map((entry) => entry.ship))) {
    const [b, m, t] = lists.map((list) => list.find((entry) => entry.ship === ship));
    const next = pick(b ?? null, m ?? null, t ?? null);
    if (next) ships.push(next);
  }
  if (!ships.length) return null;
  return { ships, total: totalAfter(theirs.ships, theirs.total, ships) };
}

/** Whether both gave one ship a number, and not the same one. */
const bothCounted = (base: Ship[], mine: Ship[], theirs: Ship[]) =>
  mine.some(({ ship, n }) => {
    const [was, their] = [base, theirs].map((list) => list.find((entry) => entry.ship === ship));
    return their && their.n !== n && was?.n !== n && was?.n !== their.n;
  });

const fitted = ({ ships, total }: FleetState): Fitted => ({ ships, total });
/** Where no share is listed, whoever has the planet has all of it. */
const holding = ({ owner, shares }: PlanetState) => ({
  owner,
  shares: Object.keys(shares).length ? shares : { [owner]: 100 },
});
const listed = ({ owner, shares }: PlanetState) => ({ owner, shares });

/** What someone has after keeping their work, and what of the other's that replaces. */
export function keepMine(base: State, mine: State, theirs: State) {
  const replaced: string[] = [];
  const common = {
    name: pick(base.name, mine.name, theirs.name),
    at: pick(base.at, mine.at, theirs.at),
    height: pick(base.height, mine.height, theirs.height),
    size: pick(base.size, mine.size, theirs.size),
  };
  if (isFleetState(base) && isFleetState(mine) && isFleetState(theirs)) {
    const [b, m, t] = [base, mine, theirs].map(fitted);
    let ships = pick(b, m, t);
    if (clashing(b, m, t)) {
      const both = keepShips(b, m, t);
      if (both) ships = both;
      if (!both) replaced.push('ships');
      else if (bothCounted(b.ships, m.ships, t.ships)) replaced.push('numbers');
    }
    const state: State = {
      ...common,
      commander: pick(base.commander, mine.commander, theirs.commander),
      faction: pick(base.faction, mine.faction, theirs.faction),
      lead: pick(base.lead, mine.lead, theirs.lead),
      ...ships,
    };
    return { state, replaced };
  }
  if (isFleetState(base) || isFleetState(mine) || isFleetState(theirs)) throw new Error('mixed up');
  const planets = theirs.planets.map((t) => {
    const b = base.planets.find((p) => p.id === t.id);
    const m = mine.planets.find((p) => p.id === t.id);
    if (!b || !m) return t;
    if (clashing(holding(b), holding(m), holding(t))) replaced.push(`holders ${t.id}`);
    if (clashing(b.look, m.look, t.look)) replaced.push(`look ${t.id}`);
    return {
      id: t.id,
      name: pick(b.name, m.name, t.name),
      record: pick(b.record, m.record, t.record),
      climate: keepTags(b.climate, m.climate, t.climate),
      notable: keepTags(b.notable, m.notable, t.notable),
      look: pick(b.look, m.look, t.look),
      ...(equal(holding(b), holding(m)) || equal(holding(m), holding(t)) ? listed(t) : listed(m)),
    };
  });
  const state: State = { ...common, planets };
  return { state, replaced };
}

/** Whether there is work on a planet that is no longer there. */
export const worksOnNothing = (base: State, mine: State, theirs: State) =>
  !isFleetState(base) &&
  !isFleetState(mine) &&
  !isFleetState(theirs) &&
  mine.planets.some(
    (m) =>
      !theirs.planets.some((t) => t.id === m.id) &&
      !equal(
        m,
        base.planets.find((b) => b.id === m.id),
      ),
  );

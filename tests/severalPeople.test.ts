import { createClient } from '@supabase/supabase-js';
import { renderHook } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { PLANET_PRESETS, planetSurface } from '../src/config/planetPresets';
import type { Fleet, FleetShipEntry, MapConflict, OpenBuilder, StarSystem } from '../src/types';
import { fakeSupabase, PUBLIC_KEY, URL_BASE, type Answer, type Row } from './support/fakeSupabase';
import {
  comparable,
  equal,
  isFleetState,
  isSplit,
  keepMine,
  ownerAfter,
  readItem,
  readRow,
  readShips,
  shipName,
  totalAfter,
  worksOnNothing,
  type FleetState,
  type Kind,
  type PlanetState,
  type Ship,
  type State,
  type SystemState,
} from './support/mapModel';

/*
 * Several people work at random on the same planet system and the same fleet, each with a map of
 * their own, down to the live messages and the database client. Messages come late or not at all,
 * and saves are refused, never arrive or get no answer. What everyone sees, what they are asked
 * and what is stored is compared after every move with a model that knows none of the app's code.
 *
 * SEEDS=1 FROM=<seed> plays one game again. ONLY=share,save leaves out all other moves.
 */

const server = fakeSupabase({});
const FACTIONS = ['neutral', 'sith_empire', 'galactic_republic', 'hutt_cartel'];
const PLANETS = ['vhal', 'ord'];
const TAGS = ['Port', 'Mine', 'Dock', 'Gate'];
const ID = { system: 'pair', fleet: 'dawn' } as const;
const TABLE = { system: 'custom_systems', fleet: 'custom_fleets' } as const;
const KINDS: Kind[] = ['system', 'fleet'];
const CATALOG = ['republic-valor', 'republic-thranta', 'hutt-cruiser'];

interface Step {
  state: State;
  /** Later steps have higher numbers, whichever item they are about. */
  turn: number;
}
/** Unsaved work on one item: the shared version it is measured from, and every step since. */
interface Work {
  base: State;
  steps: Step[];
  /** Whether someone else changed the item, so that the person has to choose. */
  asked: boolean;
  /** A save that got no answer. */
  sent?: { state: State; turn: number };
}
interface Version {
  stamp: string;
  state: State;
}
interface Message {
  kind: Kind;
  row: Row;
}
type Listener = (payload: unknown) => void;
type Fault = 'none' | 'refused' | 'unreached' | 'unanswered';
const FAULTS: Fault[] = ['none', 'none', 'none', 'refused', 'unreached', 'unanswered'];
/** What is open in a builder. `total` goes with the list in `start`. */
type Fitting = Pick<FleetState, 'name' | 'commander' | 'faction' | 'ships'>;
interface Session {
  kind: Kind;
  start: Fitting | string;
  total: number;
  draft: Fitting | string;
  planet: string;
}

/* ── One person ──────────────────────────────────────────── */

async function join(name: string) {
  vi.resetModules();
  let token = '';
  const client = createClient(URL_BASE, PUBLIC_KEY, {
    accessToken: async () => token,
    global: { fetch: server.fetch },
  });
  const session = { user: { id: name } };
  const listeners = new Map<string, Listener>();
  let report: (status: string) => void = () => {};
  const channel = {
    on: (type: string, { table }: { table?: string }, listener: Listener) => {
      listeners.set(table ?? type, listener);
      return channel;
    },
    subscribe: (listener: typeof report) => {
      report = listener;
      return channel;
    },
  };
  vi.doMock('../src/lib/supabase', () => ({
    supabaseConfigured: true,
    supabase: {
      from: client.from.bind(client),
      rpc: client.rpc.bind(client),
      channel: () => channel,
      removeChannel: async () => {},
      auth: {
        getUser: async () => ({ data: session, error: null }),
        getSession: async () => ({ data: { session }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      },
    },
  }));
  const { useGalaxyDataStore } = await import('../src/store/galaxyDataStore');
  const { useGalaxyUIStore } = await import('../src/store/galaxyUIStore');
  const { useSharedMap } = await import('../src/components/map/core/useSharedMap');
  const actions = await import('../src/components/map/core/actions');
  const ships = await import('../src/utils/fleetComposition');
  const store = useGalaxyDataStore.getState;
  const ui = useGalaxyUIStore.getState;
  // The page of a builder does the same while it is open.
  useGalaxyDataStore.subscribe(actions.followMap);
  const item = (kind: Kind): StarSystem | Fleet => {
    const items = kind === 'system' ? store().systems : store().fleets;
    const found = items.find((i) => i.id === ID[kind]);
    if (!found) throw new Error(`${name} has lost the ${kind}`);
    return found;
  };
  let leave = () => {};
  return {
    name,
    store,
    ui,
    actions,
    ships,
    system: () => item('system') as StarSystem,
    fleet: () => item('fleet') as Fleet,
    sees: (kind: Kind) => readItem(item(kind)),
    /** Opens the map afresh. */
    enter() {
      leave();
      token = server.session(name).access_token;
      ui().setBuilder(null);
      store().forgetChanges();
      leave = renderHook(() => useSharedMap()).unmount;
    },
    leave: () => leave(),
    connect(on: boolean) {
      report(on ? 'SUBSCRIBED' : 'CHANNEL_ERROR');
      if (on) listeners.get('system')?.({ extension: 'postgres_changes', status: 'ok' });
    },
    hear({ kind, row }: Message) {
      const message = { eventType: 'UPDATE', new: structuredClone(row), old: { id: row.id } };
      listeners.get(TABLE[kind])?.(message);
    },
    hearOf(eventType: string, row: Row) {
      const news = eventType === 'DELETE' ? {} : structuredClone(row);
      listeners.get(TABLE.fleet)?.({ eventType, new: news, old: { id: row.id } });
    },
    post: [] as Array<{ type: string; row: Row }>,
    online: true,
    /** What others saved and this person has not heard of yet. */
    mail: [] as Message[],
    known: {} as Record<Kind, Version>,
    work: new Map<Kind, Work>(),
    session: null as Session | null,
  };
}
type Person = Awaited<ReturnType<typeof join>>;

/** The same numbers for the same seed. */
function dice(seed: number) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const upTo = (n: number) => Math.floor(next() * n);
  return { upTo, of: <T>(items: readonly T[]) => items[upTo(items.length)] };
}
type Dice = ReturnType<typeof dice>;

/* ── The shared map to begin with, as odd as old rows are ── */

const catalogShip = (id: string, quantity: unknown, more: Row = {}) => ({
  ...{ catalogId: id, name: id, shipClass: 'Cruiser', modelType: null, quantity },
  ...more,
});
const ownShip = (id: string, name: string, quantity: unknown) => ({
  ...{ catalogId: id, name, shipClass: 'Frigate', modelType: null, isCustomEntry: true, quantity },
  registry: id,
});

function oldList({ of }: Dice): { composition: unknown; ship_count: number } {
  return of([
    { composition: [], ship_count: 90 },
    {
      composition: [
        catalogShip(CATALOG[0], 12),
        catalogShip(CATALOG[1], '012', { note: { rank: 3 } }),
        ownShip('custom-1', 'Wasp', 5),
      ],
      ship_count: 29,
    },
    {
      // Nobody knows how many Wasps there are.
      composition: [
        catalogShip(CATALOG[0], 12),
        ownShip('custom-1', 'Wasp', null),
        { catalogId: 'relic', shipClass: null, name: null, quantity: ' 4 ', extra: 42 },
      ],
      ship_count: 30,
    },
    {
      composition: [
        ownShip('custom-1', 'Wasp', undefined),
        ownShip('custom-2', 'Drake', undefined),
        catalogShip(CATALOG[1], 3),
      ],
      ship_count: 40,
    },
    {
      // The same ship twice.
      composition: [
        ownShip('red', 'Wasp', 2),
        ownShip('blue', 'Wasp', 2),
        catalogShip(CATALOG[0], 9),
      ],
      ship_count: 13,
    },
  ]);
}

const oldShares = ({ of }: Dice) =>
  of<Row>([
    { faction: 'sith_empire', factionControl: { sith_empire: 65, neutral: 35 } },
    { faction: 'contested', factionControl: { sith_empire: 65, neutral: 35 } },
    { faction: 'sith_empire', factionControl: { sith_empire: 60, neutral: 20, hutt_cartel: 20 } },
    { faction: 'neutral', factionControl: { neutral: '5e1', galactic_republic: ' 50 ', old: 0 } },
    { faction: 'hutt_cartel' },
  ]);

const oldPlanet = (id: string, random: Dice) => ({
  ...{ id, name: id, type: 'ice', radius: 1, description: 'Record', climate: 'Cold, Wet' },
  ...oldShares(random),
  notable: ['Port', 'Mine', 'Mine'],
  // Something the map knows nothing about.
  old: { note: id },
});

function reset(random: Dice) {
  const at = { position_x: 1, position_y: 0, position_z: 1, marker_size: 2, created_by: 'ben' };
  const updated_at = server.stamp();
  const planets = PLANETS.map((id) => oldPlanet(id, random));
  Object.assign(server.tables, {
    profiles: ['ada', 'ben', 'cleo'].map((id) => ({ id, role: 'admin' })),
    custom_factions: [],
    audit_logs: [],
    app_settings: [{ key: 'current_year', value: 180 }],
    custom_systems: [
      { id: ID.system, name: 'Pair', custom_color: null, planets, ...at, updated_at },
    ],
    custom_fleets: [
      {
        ...{ id: ID.fleet, name: 'Dawn', faction: 'neutral', model_type: 'valor' },
        ...{ commander: 'Old', ...oldList(random), ...at, updated_at },
      },
    ],
  });
  server.requests = [];
  server.intercept = null;
}

/* ── A game ──────────────────────────────────────────────── */

let people: Person[];
beforeAll(async () => {
  people = [];
  for (const name of ['ada', 'ben', 'cleo']) people.push(await join(name));
}, 60_000);

const last = <T>(items: T[]): T | undefined => items[items.length - 1];

const only = process.env.ONLY?.split(',');
/** OLD=1 is for an app from before the questions said what they replace: only results count. */
const asksPlainly = !process.env.OLD;

async function play(seed: number, moves: number, seen: Record<string, number>) {
  const random = dice(seed);
  const { upTo, of } = random;
  const count = (what: string) => (seen[what] = (seen[what] ?? 0) + 1);
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  let turn = 0;
  const trail: string[] = [];
  let say = '';
  reset(random);
  const rowOf = (kind: Kind) => server.tables[TABLE[kind]][0];
  /** Every version there ever was, in order. */
  const versions: Record<Kind, Version[]> = { system: [], fleet: [] };
  const note = (kind: Kind) =>
    versions[kind].push({
      stamp: String(rowOf(kind).updated_at),
      state: readRow(kind, structuredClone(rowOf(kind))),
    });
  const newest = (kind: Kind) => last(versions[kind])!;
  const age = (kind: Kind, stamp: string) => versions[kind].findIndex((v) => v.stamp === stamp);
  KINDS.forEach(note);
  server.tell = (table, _type, row) => {
    const kind = KINDS.find((k) => TABLE[k] === table);
    if (!kind) return;
    note(kind);
    for (const p of people) if (p.online) p.mail.push({ kind, row: structuredClone(row) });
  };
  for (const p of people) {
    Object.assign(p, { mail: [], online: true, session: null });
    p.work.clear();
    p.enter();
    p.connect(true);
  }
  await wait(11_000);
  for (const p of people) for (const kind of KINDS) p.known[kind] = newest(kind);

  /* What the model says. */

  const goal = (p: Person, kind: Kind): State =>
    last(p.work.get(kind)?.steps ?? [])?.state ?? p.known[kind].state;
  const isOpen = ({ base, steps, sent }: Work) =>
    Boolean(sent) || (steps.length > 0 && !equal(base, last(steps)!.state));
  const isStuck = (p: Person, kind: Kind, { base, steps }: Work) =>
    steps.length > 0 && worksOnNothing(base, last(steps)!.state, p.known[kind].state);

  /** Puts every step on top of the newest version, and forgets those that change nothing now. */
  function putOnTop(p: Person, kind: Kind, work: Work) {
    const theirs = p.known[kind].state;
    let before = theirs;
    const steps: Step[] = [];
    for (const step of work.steps) {
      const { state } = keepMine(work.base, step.state, theirs);
      if (!equal(before, state)) steps.push({ state, turn: step.turn });
      before = state;
    }
    Object.assign(work, { base: theirs, steps });
  }

  function news(p: Person, kind: Kind, version: Version) {
    p.known[kind] = version;
    const work = p.work.get(kind);
    if (work) meetNews(p, kind, work, version);
  }

  function meetNews(p: Person, kind: Kind, work: Work, version: Version) {
    const { sent } = work;
    if (sent && equal(sent.state, version.state)) {
      // It had arrived after all.
      const later = work.steps.filter((step) => step.turn > sent.turn);
      const early = last(work.steps.filter((step) => step.turn <= sent.turn));
      const kept = early?.state ?? work.base;
      // What was taken back in the meantime was sent all the same, so that is still to be done.
      const takenBack = equal(kept, sent.state)
        ? []
        : [{ state: kept, turn: early?.turn ?? sent.turn }];
      work.steps = [...takenBack, ...later];
      work.asked = false;
      delete work.sent;
      work.base = version.state;
      putOnTop(p, kind, work);
      if (!work.steps.length) p.work.delete(kind);
    } else if (!isOpen(work)) p.work.delete(kind);
    else work.asked = true;
  }

  function edit(p: Person, kind: Kind, next: State, act: () => void) {
    const before = goal(p, kind);
    act();
    if (equal(before, next)) return;
    const work = p.work.get(kind) ?? { base: p.known[kind].state, steps: [], asked: false };
    work.steps.push({ state: next, turn: ++turn });
    p.work.set(kind, work);
    dropIfNothing(p, kind);
  }

  /** Work that came to nothing while the shared version moved on leaves nothing behind. */
  function dropIfNothing(p: Person, kind: Kind) {
    const work = p.work.get(kind);
    if (work?.asked && !isOpen(work)) p.work.delete(kind);
  }

  function check(p: Person) {
    for (const kind of KINDS) {
      const work = p.work.get(kind);
      const open = Boolean(work && isOpen(work));
      const where = `${say}: the ${kind} of ${p.name}`;
      expect(comparable(p.sees(kind)), `${where} as it shows`).toEqual(comparable(goal(p, kind)));
      const pending = p.store().pendingChanges.some((c) => c.kind === kind);
      expect(pending, `${where}: whether there is something to save`).toBe(open);
      const conflict = p.store().conflicts.find((c) => c.kind === kind);
      expect(Boolean(conflict), `${where}: whether there is something to choose`).toBe(
        open && work!.asked,
      );
      if (!work || !conflict) continue;
      expect(conflict.deleted, `${where}: whether a changed planet is gone`).toBe(
        isStuck(p, kind, work),
      );
      if (!asksPlainly || !work.steps.length) continue;
      const { replaced } = keepMine(work.base, last(work.steps)!.state, p.known[kind].state);
      const says = told(conflict);
      expect(says, `${where}: what the question says is replaced`).toEqual(replaced);
    }
    expect(p.system().faction, `${say}: the marker follows the first planet`).toBe(
      p.system().planets[0].faction,
    );
  }
  const told = ({ clashes = [] }: MapConflict) =>
    clashes.map((clash) =>
      clash.about === 'ships' ? 'ships' : `${clash.about} ${idOf(clash.planet)}`,
    );
  // The names of the planets change during a game, but never to that of the other.
  const idOf = (name: string) => PLANETS.find((id) => name.startsWith(id)) ?? name;

  /* What people do. */

  const fleetOf = (p: Person) => goal(p, 'fleet') as FleetState;
  const systemOf = (p: Person) => goal(p, 'system') as SystemState;
  const word = () => of(['A', 'B', 'C', 'D']);

  const patchFleet = (p: Person, patch: Partial<FleetState>, act: () => void) =>
    edit(p, 'fleet', { ...fleetOf(p), ...patch }, act);

  function patchPlanet(p: Person, id: string, patch: Partial<PlanetState>, act: () => void) {
    const state = systemOf(p);
    const planets = state.planets.map((q) => (q.id === id ? { ...q, ...patch } : q));
    edit(p, 'system', { ...state, planets }, act);
  }

  /** A change to a list of ships, for the app and for the model. */
  function refit(p: Person, list: FleetShipEntry[], ships: Ship[]) {
    const { addCatalogShip, addOrIncrementCustomShipEntry, replaceShip } = p.ships;
    const what = upTo(10);
    const at = list.length ? upTo(list.length) : -1;
    const entry = list[at];
    const spot = ships.findIndex(
      ({ ship, n }) => entry && ship === shipName(entry) && n === (entry.quantity ?? null),
    );
    const swap = (n: number | null) =>
      ships.flatMap((s, i) => (i !== spot ? [s] : n === null ? [] : [{ ...s, n }]));
    if (what < 4 && entry) {
      // Often back to where it began, which is no change at all.
      const n = of([12, 5, 2, 20 + upTo(9)]);
      return { list: replaceShip(list, entry, { ...entry, quantity: n }), ships: swap(n) };
    }
    if (what < 6 && entry) return { list: replaceShip(list, entry, null), ships: swap(null) };
    const grow = (ship: string, n: number) => {
      // Of two entries for one ship, whichever comes first grows.
      const first = list.find((e) => shipName(e) === ship && Number.isFinite(e.quantity));
      const found = ships.findIndex((s) => first && s.ship === ship && s.n === first.quantity);
      return found < 0
        ? [...ships, { ship, n }]
        : ships.map((s, i) => (i === found ? { ship, n: s.n! + n } : s));
    };
    const n = 1 + upTo(9);
    if (what < 8) {
      // Everyone writes a name their own way.
      const name = of(['Wasp', ' wasp', 'Nova', 'NOVA ']);
      const add = { name, shipClass: 'Frigate', quantityToAdd: n };
      const ship = shipName({ ...add, isCustomEntry: true });
      return { list: addOrIncrementCustomShipEntry(list, add), ships: grow(ship, n) };
    }
    const catalogId = of(CATALOG);
    const { name } = catalogShip(catalogId, n);
    const known = { id: catalogId, name, shipClass: 'Cruiser', modelType: null } as never;
    return {
      list: addCatalogShip(list, known, n),
      ships: grow(shipName({ catalogId, name }), n),
    };
  }

  const actions: Record<string, (p: Person) => void> = {
    rename(p) {
      const store = p.store();
      if (upTo(2)) {
        const name = word();
        return patchFleet(p, { name }, () => store.updateFleetStats(ID.fleet, { name }));
      }
      const name = word();
      edit(p, 'system', { ...systemOf(p), name }, () => store.renameCustomSystem(ID.system, name));
    },
    commander(p) {
      const commander = word();
      patchFleet(p, { commander }, () => p.store().updateFleetStats(ID.fleet, { commander }));
    },
    move(p) {
      const [x, z] = [upTo(3), upTo(3)];
      const at = `${x}/${z}`;
      const to = (item: Fleet | StarSystem) => item.position.clone().setX(x).setZ(z);
      if (upTo(2)) {
        const next = to(p.fleet());
        return patchFleet(p, { at }, () => p.store().updateCustomFleetPosition(ID.fleet, next));
      }
      const next = to(p.system());
      edit(p, 'system', { ...systemOf(p), at }, () =>
        p.store().updateCustomSystemPosition(ID.system, next),
      );
    },
    ships(p) {
      const { ships, total } = fleetOf(p);
      const list = p.fleet().composition ?? [];
      const next = refit(p, list, ships);
      patchFleet(p, { ships: next.ships, total: totalAfter(ships, total, next.ships) }, () =>
        p.store().updateFleetStats(ID.fleet, { composition: next.list }),
      );
    },
    total(p) {
      if (fleetOf(p).ships.length) return;
      const total = of([90, 80, 7]);
      patchFleet(p, { total }, () => p.store().updateFleetStats(ID.fleet, { shipCount: total }));
    },
    words(p) {
      const id = of(systemOf(p).planets).id;
      const planet = systemOf(p).planets.find((q) => q.id === id)!;
      const update = (patch: object) => p.store().updatePlanetStats(ID.system, id, patch);
      const what = upTo(3);
      if (what === 0) {
        const record = word();
        return patchPlanet(p, id, { record }, () => update({ description: record }));
      }
      const key = what === 1 ? 'climate' : 'notable';
      const list = [...planet[key]];
      if (list.length && upTo(2)) list.splice(upTo(list.length), 1);
      else list.push(of(TAGS));
      const value = !list.length ? null : key === 'climate' ? list.join(', ') : list;
      patchPlanet(p, id, { [key]: list }, () => update({ [key]: value }));
    },
    pick(p) {
      const planet = of(systemOf(p).planets);
      const held = Object.keys(planet.shares).length ? planet.shares : { [planet.owner]: 100 };
      // Nobody who holds less than another can be chosen.
      const most = Math.max(...Object.values(held));
      const owner = of([...FACTIONS, 'contested'].filter((id) => (held[id] ?? most) === most));
      patchPlanet(p, planet.id, { owner }, () =>
        p.store().updatePlanetStats(ID.system, planet.id, { faction: owner }),
      );
    },
    share(p) {
      slide(p, of(systemOf(p).planets).id, of(FACTIONS), upTo(5) ? 1 + upTo(80) : 0);
    },
    /** Tries another share and puts it back, quickly or not. */
    hesitate(p) {
      const planet = of(systemOf(p).planets);
      const [faction, share] = of(Object.entries(planet.shares).concat([['neutral', 0]]));
      if (Object.keys(planet.shares).length !== 2 || !share) return;
      const before = turn;
      slide(p, planet.id, faction, Math.min(99, share + 5));
      // Moved on by someone else, it can be gone by now.
      if (!systemOf(p).planets.some((q) => q.id === planet.id)) return;
      slide(p, planet.id, faction, share, turn > before && upTo(2) === 0);
    },
    openBuilder(p) {
      if (upTo(3) && (!p.work.has('fleet') || upTo(4) === 0)) {
        const { name, commander, faction, ships, total } = fleetOf(p);
        const start = { name, commander, faction, ships };
        p.session = { kind: 'fleet', start, draft: start, total, planet: '' };
        p.actions.outfitFleet(p.fleet());
      } else {
        const planet = of(p.system().planets);
        const look = lookOf(planetSurface(planet));
        p.session = { kind: 'system', start: look, draft: look, total: 0, planet: planet.id };
        p.actions.designPlanet(planet);
      }
    },
    undo(p) {
      if (!p.store().canUndo) return;
      const turnOf = ([, { steps }]: [Kind, Work]) => last(steps)?.turn ?? 0;
      const [kind, work] = [...p.work].sort((a, b) => turnOf(b) - turnOf(a))[0];
      p.store().undo();
      work.steps.pop();
      if (!work.steps.length) return void p.work.delete(kind);
      if (!work.asked || isStuck(p, kind, work)) return dropIfNothing(p, kind);
      const { replaced } = keepMine(work.base, last(work.steps)!.state, p.known[kind].state);
      if (!replaced.length) putOnTop(p, kind, work);
      if (!work.steps.length) p.work.delete(kind);
      else dropIfNothing(p, kind);
    },
    revert(p) {
      const kind = of(KINDS);
      p.store().revertChange(kind, ID[kind]);
      p.work.delete(kind);
    },
  };

  const lookOf = (look: { surface?: string; waterLevel?: number; clouds?: number }) =>
    `${look.surface} ${look.waterLevel}/${look.clouds}`;

  function slide(p: Person, id: string, faction: string, value: number, atOnce = false) {
    const planet = systemOf(p).planets.find((q) => q.id === id)!;
    const held = Object.keys(planet.shares).length ? planet.shares : { [planet.owner]: 100 };
    const work = p.work.get('system');
    if (!atOnce) vi.setSystemTime(Date.now() + 1000);
    p.actions.setControl(
      p.system().planets.find((q) => q.id === id)!,
      faction,
      value,
    );
    // Back where it began while someone else moved on, there is nothing left to show of it.
    const dropped = work?.asked && !p.store().pendingChanges.some((c) => c.kind === 'system');
    const now = (dropped ? work.base : p.sees('system')) as SystemState;
    const shown = now.planets.find((q) => q.id === id)!;
    const alone = Object.keys(held).every((other) => other === faction);
    if (value <= 0 && (alone || !(faction in held))) return;
    const shares = Object.keys(shown.shares).length ? shown.shares : { [shown.owner]: 100 };
    expect(isSplit(held, faction, value, shares), `${say}: a fair split`).toBe(true);
    // The numbers are fair, so the model goes on with them. Who has the planet follows from them.
    const had = planet.owner in held || planet.owner in shares;
    const next = { shares: shown.shares, owner: ownerAfter(planet.owner, shares, had) };
    if (atOnce && work) {
      // One and the same drag.
      const { turn: same } = work.steps.pop()!;
      const before = last(work.steps)?.state ?? work.base;
      const planets = systemOf(p).planets.map((q) => (q.id === id ? { ...q, ...next } : q));
      const state = { ...(systemOf(p) as SystemState), planets };
      if (!equal(before, state)) work.steps.push({ state, turn: same });
      else if (!work.steps.length) p.work.delete('system');
      return dropIfNothing(p, 'system');
    }
    patchPlanet(p, id, next, () => {});
  }

  /* The builders. */

  const PARTS = ['name', 'commander', 'faction', 'ships'] as const;

  function followWithBuilder(p: Person) {
    const { session } = p;
    if (!session) return;
    if (typeof session.start === 'string') {
      const live = liveLook(p, session.planet);
      const untouched = session.start === session.draft || session.draft === live;
      if (live !== undefined && untouched) session.start = session.draft = live;
      return;
    }
    const live = fleetOf(p);
    const [start, draft] = [session.start, session.draft as Fitting];
    for (const part of PARTS) {
      if (!equal(start[part], draft[part]) && !equal(draft[part], live[part])) continue;
      if (equal(start[part], live[part])) continue;
      Object.assign(start, { [part]: live[part] });
      session.start = { ...start };
      session.draft = { ...draft, ...(session.draft as Fitting), [part]: live[part] };
    }
    if (equal(start.ships, live.ships)) session.total = live.total;
  }
  const liveLook = (p: Person, id: string) => {
    const planet = p.system().planets.find((q) => q.id === id);
    return planet && lookOf(planetSurface(planet));
  };

  function build(p: Person, session: Session) {
    const { builder, setBuilder } = p.ui();
    if (!builder) throw new Error(`${say}: the builder closed by itself`);
    const roll = upTo(10);
    if (roll === 0) {
      say += ' leaves the builder';
      p.session = null;
      return setBuilder(null);
    }
    if (roll < 4) {
      say += ' uses the design';
      return finish(p, session);
    }
    say += ' goes on building';
    if (builder.kind === 'planet') {
      const key = of(['waterLevel', 'clouds'] as const);
      const appearance = { ...builder.draft.appearance, [key]: of([0, 0.25, 0.5]) };
      setBuilder({ ...builder, draft: { ...builder.draft, appearance } } as OpenBuilder);
      session.draft = lookOf(appearance);
      return;
    }
    const draft = session.draft as Fitting;
    if (upTo(3)) {
      const next = refit(p, builder.draft.composition, draft.ships);
      const { list: composition } = next;
      setBuilder({ ...builder, draft: { ...builder.draft, composition } });
      session.draft = { ...draft, ships: next.ships };
    } else {
      const part = of(['name', 'commander'] as const);
      const value = word();
      setBuilder({ ...builder, draft: { ...builder.draft, [part]: value } });
      session.draft = { ...draft, [part]: value };
    }
  }

  function finish(p: Person, session: Session) {
    p.session = null;
    const { start, draft } = session;
    const act = () => p.actions.finishBuilder();
    if (typeof start === 'string') {
      const live = liveLook(p, session.planet);
      if (live === undefined) return p.ui().setBuilder(null);
      const changed = start !== draft && draft !== live;
      const from = (look: string) => {
        const state = systemOf(p);
        const planets = state.planets.map((q) => (q.id === session.planet ? { ...q, look } : q));
        return { ...state, planets };
      };
      const next = changed ? from(String(draft)) : systemOf(p);
      return meet(p, 'system', next, changed && start !== live ? from(start) : null, act);
    }
    const live = fleetOf(p);
    const now = draft as Fitting;
    const mine = PARTS.filter((k) => !equal(start[k], now[k]) && !equal(now[k], live[k]));
    const met = mine.some((k) => !equal(start[k], live[k]));
    const from = met ? { ...live, ...start, total: session.total } : live;
    const next = { ...from, ...Object.fromEntries(mine.map((k) => [k, now[k]])) };
    if (mine.includes('ships')) next.total = totalAfter(from.ships, from.total, now.ships);
    meet(p, 'fleet', next, met ? from : null, act);
  }

  /** `from` is set if someone else changed the same: then it is as if this had been done first. */
  function meet(p: Person, kind: Kind, next: State, from: State | null, act: () => void) {
    if (!from) return edit(p, kind, next, act);
    expect(p.work.has(kind), `${say}: only without other work`).toBe(false);
    act();
    count('met in a builder');
    p.work.set(kind, { base: from, steps: [{ state: next, turn: ++turn }], asked: true });
    dropIfNothing(p, kind);
  }

  /* The connection. */

  function deliver(p: Person, messages: Message[]) {
    for (const { kind, row } of messages) {
      const stamp = String(row.updated_at);
      const at = age(kind, stamp);
      // Older news than what this person has already changes nothing.
      if (at > age(kind, p.known[kind].stamp)) news(p, kind, versions[kind][at]);
    }
    // They show together, so a builder never follows one that was not the last.
    followWithBuilder(p);
  }
  function readAll(p: Person) {
    for (const kind of KINDS) {
      if (newest(kind).stamp !== p.known[kind].stamp) news(p, kind, newest(kind));
    }
    followWithBuilder(p);
  }

  async function hear(p: Person) {
    const messages = p.mail.splice(0, 1 + upTo(4));
    if (!messages.length) return;
    // The first one shows at once, the others a moment later and together.
    messages.forEach((message) => p.hear(message));
    deliver(p, messages.slice(0, 1));
    check(p);
    if (!p.session && !upTo(3)) {
      const what = of(['commander', 'share', 'ships', 'undo'].filter(may));
      if (what) {
        say += ` and at once ${what}`;
        actions[what](p);
        check(p);
      }
    }
    await wait(99);
    deliver(p, messages.slice(1));
    await wait(1);
  }

  async function toggle(p: Person) {
    p.online = !p.online;
    if (!p.online) p.mail = [];
    p.connect(p.online);
    await wait(11_000);
    if (p.online) readAll(p);
  }

  /** Someone on an older version of the app, or in the database itself. */
  function fromElsewhere() {
    const planets = structuredClone(rowOf('system').planets) as Row[];
    const composition = structuredClone(rowOf('fleet').composition) as Row[];
    const missing = PLANETS.filter((id) => !planets.some((q) => q.id === id));
    const what = upTo(10);
    if (what === 0) return server.edit(TABLE.fleet, ID.fleet, { position_y: upTo(9) });
    if (what === 1) {
      const next = missing.length
        ? [...planets, oldPlanet(missing[0], random)]
        : planets.slice(0, 1);
      return server.edit(TABLE.system, ID.system, { planets: next });
    }
    if (what < 5) {
      const planet = of(planets);
      const { appearance } = PLANET_PRESETS[0];
      if (upTo(3)) planet.appearance = { ...appearance, waterLevel: of([0, 0.25, 0.5]) };
      else Object.assign(planet, { factionControl: undefined, ...oldShares(random) });
      return server.edit(TABLE.system, ID.system, { planets });
    }
    const before = newest('fleet').state as FleetState;
    if (upTo(5) === 0) {
      return server.edit(TABLE.fleet, ID.fleet, { composition: [], ship_count: of([90, 40]) });
    }
    if (upTo(2) && composition.length) of(composition).quantity = 1 + upTo(30);
    else if (upTo(2) && composition.length > 1) composition.splice(upTo(composition.length), 1);
    else composition.push(catalogShip(`odd-${upTo(3)}`, 1 + upTo(9)));
    const ships = readShips(composition);
    const ship_count = totalAfter(before.ships, before.total, ships);
    server.edit(TABLE.fleet, ID.fleet, { composition, ship_count });
  }

  /* Saving. */

  async function save(p: Person) {
    const works = [...p.work];
    const before = new Map(KINDS.map((kind) => [kind, structuredClone(rowOf(kind))]));
    const faults = new Map<Kind, Fault>(
      KINDS.map((kind) => [kind, may('faults') ? of(FAULTS) : 'none']),
    );
    server.intercept = ({ method, table }, go): Answer => {
      const kind = KINDS.find((k) => TABLE[k] === table);
      const fault = method === 'PATCH' && kind ? faults.get(kind) : 'none';
      if (fault === 'refused') return { status: 400, body: { code: '23514', message: 'no' } };
      if (fault === 'unreached') throw new TypeError('Failed to fetch');
      const answer = go();
      if (fault === 'unanswered') throw new TypeError('Failed to fetch');
      return answer;
    };
    const blocked = works.some(([, work]) => work.asked);
    const order = works.sort(([, a], [, b]) => (a.steps[0]?.turn ?? 0) - (b.steps[0]?.turn ?? 0));
    const start = new Map(KINDS.map((kind) => [kind, newest(kind)]));
    void p.store().saveAllChanges();
    await wait(50);
    server.intercept = null;
    let reload = false;
    const written = new Set<Kind>();
    for (const [kind, work] of blocked ? [] : order) {
      const shared = start.get(kind)!;
      if (work.sent) {
        if (shared.stamp !== p.known[kind].stamp) news(p, kind, shared);
        followWithBuilder(p);
        const left = p.work.get(kind);
        if (!left || left.asked) continue;
        delete left.sent;
      }
      if (!isOpen(work)) {
        p.work.delete(kind);
        continue;
      }
      const { state, turn: at } = last(work.steps)!;
      const fault = faults.get(kind)!;
      count(`a save with an end: ${fault}`);
      if (fault === 'refused') continue;
      const fits = shared.stamp === p.known[kind].stamp;
      if (fault === 'unreached' || fault === 'unanswered') {
        work.sent = { state, turn: at };
        if (fault === 'unanswered' && fits) written.add(kind);
        continue;
      }
      if (!fits) {
        reload = true;
        continue;
      }
      written.add(kind);
      p.work.delete(kind);
      p.known[kind] = newest(kind);
    }
    for (const kind of KINDS) {
      if (!written.has(kind)) {
        expect(newest(kind), `${say}: the ${kind} is not written`).toBe(start.get(kind));
        continue;
      }
      count('saved');
      const work = order.find(([k]) => k === kind)![1];
      const { state } = last(work.steps)!;
      expect(comparable(newest(kind).state), `${say}: what is stored of the ${kind}`).toEqual(
        comparable(state),
      );
      leavesTheRest(kind, before.get(kind)!, rowOf(kind), start.get(kind)!.state, state);
    }
    if (!reload) return;
    readAll(p);
    // The app makes sure that it missed nothing while it read everything again.
    if (p.online) await wait(11_000);
  }
  /** Whatever nobody changed is stored as it was, with all that the map does not know. */
  function leavesTheRest(kind: Kind, old: Row, row: Row, was: State, now: State) {
    if (!asksPlainly) return;
    if (!isFleetState(was) && !isFleetState(now)) {
      for (const planet of row.planets as Row[]) {
        const raw = (old.planets as Row[]).find((q) => q.id === planet.id)!;
        expect(planet.old, say).toEqual(raw.old);
        const [a, b] = [was, now].map((s) => s.planets.find((q) => q.id === planet.id));
        if (equal(a, b)) expect(planet, `${say}: the raw planet`).toEqual(raw);
      }
      return;
    }
    if (kind !== 'fleet') return;
    const [a, b] = [old, row].map((r) => (r.composition as Row[] | null) ?? []);
    const alike = (list: Row[], entry: Row) =>
      list.filter((e) => shipName(e) === shipName(entry)).length === 1;
    for (const entry of a) {
      if (!alike(a, entry) || !alike(b, entry)) continue;
      const next = b.find((e) => shipName(e) === shipName(entry))!;
      const same = Number(next.quantity) === Number(entry.quantity);
      expect(next, `${say}: the raw ship`).toEqual(
        same ? entry : { ...entry, quantity: next.quantity },
      );
    }
  }

  const may = (what: string) => !only || only.includes(what);
  const EDITS = ['rename', 'commander', 'move', 'ships', 'ships', 'ships', 'total', 'words', 'words', 'pick', 'share', 'share', 'hesitate', 'openBuilder', 'openBuilder'].filter(may); // prettier-ignore

  for (let move = 0; move < moves; move++) {
    await wait(1000);
    const p = of(people);
    say = `seed ${seed}, move ${move}, ${p.name}`;
    const conflict = p.store().conflicts[0];
    const roll = upTo(100);
    try {
      if (p.session && roll < 45) build(p, p.session);
      else if (!p.session && conflict && roll < 40) {
        const kind = conflict.kind as Kind;
        const mine = roll < 26;
        say += mine ? ` keeps their own ${kind}` : ` takes the other ${kind}`;
        p.store().resolveConflict(conflict, mine ? 'local' : 'remote');
        const work = p.work.get(kind)!;
        count(!mine ? 'took theirs' : isStuck(p, kind, work) ? 'could not keep' : 'kept');
        if (!mine) p.work.delete(kind);
        else if (!isStuck(p, kind, work)) {
          putOnTop(p, kind, work);
          work.asked = false;
          delete work.sent;
          if (!work.steps.length) p.work.delete(kind);
        }
      } else if (!p.session && roll < 60) {
        const what = of(EDITS);
        say += ` ${what}`;
        count(what);
        actions[what](p);
      } else if (roll < (p.session ? 95 : 74)) {
        say += ' hears of a change';
        await hear(p);
      } else if (p.session) continue;
      else if (roll < 82) {
        if (!may('undo')) continue;
        say += ' takes a step back';
        count('undo');
        actions.undo(p);
      } else if (roll < 84) {
        if (!may('revert')) continue;
        say += ' takes back everything about one';
        actions.revert(p);
      } else if (roll < 87) {
        if (!may('database')) continue;
        say += ' is elsewhere while the database is changed directly';
        fromElsewhere();
      } else if (roll < 90) {
        if (!may('offline')) continue;
        say += p.online ? ' loses the connection' : ' is back';
        await toggle(p);
      } else {
        say += ' saves';
        await save(p);
      }
      // Whatever was put back as it was follows the shared map again.
      p.actions.followMap();
      followWithBuilder(p);
      for (const q of people) check(q);
      trail.push(say);
    } catch (error) {
      if (error instanceof Error) error.message += `\n\n${trail.slice(-40).join('\n')}\n${say}`;
      throw error;
    }
  }
}

/**
 * People make and delete fleets while saves fail, answers get lost and the history of the map, which
 * is written separately, has gaps. Here it only matters what is there in the end.
 */
async function comeAndGo(seed: number, moves: number, seen: Record<string, number>) {
  const random = dice(seed);
  const { upTo, of } = random;
  const count = (what: string) => (seen[what] = (seen[what] ?? 0) + 1);
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  const trail: string[] = [];
  let say = '';
  reset(random);
  const there = () => server.tables.custom_fleets.map((row) => String(row.id));
  const made = new Set<string>();
  /** What someone chose to delete or to leave out. */
  const unwanted = new Set<string>();
  /** Deleted from the shared map, and not placed again since by someone who was asked. */
  const deleted = new Set<string>();
  const mayReturn = new Set<string>();
  const cameBack: string[] = [];
  const returned = new Set<string>();
  server.tell = (table, type, row) => {
    if (table !== TABLE.fleet) return;
    const id = String(row.id);
    if (type === 'DELETE') deleted.add(id);
    if (type === 'INSERT' && deleted.has(id)) {
      if (!mayReturn.has(id)) cameBack.push(id);
      deleted.delete(id);
      returned.add(id);
    }
    mayReturn.delete(id);
    for (const p of people) if (p.online) p.post.push({ type, row: structuredClone(row) });
  };
  for (const p of people) {
    Object.assign(p, { online: true, post: [], session: null });
    p.enter();
    p.connect(true);
  }
  await wait(11_000);

  async function save(p: Person, faults: boolean) {
    const fault = new Map(
      ['POST', 'PATCH', 'DELETE'].map((m) => [m, faults ? of(FAULTS) : 'none']),
    );
    const history = faults && upTo(2) === 0;
    server.intercept = ({ method, table }, go): Answer => {
      if (table === 'audit_logs' && history) return { status: 503, body: { message: 'no' } };
      const end = table === TABLE.fleet ? fault.get(method) : 'none';
      if (end === 'refused') return { status: 400, body: { code: '23514', message: 'no' } };
      if (end === 'unreached') throw new TypeError('Failed to fetch');
      const answer = go();
      if (end !== 'unanswered') return answer;
      count('unanswered');
      throw new TypeError('Failed to fetch');
    };
    void p.store().saveAllChanges();
    await wait(50);
    server.intercept = null;
    if (!p.store().isLoading) await wait(11_000);
  }

  function choose(p: Person, conflict: MapConflict, atLast = false) {
    const { id } = conflict;
    const deleting = p.store().pendingChanges.some((c) => c.id === id && c.change === 'deleted');
    const again = conflict.unsure && !atLast && upTo(2) === 0;
    if (conflict.unsure) {
      count(again ? 'placed again' : 'left out');
      say += again ? ` places ${id} again` : ` leaves ${id} out`;
      if (again) mayReturn.add(id);
      else unwanted.add(id);
    } else say += ` decides about ${id}`;
    // Whoever deleted something stands by it, and what is gone is let go.
    const mine = again || (!conflict.unsure && !conflict.deleted && !conflict.collision);
    p.store().resolveConflict(conflict, mine ? 'local' : 'remote');
    if (deleting) unwanted.add(id);
  }

  async function hear(p: Person, n: number) {
    for (const { type, row } of p.post.splice(0, n)) p.hearOf(type, row);
    await wait(150);
  }

  const isNew = ({ id }: { id: string }) => id !== ID.fleet;
  try {
    for (let move = 0; move < moves; move++) {
      await wait(1000);
      const p = of(people);
      say = `seed ${seed}, move ${move}, ${p.name}`;
      const roll = upTo(100);
      const own = p.store().fleets.filter(isNew);
      const [conflict] = p.store().conflicts;
      if (conflict && roll < 50) choose(p, conflict);
      else if (roll < 22) {
        const id = `new-${seed}-${move}`;
        say += ` makes ${id}`;
        await p.store().addCustomFleet({ ...p.fleet(), id, name: id });
        made.add(id);
        count('made');
      } else if (roll < 38 && own.length) {
        const fleet = of(own);
        say += ` deletes ${fleet.id}`;
        p.actions.remove({ kind: 'fleet', fleet });
        unwanted.add(fleet.id);
        count('deleted');
      } else if (roll < 46 && own.length) {
        const { id } = of(own);
        say += ` renames ${id}`;
        p.store().updateFleetStats(id, { name: of(['A', 'B', 'C']) });
      } else if (roll < 60) {
        say += ' hears of a change';
        await hear(p, 1 + upTo(4));
      } else if (roll < 68) {
        p.online = !p.online;
        say += p.online ? ' is back' : ' loses the connection';
        p.post = [];
        p.connect(p.online);
        await wait(11_000);
      } else {
        say += ' saves';
        await save(p, true);
      }
      expect(cameBack, `${say}: nothing comes back unless someone wants that`).toEqual([]);
      trail.push(say);
    }
    // In the end everybody is there, and saves until nothing is left.
    for (let round = 0; round < 12; round++) {
      for (const p of people) {
        say = `seed ${seed}, at the end, ${p.name}`;
        if (!p.online) {
          p.online = true;
          p.connect(true);
          await wait(11_000);
        }
        await hear(p, p.post.length);
        for (const conflict of p.store().conflicts.slice()) choose(p, conflict, true);
        await save(p, false);
        trail.push(say);
      }
    }
    expect(cameBack, 'nothing comes back unless someone wants that').toEqual([]);
    for (const id of made) {
      if (!unwanted.has(id)) expect(there(), `${id} is there`).toContain(id);
      else if (deleted.has(id)) expect(there(), `${id} is gone`).not.toContain(id);
    }
    for (const id of unwanted) {
      // It can be there only because someone chose to place it again after it was deleted.
      if (there().includes(id)) expect(returned.has(id), `${id} is still there`).toBe(true);
    }
    for (const p of people) {
      expect(p.store().pendingChanges, `${p.name} has nothing left to save`).toEqual([]);
      const ids = p.store().fleets.map((fleet) => fleet.id);
      expect(ids.sort(), `what ${p.name} sees`).toEqual(there().sort());
    }
  } catch (error) {
    if (error instanceof Error) error.message += `\n\n${trail.slice(-60).join('\n')}\n${say}`;
    throw error;
  }
}

describe('several people on one map', () => {
  const seeds = Number(process.env.SEEDS ?? 40);
  const from = Number(process.env.FROM ?? 1);
  // Only these are always the same games, so only of these is it known what they come to.
  const usual = !process.env.SEEDS && !process.env.FROM;
  it('shows, asks and saves what each of them chose, and nothing else', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const seen: Record<string, number> = {};
    for (let seed = from; seed < from + seeds; seed++) await play(seed, 250, seen);
    for (const p of people) p.leave();
    if (process.env.SEEDS) process.stdout.write(`${JSON.stringify(seen)}\n`);
    // It has to have come to every kind of move, or it would prove nothing.
    if (only || !usual) return;
    for (const what of ['kept', 'could not keep', 'took theirs', 'met in a builder', 'saved']) {
      expect(seen[what], what).toBeGreaterThan(10);
    }
    for (const end of ['none', 'refused', 'unreached', 'unanswered']) {
      expect(seen[`a save with an end: ${end}`], end).toBeGreaterThan(20);
    }
  }, 600_000);

  it('neither brings back what someone deleted nor loses what someone made', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const seen: Record<string, number> = {};
    for (let seed = from; seed < from + seeds; seed++) await comeAndGo(seed, 60, seen);
    for (const p of people) p.leave();
    if (process.env.SEEDS) process.stdout.write(`${JSON.stringify(seen)}\n`);
    if (!usual) return;
    for (const what of ['unanswered', 'placed again', 'left out', 'deleted', 'made']) {
      expect(seen[what], what).toBeGreaterThan(10);
    }
  }, 600_000);
});

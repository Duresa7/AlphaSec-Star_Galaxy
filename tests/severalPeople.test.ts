import { createClient } from '@supabase/supabase-js';
import { fireEvent, render, renderHook } from '@testing-library/react';
import { createElement } from 'react';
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
  placeOf,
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
 * their own, down to the live messages and the database client. Messages come late or not at all.
 * Saves are refused, never arrive, take long, get no answer, or arrive long after everyone gave up on
 * them. What everyone sees, what they are asked and what is stored is compared after every move with
 * a model that knows none of the app's code.
 *
 * What a person may expect, apart from what the model says about keeping one's own:
 *
 *   Undo          takes back the last thing they did. Once their work was put on top of a newer
 *                 version it is one thing, and taking it back leads to that version exactly.
 *   A save        nothing about the item changes from the moment it is sent until it is known what
 *                 became of it, whatever anyone tries. It counts as unsaved for as long. Everything
 *                 else goes on as usual, saving too.
 *   Its outcome   an answer tells, or after half a minute without one a look at the shared map. If
 *                 all they did is there, nothing is left to save. If not, all of it is still here,
 *                 step by step, and if the item is another by now, they are asked.
 *   Arriving late like any change by someone else: in sight, and a question if they did more since.
 *   In a builder  whatever they did not touch is as shared. The list of ships and the total are one
 *                 thing. If they and someone else changed the same thing, they are asked.
 *   An old tab    changes nothing.
 *
 * In a third game they also type into the real fields, several of one planet or fleet and while it is
 * being saved, and sometimes it cannot be found out who is saving. Then this holds as well:
 *
 *   Typed text    waits in its field and counts as soon as the outcome is known, each of them by
 *                 itself, next to everything that was typed before it. If someone else changed the
 *                 same item meanwhile, the person is asked, even if they typed what it once was.
 *   No name       nothing is sent. It ends like a save that was refused.
 *
 * LENIENT=1 lets an app take changes while it saves. Then each of them has to count: nothing chosen
 * may be gone in the end without a word.
 *
 * SEEDS=1 FROM=<seed> plays one game again. ONLY=share,save leaves out all other moves, and
 * ENDS=late,none all other ends of a save.
 */

const server = fakeSupabase({});
// An app from before the update does not say that it checks, and would be refused altogether.
server.guarded = !process.env.OLD;
/** Whose looks at a single planet or fleet get no answer: at once, or not until they give up. */
const cutOff = new Map<string, 'lost' | 'stalled'>();
type Intercept = typeof server.intercept;
/** What happens to the requests of a game, and to those looks in any case. */
const intercept = (more: Intercept = null) => {
  server.intercept = (request, go) => {
    const { method, table, params, user } = request;
    const isItem = KINDS.some((kind) => TABLE[kind] === table);
    const looks = isItem && method === 'GET' && /^eq\./.test(params.get('id') ?? '');
    const how = looks && user && cutOff.get(user);
    if (how === 'lost') throw new TypeError('Failed to fetch');
    if (how) return new Promise(() => {});
    return more ? more(request, go) : go();
  };
};
/** Whose next save finds out nothing about who they are: it is told so, or there is no answer. */
const nameless = new Map<string, 'fails' | 'stalls'>();
/** How long a page waits to hear who is saving. */
const LOOKUP = 8000;
/** How long it takes until a page has looked what became of a save, with every try of it. */
const LOOKED = 16_000;
/** How long a page waits for the answer to a save. */
const PATIENCE = 15_000;
const FACTIONS = ['neutral', 'sith_empire', 'galactic_republic', 'hutt_cartel'];
const PLANETS = ['vhal', 'ord'];
/** Where things can stand. Two of these have more digits than the server gives back. */
const PLACES = [0, 92.27838767193818, -33.333333333333336];
const TAGS = ['Port', 'Mine', 'Dock', 'Gate'];
const ID = { system: 'pair', fleet: 'dawn' } as const;
const TABLE = { system: 'custom_systems', fleet: 'custom_fleets' } as const;
const KINDS: Kind[] = ['system', 'fleet'];
const CATALOG = ['republic-valor', 'republic-thranta', 'hutt-cruiser'];

interface Step {
  state: State;
  /** Later steps have higher numbers, whichever item they are about. */
  turn: number;
  /** The same field again within a moment is one step to take back. */
  again?: { field: string; at: number };
}
/** Unsaved work on one item: the shared version it is measured from, and every step since. */
interface Work {
  base: State;
  steps: Step[];
  /** Whether someone else changed the item, so that the person has to choose. */
  asked: boolean;
  /** The save it went out with, until it is known what became of that. */
  sent?: Sent;
}
interface Sent {
  state: State;
  turn: number;
  /** The version it was sent for. */
  stamp: string;
  phase: 'saving' | 'checking';
  until: number;
  /** What was sent first is looked for first. */
  place: number;
  /** Nothing goes out, because it was not found out who is saving. */
  nameless?: boolean;
}
/** What was typed into one field while its planet or fleet was being saved. */
interface Typed {
  kind: Kind;
  /** The planet it is about. */
  planet?: string;
  apply: (state: State) => State;
  field?: string;
}
/** A change on its way to the server and back. */
interface Flight {
  p: Person;
  kind: Kind;
  sent: Sent;
  answer?: Answer;
  /** The version it made, if it was stored. */
  made?: Version;
  /** What this person chose on top of it, and was told is all there is to it. */
  chosen?: State;
  /** Tells whoever waits, unless they were told something already. */
  reply?: (answer: Answer) => void;
  /** Told, but not yet by the model. */
  told?: 'answer' | 'nothing';
}
interface Version {
  stamp: string;
  state: State;
  stored: Row;
}
interface Message {
  kind: Kind;
  row: Row;
}
type Listener = (payload: unknown) => void;
type Fault = 'none' | 'refused' | 'unreached' | 'unanswered' | 'late' | 'slow';
const ALL: Fault[] = ['none', 'none', 'none', 'refused', 'unreached', 'unanswered', 'late', 'late', 'slow', 'slow']; // prettier-ignore
const ends = process.env.ENDS?.split(',');
const FAULTS = ALL.filter((end) => !ends || ends.includes(end));
/** What is open in a builder. `total` goes with the list in `start`. */
type Fitting = Pick<FleetState, 'name' | 'commander' | 'faction' | 'ships'>;
interface Session {
  kind: Kind;
  start: Fitting | string;
  total: number;
  draft: Fitting | string;
  planet: string;
  /** It was finished while the item was being saved. */
  waits?: boolean;
  /** That is over. */
  ready?: boolean;
}

/* ── One person ──────────────────────────────────────────── */

async function join(name: string) {
  vi.resetModules();
  let token = '';
  const { membersOnly } = await import('../src/lib/membersOnly');
  const client = createClient(URL_BASE, PUBLIC_KEY, {
    accessToken: async () => token,
    global: { fetch: membersOnly(PUBLIC_KEY, server.fetch, async () => {}) },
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
        getUser: async () => {
          const how = nameless.get(name);
          if (how === 'stalls') return new Promise(() => {});
          return how ? { data: { user: null }, error: new Error('no') } : { data: session };
        },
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
  const editors = await import('../src/components/map/core/editors');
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
  /** The fields of both looks, as they are in an open panel. */
  function Panel({ kind }: { kind: Kind }) {
    const { systems, fleets } = useGalaxyDataStore();
    if (kind === 'fleet') {
      const fleet = fleets.find(({ id }) => id === ID.fleet)!;
      return [editors.FleetNameFields, editors.FleetShipsFields].map((Fields, key) =>
        createElement(Fields, { key, fleet }),
      );
    }
    const { PlanetWorldFields, NotablePlacesField, PlanetRecordField } = editors;
    const { planets } = systems.find(({ id }) => id === ID.system)!;
    return planets.map((planet) =>
      createElement(
        'section',
        { key: planet.id, 'data-planet': planet.id },
        [PlanetWorldFields, NotablePlacesField, PlanetRecordField].map((Fields, key) =>
          createElement(Fields, { key, planet }),
        ),
      ),
    );
  }
  let leave = () => {};
  return {
    name,
    store,
    onChange: useGalaxyDataStore.subscribe,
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
    openPanel(kind: Kind) {
      const { container, unmount } = render(createElement(Panel, { kind }));
      return { kind, page: container, close: unmount, id: ++panels };
    },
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
    panel: null as { kind: Kind; page: HTMLElement; close: () => void; id: number } | null,
    /** What waits in fields, by field, also in those of a panel that was closed since. */
    typed: new Map<string, Typed>(),
    /** What can be changed again, before what waited for that counts. */
    opened: [] as Array<{ kind: Kind; sent: Sent }>,
  };
}
let panels = 0;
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
  const at = {
    ...{ position_x: PLACES[1], position_y: 0, position_z: PLACES[1] },
    ...{ marker_size: 2, created_by: 'ben' },
  };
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
  cutOff.clear();
  nameless.clear();
  intercept();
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
const lenient = Boolean(process.env.LENIENT);

async function play(seed: number, moves: number, seen: Record<string, number>, fields = false) {
  const random = dice(seed);
  const { upTo, of } = random;
  const count = (what: string) => (seen[what] = (seen[what] ?? 0) + 1);
  let clock = 0;
  const wait = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    clock += ms;
    people.forEach(giveUp);
  };
  const flights: Flight[] = [];
  /** What went wrong inside a request, where nobody would hear of it. */
  let broken: unknown;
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
      stored: structuredClone(rowOf(kind)),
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
    p.typed.clear();
    p.opened = [];
    p.panel?.close();
    p.panel = null;
    p.enter();
    p.connect(true);
  }
  await vi.advanceTimersByTimeAsync(11_000);
  for (const p of people) for (const kind of KINDS) p.known[kind] = newest(kind);

  /* What the model says. */

  const goal = (p: Person, kind: Kind): State =>
    last(p.work.get(kind)?.steps ?? [])?.state ?? p.known[kind].state;
  const isOpen = ({ base, steps, sent }: Work) =>
    Boolean(sent) || (steps.length > 0 && !equal(base, last(steps)!.state));
  const isStuck = (p: Person, kind: Kind, { base, steps }: Work) =>
    steps.length > 0 && worksOnNothing(base, last(steps)!.state, p.known[kind].state);

  /** Puts the work on top of the newest version. From then on it is one step. */
  function putOnTop(p: Person, kind: Kind, work: Work) {
    const theirs = p.known[kind].state;
    const final = last(work.steps);
    const state = final ? keepMine(work.base, final.state, theirs).state : theirs;
    work.steps = final && !equal(state, theirs) ? [{ state, turn: final.turn }] : [];
    work.base = theirs;
    if (!work.steps.length) p.work.delete(kind);
  }

  const isLocked = (p: Person, kind: Kind) => Boolean(p.work.get(kind)?.sent) && !lenient;

  function news(p: Person, kind: Kind, version: Version) {
    p.known[kind] = version;
    const flight = flights.find((f) => f.made === version && f.p === p && f.chosen);
    const work = p.work.get(kind);
    if (flight && !work) {
      const late = `${say}: an old save of the ${kind} undid what ${p.name} chose later`;
      expect(comparable(version.state), late).toEqual(comparable(flight.chosen));
    }
    if (!work) return;
    if (!work.sent) return meetNews(p, kind, work);
    // While it is being saved, the answer tells what became of it.
    if (work.sent.phase === 'checking') known(p, kind);
  }

  /** The shared version is not the one that this work was done on. */
  function meetNews(p: Person, kind: Kind, work: Work) {
    const theirs = p.known[kind].state;
    const all = last(work.steps)?.state ?? work.base;
    // Everything this person did is there, whoever did it.
    const done =
      equal(keepMine(work.base, all, theirs).state, theirs) &&
      !worksOnNothing(work.base, all, theirs);
    if (!isOpen(work) || done) p.work.delete(kind);
    else work.asked = true;
  }

  /** It is known what became of a save, by an answer or by the version that is there now. */
  function known(p: Person, kind: Kind) {
    const work = p.work.get(kind);
    const sent = work?.sent;
    if (!work || !sent) return;
    delete work.sent;
    const flight = flights.find((f) => f.sent === sent);
    const later = work.steps.filter((step) => step.turn > sent.turn);
    if (later.length) {
      // Only an app that takes changes while it saves comes here.
      const made = flight?.made;
      if (made && age(kind, p.known[kind].stamp) >= age(kind, made.stamp)) {
        Object.assign(work, { base: sent.state, steps: later });
        if (p.known[kind] === made) return dropNothing(p, kind, work);
      } else if (flight) flight.chosen = last(later)!.state;
    }
    if (p.known[kind].stamp !== sent.stamp) meetNews(p, kind, work);
    else dropNothing(p, kind, work);
    opened(p, kind, sent);
  }
  function dropNothing(p: Person, kind: Kind, work: Work) {
    if (!isOpen(work)) p.work.delete(kind);
  }

  /** What was finished in a builder meanwhile is done now, unless the design went on. */
  function opened(p: Person, kind: Kind, sent: Sent) {
    p.opened.push({ kind, sent });
    if (p.session?.waits && p.session.kind === kind) p.session.ready = true;
  }
  /** All that came together shows together, and only then does a builder go by it. */
  function shown(p: Person) {
    followWithBuilder(p);
    for (const { kind, sent } of p.opened.splice(0)) {
      const { stamp, state } = p.known[kind];
      const outrun = stamp !== sent.stamp && !equal(state, sent.state);
      for (const [field, typed] of [...p.typed].filter(([, t]) => t.kind === kind)) {
        p.typed.delete(field);
        count(outrun ? 'typed while someone else changed it' : 'typed while it was saved');
        if (outrun) typedOver(p, typed, sent.state);
        else edit(p, kind, typed.apply(goal(p, kind)), () => {}, typed.field);
        followWithBuilder(p);
      }
    }
    if (p.session?.ready) finish(p, p.session);
  }

  /** Someone typed this over what they had sent, and by now someone else changed that. */
  function typedOver(p: Person, { kind, planet, apply, field }: Typed, onScreen: State) {
    const theirs = p.known[kind].state;
    const work = p.work.get(kind);
    if (!work) {
      // It was typed over what they saw, which includes nothing newer about the same planet.
      let base = onScreen;
      if (!isFleetState(theirs) && !isFleetState(onScreen)) {
        if (!theirs.planets.some(({ id }) => id === planet)) return;
        const seen = onScreen.planets.find(({ id }) => id === planet)!;
        base = { ...theirs, planets: theirs.planets.map((q) => (q.id === planet ? seen : q)) };
      }
      const next: Work = { base, steps: [], asked: true };
      addStep(next, apply(base), field);
      p.work.set(kind, next);
      return dropIfNothing(p, kind);
    }
    const now = goal(p, kind);
    const next = apply(now);
    if (equal(now, next)) return;
    work.asked = true;
    addStep(work, next, field);
    const kept = equal(work.base, next) ? theirs : keepMine(work.base, next, theirs).state;
    if (!equal(apply(kept), kept)) {
      // It is what this once was, so it has to be asked about as something they chose.
      count('typed what it once was');
      work.base = keepMine(next, now, work.base).state;
      work.steps = [{ state: next, turn: last(work.steps)?.turn ?? ++turn }];
    }
    dropIfNothing(p, kind);
  }

  /** In the order in which they were sent. */
  const inOrder = (p: Person) =>
    [...p.work].sort(([, a], [, b]) => (a.sent?.place ?? 0) - (b.sent?.place ?? 0));
  let places = 0;

  /** Nobody waits for an answer for ever. */
  function giveUp(p: Person) {
    for (const [kind, { sent }] of inOrder(p)) {
      if (sent?.phase !== 'saving' || clock < sent.until) continue;
      count('gave up waiting');
      if (sent.nameless) known(p, kind);
      else unanswered(p, kind, sent);
    }
    if (p.opened.length) shown(p);
  }
  function unanswered(p: Person, kind: Kind, sent: Sent) {
    sent.phase = 'checking';
    if (p.known[kind].stamp !== sent.stamp) known(p, kind);
  }

  /** What a look at the shared map says about a save that got no answer. */
  function look(p: Person, kind: Kind) {
    if (p.work.get(kind)?.sent?.phase !== 'checking') return;
    count('found out');
    if (newest(kind).stamp !== p.known[kind].stamp) news(p, kind, newest(kind));
    else known(p, kind);
    shown(p);
  }

  /** What an answer says about a save. */
  function hearBack({ p, kind, sent, answer, made, told }: Flight) {
    const work = p.work.get(kind);
    // Nobody listens any more once they gave up on it.
    if (work?.sent !== sent || sent.phase !== 'saving') return;
    if (told === 'nothing') return unanswered(p, kind, sent);
    if (answer!.status >= 400) return known(p, kind);
    if (!made) {
      // The server wanted it for another version, so it is looked for at once.
      unanswered(p, kind, sent);
      if (!cutOff.has(p.name)) look(p, kind);
      return;
    }
    if (age(kind, made.stamp) > age(kind, p.known[kind].stamp)) p.known[kind] = made;
    if (work.steps.some((step) => step.turn > sent.turn)) return known(p, kind);
    p.work.delete(kind);
    opened(p, kind, sent);
  }
  /** Everything that was answered by now. */
  function settle() {
    const told = flights.filter((f) => f.told);
    for (const flight of told) {
      hearBack(flight);
      shown(flight.p);
    }
    for (const flight of told) delete flight.told;
  }

  /** The last thing this person did, apart from what is being saved. */
  function lastOf(p: Person) {
    const turnOf = ([, { steps, sent }]: [Kind, Work]) => {
      const { turn: at = 0 } = last(steps) ?? {};
      return sent && (!lenient || at <= sent.turn) ? 0 : at;
    };
    const [entry] = [...p.work].sort((a, b) => turnOf(b) - turnOf(a));
    return entry && turnOf(entry) > 0 ? entry : undefined;
  }

  function addStep({ base, steps }: Work, state: State, field?: string) {
    const again = field ? { field, at: Date.now() } : undefined;
    const before = last(steps);
    if (field && before?.again?.field === field && before.turn === turn) {
      if (Date.now() - before.again.at <= 600) steps.pop();
      if (equal(last(steps)?.state ?? base, state)) return;
    }
    steps.push({ state, turn: ++turn, again });
  }

  function edit(p: Person, kind: Kind, next: State, act: () => void, field?: string) {
    const before = goal(p, kind);
    act();
    if (isLocked(p, kind)) return count('refused while it was saved');
    if (equal(before, next)) return;
    const work = p.work.get(kind) ?? { base: p.known[kind].state, steps: [], asked: false };
    addStep(work, next, field);
    p.work.set(kind, work);
    dropIfNothing(p, kind);
  }

  /** Work that came to nothing while the shared version moved on leaves nothing behind. */
  function dropIfNothing(p: Person, kind: Kind) {
    const work = p.work.get(kind);
    if (work?.asked && !isOpen(work)) p.work.delete(kind);
  }

  function check(p: Person) {
    if (broken) throw broken;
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
      if (!lenient) {
        const lock = p.store().pendingChanges.find((c) => c.kind === kind)?.lock;
        expect(lock, `${where}: whether it is being saved`).toBe(work?.sent?.phase);
      }
      if (!work || !conflict) continue;
      expect(conflict.deleted, `${where}: whether a changed planet is gone`).toBe(
        isStuck(p, kind, work),
      );
      if (!asksPlainly || !work.steps.length) continue;
      const { replaced } = keepMine(work.base, last(work.steps)!.state, p.known[kind].state);
      const says = told(conflict);
      expect(says, `${where}: what the question says is replaced`).toEqual(replaced);
    }
    // An app that takes changes while it saves may well let nobody undo them until then.
    if (asksPlainly && !lenient) {
      expect(p.store().canUndo, `${say}: whether ${p.name} can undo`).toBe(Boolean(lastOf(p)));
    }
    expect(p.system().faction, `${say}: the marker follows the first planet`).toBe(
      p.system().planets[0].faction,
    );
  }
  const told = ({ clashes = [] }: MapConflict) =>
    clashes.map((clash) =>
      'planet' in clash ? `${clash.about} ${idOf(clash.planet)}` : clash.about,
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
    const { addCatalogShip, addOrIncrementCustomShipEntry } = p.ships;
    const replaceShip = (next: FleetShipEntry | null) =>
      list.flatMap((e) => (e === entry ? (next ?? []) : e));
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
      return { list: replaceShip({ ...entry, quantity: n }), ships: swap(n) };
    }
    if (what < 6 && entry) return { list: replaceShip(null), ships: swap(null) };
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
      const [x, z] = [PLACES[upTo(3)], PLACES[upTo(3)]];
      const at = placeOf(x, z);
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
      const found = lastOf(p);
      // Pressed all the same, it does nothing.
      p.store().undo();
      if (!found) return;
      const [kind, work] = found;
      work.steps.pop();
      if (!work.steps.length && !work.sent) p.work.delete(kind);
      else dropIfNothing(p, kind);
    },
    type: typeInto,
    revert(p) {
      const all = upTo(3) === 0;
      const kind = of(KINDS);
      if (all) void p.store().discardAllChanges();
      else p.store().revertChange(kind, ID[kind]);
      for (const k of all ? KINDS : [kind]) {
        const work = p.work.get(k);
        if (!work?.sent) p.work.delete(k);
        else work.steps = work.steps.filter((step) => step.turn <= work.sent!.turn);
      }
    },
  };

  /** Types into some fields of a panel, which can be closed again before that counts. */
  function typeInto(p: Person) {
    const locked = KINDS.filter((k) => isLocked(p, k));
    const kind = locked.length && upTo(5) ? of(locked) : of(KINDS);
    if (p.panel?.kind !== kind || upTo(2)) {
      p.panel?.close();
      p.panel = p.openPanel(kind);
    }
    for (let left = 1 + upTo(3); left > 0; left--) {
      // Otherwise the same field twice would be one step.
      vi.setSystemTime(Date.now() + 1000);
      if (kind === 'fleet') typeAboutFleet(p, p.panel.page);
      else typeAboutPlanet(p, p.panel.page);
    }
    if (upTo(3)) return;
    p.panel.close();
    p.panel = null;
  }
  function typeAboutFleet(p: Person, page: HTMLElement) {
    const list = p.fleet().composition ?? [];
    const what = of(['Name', 'Commander', 'ships', 'ships', 'ships', 'ships']);
    if (what !== 'ships') {
      const key = what === 'Name' ? 'name' : 'commander';
      const value = word();
      const apply = (state: State): State => ({ ...state, [key]: value });
      return typeIn(p, page, what, value, { kind: 'fleet', apply, field: key });
    }
    if (!list.length) {
      const total = of([90, 80, 7]);
      const apply = (state: State): State => ({ ...(state as FleetState), ships: [], total });
      const typed: Typed = { kind: 'fleet', apply, field: 'shipCount' };
      return typeIn(p, page, 'Ships in total', String(total), typed);
    }
    const at = upTo(list.length);
    const ship = shipName(list[at]);
    // Of two entries for one ship this could not say which is which.
    if (list.filter((entry) => shipName(entry) === ship).length > 1) return;
    const n = of([12, 5, 2, 20 + upTo(9)]);
    const apply = (state: State): State => {
      const { ships, total } = state as FleetState;
      const next = ships.some((s) => s.ship === ship)
        ? ships.map((s) => (s.ship === ship ? { ship, n } : s))
        : [...ships, { ship, n }];
      return { ...(state as FleetState), ships: next, total: totalAfter(ships, total, next) };
    };
    const input = page.querySelectorAll<HTMLInputElement>('.p-ships li input')[at];
    typeIn(p, page, input, String(n), { kind: 'fleet', apply });
  }
  function typeAboutPlanet(p: Person, page: HTMLElement) {
    const { id, ...planet } = of(systemOf(p).planets);
    const section = page.querySelector<HTMLElement>(`[data-planet="${id}"]`)!;
    const change = (next: (q: PlanetState) => PlanetState) => (state: State) => {
      const { planets, ...rest } = state as SystemState;
      return { ...rest, planets: planets.map((q) => (q.id === id ? next(q) : q)) };
    };
    const what = of(['record', 'climate', 'notable'] as const);
    if (what === 'record') {
      const record = word();
      const apply = change((q) => ({ ...q, record }));
      const typed: Typed = { kind: 'system', planet: id, apply, field: `${id} record` };
      return typeIn(p, section, 'Planetary record', record, typed);
    }
    const tag = of(TAGS);
    const add = (list: string[]) => (list.includes(tag) ? list : [...list, tag]);
    const label = what === 'climate' ? 'Climate' : 'Points of interest';
    const typed: Typed = {
      ...{ kind: 'system', planet: id, field: what === 'climate' ? `${id} climate` : undefined },
      apply: change((q) => ({ ...q, [what]: add(q[what]) })),
    };
    typeIn(p, section, label, tag, typed, planet[what].includes(tag));
  }
  function typeIn(
    p: Person,
    page: HTMLElement,
    where: string | HTMLInputElement,
    value: string,
    typed: Typed,
    isThere = false,
  ) {
    const label = [...page.querySelectorAll('label')].find((l) => l.textContent === where);
    const input =
      typeof where !== 'string'
        ? where
        : label
          ? page.querySelector<HTMLInputElement>(`[id="${label.htmlFor}"]`)
          : page.querySelector<HTMLInputElement>(`input[aria-label="${where}"]`);
    if (!input) throw new Error(`${say}: no field for ${String(where)}`);
    const name = `${p.panel?.id} ${typed.planet} ${typeof where === 'string' ? where : input.getAttribute('aria-label')}`;
    say += `, ${typeof where === 'string' ? where : input.getAttribute('aria-label')} ${value}`;
    // Typed over what still waits there, it is as if that had never been typed.
    p.typed.delete(name);
    const shown = goal(p, typed.kind);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
    if (isThere || equal(typed.apply(shown), shown)) return;
    if (!isLocked(p, typed.kind))
      return edit(p, typed.kind, typed.apply(shown), () => {}, typed.field);
    count('waits in its field');
    p.typed.set(name, typed);
  }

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
    if (isLocked(p, 'system')) return count('refused while it was saved');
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
  /** What two people can both have changed: the ships are a list and a total. */
  const part = (fit: Fitting, total: number, key: (typeof PARTS)[number]) =>
    key === 'ships' ? { ships: fit.ships, total } : fit[key];
  /** What was changed in the builder, and what on the map since it was opened. */
  function compareFit(session: Session, live: FleetState) {
    const [start, draft] = [session.start as Fitting, session.draft as Fitting];
    const total = totalAfter(start.ships, session.total, draft.ships);
    return {
      mine: PARTS.filter(
        (key) =>
          !equal(part(start, session.total, key), part(draft, total, key)) &&
          !equal(part(draft, total, key), part(live, live.total, key)),
      ),
      theirs: PARTS.filter(
        (key) => !equal(part(start, session.total, key), part(live, live.total, key)),
      ),
    };
  }

  function followWithBuilder(p: Person) {
    const { session } = p;
    if (!session) return;
    if (typeof session.start === 'string') {
      const live = liveLook(p, session.planet);
      const untouched = session.start === session.draft || session.draft === live;
      if (live === undefined || !untouched || session.start === live) return;
      session.start = session.draft = live;
      return;
    }
    const live = fleetOf(p);
    const { mine, theirs } = compareFit(session, live);
    for (const key of theirs.filter((k) => !mine.includes(k))) {
      session.start = { ...(session.start as Fitting), [key]: live[key] };
      session.draft = { ...(session.draft as Fitting), [key]: live[key] };
      if (key === 'ships') session.total = live.total;
    }
  }
  /** How a planet looks to this person by now. One without a look of its own has that of its type. */
  const liveLook = (p: Person, id: string) => {
    const look = systemOf(p).planets.find((q) => q.id === id)?.look;
    const { planets } = p.system();
    const bare = { ...planets[0], ...planets.find((q) => q.id === id), appearance: undefined };
    return look === 'plain' ? lookOf(planetSurface(bare)) : look;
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
      if (!isLocked(p, session.kind)) return finish(p, session);
      p.actions.finishBuilder();
      session.waits = true;
      return count('finished while it was saved');
    }
    say += ' goes on building';
    session.waits = false;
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
    const { mine, theirs } = compareFit(session, live);
    const met = mine.some((k) => theirs.includes(k));
    const from = met ? { ...live, ...start, total: session.total } : live;
    const next = { ...from, ...Object.fromEntries(mine.map((k) => [k, now[k]])) };
    if (mine.includes('ships')) next.total = totalAfter(from.ships, from.total, now.ships);
    meet(p, 'fleet', next, met ? from : null, act);
  }

  /** `from` is set if someone else changed the same: then it is as if this had been done first. */
  function meet(p: Person, kind: Kind, next: State, from: State | null, act: () => void) {
    if (!from) return edit(p, kind, next, act);
    const work = p.work.get(kind);
    act();
    count('met in a builder');
    if (work) {
      // Only something they typed before that can have come first.
      expect(fields, `${say}: only without other work`).toBe(true);
      const { state } = keepMine(from, next, goal(p, kind));
      if (equal(state, goal(p, kind))) return;
      addStep(work, state);
      work.asked = true;
      return dropIfNothing(p, kind);
    }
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
    shown(p);
  }
  function readAll(p: Person) {
    for (const kind of KINDS) {
      if (newest(kind).stamp !== p.known[kind].stamp) news(p, kind, newest(kind));
    }
    shown(p);
  }

  async function hear(p: Person) {
    // Not in the very moment in which they stop waiting for an answer.
    if ([...p.work.values()].some(({ sent }) => sent && Math.abs(sent.until - clock) < 200)) return;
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
        if (fields) vi.setSystemTime(Date.now() + 1000);
        actions[what](p);
        check(p);
      }
    }
    await wait(99);
    deliver(p, messages.slice(1));
    await wait(1);
  }

  async function toggle(p: Person) {
    // Else a save could end in the same seconds in which they catch up, and either could be first.
    if ([...p.work.values()].some(({ sent }) => sent?.nameless)) await wait(LOOKUP);
    p.online = !p.online;
    if (!p.online) p.mail = [];
    p.connect(p.online);
    await wait(11_000);
    if (p.online) readAll(p);
  }

  /** A tab from before the update saves whole rows as it saw them some time ago. */
  async function oldTab(p: Person) {
    if (!server.guarded) return;
    const kind = of(KINDS);
    const before = structuredClone(server.tables);
    const { stored } = versions[kind][upTo(versions[kind].length)];
    const { access_token } = server.session(p.name);
    const answer = await server.fetch(`${URL_BASE}/rest/v1/${TABLE[kind]}?on_conflict=id`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${access_token}`,
        Prefer: 'resolution=merge-duplicates',
        'X-Client-Info': 'supabase-js-web/2.95.0',
      },
      body: JSON.stringify([{ ...stored, position_x: PLACES[upTo(3)] }]),
    });
    expect(answer.ok, `${say}: is taken`).toBe(false);
    expect(server.tables, `${say}: changes nothing`).toEqual(before);
    count('an old tab');
  }

  /** The database itself is changed, by hand or by something else than the map. */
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
    // A total without a list is as much someone's work as a list.
    if (upTo(5) === 0 || (!composition.length && upTo(4))) {
      return server.edit(TABLE.fleet, ID.fleet, { composition: [], ship_count: of([90, 40, 7]) });
    }
    if (upTo(2) && composition.length) of(composition).quantity = 1 + upTo(30);
    else if (upTo(2) && composition.length > 1) composition.splice(upTo(composition.length), 1);
    else composition.push(catalogShip(`odd-${upTo(3)}`, 1 + upTo(9)));
    const ships = readShips(composition);
    const ship_count = totalAfter(before.ships, before.total, ships);
    server.edit(TABLE.fleet, ID.fleet, { composition, ship_count });
  }

  /* Saving. */

  /** The server takes it, or not, whenever it gets there. */
  function arrive(flight: Flight, go: () => Answer) {
    const { p, kind, sent } = flight;
    const [was, row] = [newest(kind), structuredClone(rowOf(kind))];
    flight.answer = go();
    const now = newest(kind);
    if (now === was) return;
    flight.made = now;
    count('saved');
    const work = p.work.get(kind);
    if (work?.sent !== sent) count(work ? 'arrived late, with work on it' : 'arrived late');
    try {
      const where = `${say}: the ${kind} of ${p.name}`;
      expect(was.stamp, `${where} replaces only what they saw`).toBe(sent.stamp);
      expect(comparable(now.state), `${where} as it is stored`).toEqual(comparable(sent.state));
      leavesTheRest(kind, row, rowOf(kind), was.state, sent.state);
    } catch (error) {
      broken ??= error;
    }
  }

  const waiting = new Map<Flight, () => Answer>();
  function put(flight: Flight, go: () => Answer, fault: Fault): Answer | Promise<Answer> {
    const { p } = flight;
    flights.push(flight);
    const lose = () => {
      flight.told = 'nothing';
      return new TypeError('Failed to fetch');
    };
    if (fault !== 'none' && fault !== 'refused') cutOff.set(p.name, of(['lost', 'stalled']));
    if (fault === 'refused')
      flight.answer = { status: 400, body: { code: '23514', message: 'no' } };
    if (fault === 'none' || fault === 'unanswered') arrive(flight, go);
    if (fault === 'none' || fault === 'refused') {
      flight.told = 'answer';
      return flight.answer!;
    }
    if (fault === 'unanswered' || fault === 'unreached') throw lose();
    waiting.set(flight, go);
    if (fault === 'late') throw lose();
    return new Promise((resolve) => (flight.reply = resolve));
  }

  /** Something that is on its way gets a step further. */
  async function goOn() {
    const flight = of([...waiting.keys()]);
    const { p, kind, sent, reply } = flight;
    // Mostly not before everyone has given up on it.
    if (!reply && p.work.get(kind)?.sent === sent) {
      say += ` waits, and ${p.name} looks again`;
      if (upTo(6) && !isAnyone(p, 'saving')) return lookAgain(p);
    }
    say += ` waits, and the ${kind} of ${p.name} gets further`;
    if (!flight.answer) arrive(flight, waiting.get(flight)!);
    if (reply && upTo(3) === 0) return;
    waiting.delete(flight);
    if (!reply) return;
    count('answered slowly');
    flight.told = 'answer';
    reply(flight.answer!);
    await wait(50);
    settle();
  }

  const isAnyone = (p: Person, phase: Sent['phase']) =>
    [...p.work.values()].some(({ sent }) => sent?.phase === phase);

  /** The connection is back, so it can be found out what became of the last save. */
  async function lookAgain(p: Person) {
    cutOff.delete(p.name);
    if (!isAnyone(p, 'checking')) return;
    // A look that stalled has to end first, so either of two items can be known before the other.
    const found: Kind[] = [];
    const stop = p.onChange(({ pendingChanges }) => {
      for (const [kind, { sent }] of inOrder(p)) {
        const isKnown = !pendingChanges.some((c) => c.kind === kind && c.lock);
        if (sent && isKnown && !found.includes(kind)) found.push(kind);
      }
    });
    await wait(LOOKED);
    stop();
    for (const kind of new Set([...found, ...KINDS])) look(p, kind);
  }

  async function save(p: Person) {
    if (upTo(2) && !isAnyone(p, 'saving')) await lookAgain(p);
    const before = KINDS.map(newest);
    const blocked = [...p.work.values()].some((work) => work.asked);
    const lookup = fields && may('nameless') && !upTo(4) ? of(['fails', 'stalls'] as const) : null;
    // Whatever was begun first goes first.
    const begun = [...p.work].sort(
      ([, a], [, b]) => (a.steps[0]?.turn ?? 0) - (b.steps[0]?.turn ?? 0),
    );
    for (const [kind, work] of blocked ? [] : begun) {
      if (work.sent) continue;
      if (!isOpen(work)) {
        p.work.delete(kind);
        continue;
      }
      const { state, turn: at } = last(work.steps)!;
      const { stamp } = p.known[kind];
      const until = clock + (lookup === 'stalls' ? LOOKUP : PATIENCE);
      work.sent = {
        state,
        turn: at,
        stamp,
        phase: 'saving',
        until,
        place: ++places,
        nameless: lookup !== null,
      };
    }
    const sending = KINDS.flatMap((kind) => {
      const sent = p.work.get(kind)?.sent;
      const isNew = sent?.until === clock + PATIENCE && !flights.some((f) => f.sent === sent);
      return isNew && !sent.nameless ? [{ kind, sent }] : [];
    });
    if (lookup) {
      count(`who saves: ${lookup}`);
      nameless.set(p.name, lookup);
    }
    intercept(({ method, table }, go) => {
      const kind = KINDS.find((k) => TABLE[k] === table);
      const next = sending.find((s) => s.kind === kind);
      if (method !== 'PATCH' || !next) return go();
      sending.splice(sending.indexOf(next), 1);
      const fault = may('faults') ? of(FAULTS) : 'none';
      count(`a save with an end: ${fault}`);
      return put({ p, ...next }, go, fault);
    });
    void p.store().saveAllChanges();
    nameless.delete(p.name);
    await wait(50);
    if (lookup === 'fails') {
      for (const [kind, { sent }] of inOrder(p)) {
        if (sent?.nameless && sent.until === clock - 50 + PATIENCE) known(p, kind);
      }
      shown(p);
    }
    intercept();
    expect(sending, `${say}: everything is sent`).toEqual([]);
    settle();
    for (const [i, kind] of KINDS.entries()) {
      if (flights.some((f) => f.made && f.made === newest(kind))) continue;
      expect(newest(kind), `${say}: the ${kind} is not written`).toBe(before[i]);
    }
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
  const EDITS = ['rename', 'commander', 'move', 'ships', 'ships', 'ships', 'total', 'words', 'words', 'pick', 'share', 'share', 'hesitate', 'openBuilder', 'openBuilder', ...(fields ? ['type', 'type', 'type', 'type', 'type', 'type'] : [])].filter(may); // prettier-ignore

  for (let move = 0; move < moves; move++) {
    await wait(1000);
    const p = of(people);
    say = `seed ${seed}, move ${move}, ${p.name}`;
    const conflict = p.store().conflicts[0];
    const roll = upTo(100);
    try {
      if (waiting.size && upTo(5) === 0) await goOn();
      else if (p.session && roll < 45) build(p, p.session);
      else if (!p.session && conflict && roll < 40) {
        const kind = conflict.kind as Kind;
        const mine = roll < 26;
        say += mine ? ` keeps their own ${kind}` : ` takes the other ${kind}`;
        p.store().resolveConflict(conflict, mine ? 'local' : 'remote');
        const work = p.work.get(kind)!;
        count(!mine ? 'took theirs' : isStuck(p, kind, work) ? 'could not keep' : 'kept');
        if (!mine) p.work.delete(kind);
        else if (!isStuck(p, kind, work)) {
          work.asked = false;
          putOnTop(p, kind, work);
        }
      } else if (!p.session && roll < 60) {
        const what = of(EDITS);
        say += ` ${what}`;
        count(what);
        // Not in the moment in which something they typed earlier has just counted.
        if (fields) vi.setSystemTime(Date.now() + 1000);
        actions[what](p);
      } else if (roll < (p.session ? 85 : 74)) {
        say += ' hears of a change';
        await hear(p);
      } else if (p.session) {
        if (!may('database')) continue;
        say += ' is building while the database is changed directly';
        fromElsewhere();
      } else if (roll < 82) {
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
        if (upTo(4) === 0) {
          say += ' saves in an old tab';
          await oldTab(p);
        } else {
          say += ' is elsewhere while the database is changed directly';
          fromElsewhere();
        }
      } else if (roll < 90) {
        if (!may('offline')) continue;
        if (upTo(2) && isAnyone(p, 'checking') && !isAnyone(p, 'saving')) {
          say += ' can look again';
          await lookAgain(p);
        } else {
          say += p.online ? ' loses the connection' : ' is back';
          await toggle(p);
        }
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
  /** What someone chose to delete, to leave out or not to make after all, and who. */
  const against = new Set<string>();
  const oppose = (p: Person, id: string) => against.add(`${p.name} ${id}`);
  const isUnwanted = (id: string) => people.some((p) => against.has(`${p.name} ${id}`));
  /** Deleted from the shared map, and not placed again since by someone who was asked. */
  const deleted = new Set<string>();
  const mayReturn = new Set<string>();
  /** Someone was asked and wants it there. That holds for whatever they send next. */
  const placedAgain = new Set<string>();
  const sentTwice = new Set<string>();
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
    for (const p of people) if (p.online) p.post.push({ type, row: structuredClone(row) });
  };
  for (const p of people) {
    Object.assign(p, { online: true, post: [], session: null });
    p.enter();
    p.connect(true);
  }
  await wait(11_000);

  /** What is still on its way to the server, or its answer on the way back. */
  const waiting: Array<() => void> = [];
  function goOn() {
    const [next] = waiting.splice(upTo(waiting.length), 1);
    say += ' waits, and something gets there';
    next();
  }

  async function save(p: Person, faults: boolean) {
    const fault = new Map<string, Fault>(
      ['POST', 'PATCH', 'DELETE'].map((m) => [m, faults ? of(FAULTS) : 'none']),
    );
    const history = faults && upTo(2) === 0;
    if (faults && upTo(2)) cutOff.set(p.name, of(['lost', 'stalled']));
    else cutOff.delete(p.name);
    intercept(({ method, table, params, body }, go) => {
      if (table === 'audit_logs' && history) return { status: 503, body: { message: 'no' } };
      const end = table === TABLE.fleet ? fault.get(method) : 'none';
      const lost = new TypeError('Failed to fetch');
      if (end === 'refused') return { status: 400, body: { code: '23514', message: 'no' } };
      if (end === 'unreached') throw lost;
      const id = String(params.get('id')?.replace('eq.', '') ?? (body as Row | undefined)?.id);
      const wanted = method === 'POST' && placedAgain.has(id);
      if (wanted) sentTwice.add(id);
      /** Whoever sent it chose this once, and it shows, whatever they chose since. */
      const arrive = () => {
        const before = there();
        // Once a look did not find it, only a live message tells that something new arrived after all.
        const isWaitedFor = p.store().pendingChanges.some((c) => c.id === id && c.lock);
        // The same goes for what was sent before or after it was placed again.
        if (method === 'POST' && (!isWaitedFor || wanted || sentTwice.has(id))) {
          mayReturn.add(id);
          returned.add(id);
        }
        if (wanted) placedAgain.delete(id);
        const answer = go();
        mayReturn.delete(id);
        if (before.includes(id) && !there().includes(id)) oppose(p, id);
        return answer;
      };
      if (end === 'late') {
        waiting.push(() => {
          count('arrived late');
          arrive();
        });
        throw lost;
      }
      if (end === 'slow') {
        return new Promise((resolve) => {
          waiting.push(() => {
            const answer = arrive();
            if (upTo(2)) resolve(answer);
            else waiting.push(() => resolve(answer));
          });
        });
      }
      const answer = table === TABLE.fleet && method !== 'GET' ? arrive() : go();
      if (end !== 'unanswered') return answer;
      count('unanswered');
      throw lost;
    });
    void p.store().saveAllChanges();
    await wait(of([50, 8000]));
    intercept();
    if (upTo(2) || !faults) await wait(LOOKED);
  }

  function choose(p: Person, conflict: MapConflict, atLast = false) {
    const { id } = conflict;
    const deleting = p.store().pendingChanges.some((c) => c.id === id && c.change === 'deleted');
    const again = conflict.unsure && !atLast && upTo(2) === 0;
    if (conflict.unsure) {
      count(again ? 'placed again' : 'left out');
      say += again ? ` places ${id} again` : ` leaves ${id} out`;
      if (again) placedAgain.add(id);
      else oppose(p, id);
    } else say += ` decides about ${id}`;
    // Whoever deleted something stands by it, and what is gone is let go.
    const mine = again || (!conflict.unsure && !conflict.deleted && !conflict.collision);
    p.store().resolveConflict(conflict, mine ? 'local' : 'remote');
    if (deleting && !conflict.unsure) oppose(p, id);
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
      if (waiting.length && upTo(5) === 0) goOn();
      else if (conflict && roll < 50) choose(p, conflict);
      else if (roll < 22) {
        const id = `new-${seed}-${move}`;
        say += ` makes ${id}`;
        const position = p.fleet().position.clone().setX(PLACES[2]);
        await p.store().addCustomFleet({ ...p.fleet(), id, name: id, position });
        made.add(id);
        count('made');
      } else if (roll < 38 && own.length) {
        const fleet = of(own);
        say += ` deletes ${fleet.id}`;
        const isLocked = p.store().pendingChanges.some((c) => c.id === fleet.id && c.lock);
        p.actions.remove({ kind: 'fleet', fleet });
        const isGone = !p.store().fleets.some(({ id }) => id === fleet.id);
        expect(isGone, `${say}, unless it is being saved`).toBe(!isLocked);
        if (isGone) oppose(p, fleet.id);
        count(isGone ? 'deleted' : 'refused while it was saved');
      } else if (roll < 46 && own.length) {
        const { id } = of(own);
        say += ` renames ${id}`;
        p.store().updateFleetStats(id, { name: of(['A', 'B', 'C']) });
      } else if (roll < 52 && !conflict) {
        say += ' takes a step back';
        const before = new Set(own.map(({ id }) => id));
        p.actions.undo();
        const after = new Set(
          p
            .store()
            .fleets.filter(isNew)
            .map((fleet) => fleet.id),
        );
        // Nothing but what the map now shows says what this person wants.
        for (const id of before) if (!after.has(id)) oppose(p, id);
        // Taking back a deletion that arrived in the meantime changes nothing about it.
        for (const id of after) {
          if (!before.has(id) && !deleted.has(id)) against.delete(`${p.name} ${id}`);
        }
        if (after.size !== before.size) count('undone');
      } else if (roll < 62) {
        say += ' hears of a change';
        await hear(p, 1 + upTo(4));
      } else if (roll < 69) {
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
    // In the end all that was on its way is there, and so is everybody, saving until nothing is left.
    while (waiting.length) goOn();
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
      if (!isUnwanted(id)) expect(there(), `${id} is there`).toContain(id);
      else if (deleted.has(id)) expect(there(), `${id} is gone`).not.toContain(id);
    }
    for (const id of [...made].filter(isUnwanted)) {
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
    expect(seen['found out'], 'found out').toBeGreaterThan(20);
    expect(seen['an old tab'], 'an old tab').toBeGreaterThan(20);
    expect(seen['arrived late'], 'arrived late').toBeGreaterThan(0);
    for (const end of new Set(FAULTS)) {
      expect(seen[`a save with an end: ${end}`], end).toBeGreaterThan(20);
    }
    for (const what of [
      'refused while it was saved',
      'finished while it was saved',
      'gave up waiting',
      'arrived late, with work on it',
      'answered slowly',
    ]) {
      expect(seen[what], what).toBeGreaterThan(10);
    }
  }, 600_000);

  it('does the same for what they type into the fields, also when nobody knows who saves', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const seen: Record<string, number> = {};
    for (let seed = from; seed < from + seeds; seed++) await play(seed, 250, seen, true);
    for (const p of people) p.leave();
    if (process.env.SEEDS) process.stdout.write(`${JSON.stringify(seen)}\n`);
    if (only || !usual) return;
    for (const what of [
      'waits in its field',
      'typed while it was saved',
      'typed while someone else changed it',
      'who saves: fails',
      'who saves: stalls',
    ]) {
      expect(seen[what], what).toBeGreaterThan(10);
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
    for (const what of [
      'unanswered',
      'arrived late',
      'refused while it was saved',
      'placed again',
      'left out',
      'deleted',
      'made',
      'undone',
    ]) {
      expect(seen[what], what).toBeGreaterThan(10);
    }
  }, 600_000);
});

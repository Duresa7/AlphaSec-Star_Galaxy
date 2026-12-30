import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Fleet, FleetShipEntry, StarSystem } from '../src/types';
import { largestShare } from '../src/utils/factionControl';
import { fakeSupabase, PUBLIC_KEY, URL_BASE, type Row } from './support/fakeSupabase';

/*
 * Several people work on the same planet system and fleet at random, each with a map of their own,
 * and hear of each other late. They undo, revert, keep theirs or take the other version. What they
 * see and what gets saved is compared with a simple model: one flat list of values per item, where
 * whoever changed a value and kept it wins, and every other value is the newest shared one.
 */

type Kind = 'system' | 'fleet';
type Flat = Record<string, string | number>;
interface Share {
  planet: string;
  faction: string;
  value: number;
}
interface State {
  flat: Flat;
  /** Later steps have higher numbers, whichever item they are about. */
  turn: number;
  /** What was last done to who holds a planet. */
  held?: { planet: string; share?: Share; pick?: string };
  /** Who holds what after this step is known only once it shows, */
  loose?: boolean;
  /** and with that whether the step still makes a difference. */
  maybe?: boolean;
}
/** The unsaved work on one item: the shared version it began on, and what it looked like after each step. */
interface Work {
  base: Flat;
  states: State[];
}

const last = (work: Work | undefined) => work?.states[work.states.length - 1];

const server = fakeSupabase({});
const FACTIONS = ['neutral', 'sith_empire', 'galactic_republic', 'hutt_cartel'];
const SHIPS = ['valor', 'thranta', 'wasp', 'nova', 'drake'];
const PLANETS = ['vhal', 'ord'];
const TAGS = ['Port', 'Mine', 'Dock', 'Gate'];
const ID = { system: 'pair', fleet: 'dawn' } as const;
const TABLE = { system: 'custom_systems', fleet: 'custom_fleets' } as const;
const KINDS: Kind[] = ['system', 'fleet'];

// `old` is something the map knows nothing about, which has to survive.
const entry = (ship: string, quantity: number): FleetShipEntry & { old: string } => ({
  old: ship,
  catalogId: ship,
  name: ship,
  shipClass: 'Cruiser',
  modelType: null,
  quantity,
});
const planet = (id: string) => ({
  id,
  name: id,
  type: 'ice',
  radius: 1,
  faction: 'sith_empire',
  factionControl: { sith_empire: 65, neutral: 35 },
  description: 'Record',
  climate: 'Cold',
  notable: ['Port', 'Mine'],
  old: { note: id },
});

function reset() {
  const at = { position_x: 1, position_y: 0, position_z: 1, marker_size: 2, created_by: 'ben' };
  const updated_at = server.stamp();
  const composition = SHIPS.slice(0, 3).map((ship, i) => entry(ship, 10 + i));
  Object.assign(server.tables, {
    profiles: ['ada', 'ben', 'cleo'].map((id) => ({ id, role: 'admin' })),
    custom_factions: [],
    audit_logs: [],
    app_settings: [{ key: 'current_year', value: 180 }],
    custom_systems: [
      { id: ID.system, name: 'Pair', custom_color: null, planets: PLANETS.map(planet), ...at, updated_at }, // prettier-ignore
    ],
    custom_fleets: [
      {
        ...{ id: ID.fleet, name: 'Dawn', faction: 'neutral', model_type: 'valor', ship_count: 33 },
        ...{ commander: 'Old', composition, ...at, updated_at },
      },
    ],
  });
}

/** Everything the map shows of an item, one value for each thing that can be changed by itself. */
function flatten(item: StarSystem | Fleet): Flat {
  const flat: Flat = {
    name: item.name,
    size: item.markerSize ?? 0,
    at: `${item.position.x},${item.position.z}`,
    height: item.position.y,
  };
  if ('planets' in item) {
    for (const p of item.planets) {
      flat[`${p.id} name`] = p.name;
      flat[`${p.id} climate`] = p.climate ?? '';
      flat[`${p.id} owner`] = p.faction;
      flat[`${p.id} shares`] = JSON.stringify(Object.entries(p.factionControl ?? {}).sort());
      for (const place of p.notable ?? []) flat[`${p.id} place ${place}`] = 1;
    }
  } else {
    flat.faction = item.faction;
    flat.commander = item.commander ?? '';
    flat.count = item.shipCount;
    for (const e of item.composition ?? []) flat[`ship ${e.name}`] = e.quantity;
  }
  return flat;
}

/** Counts follow from the ships, and who holds a planet is checked by its own rules. */
const plain = (flat: Flat) =>
  Object.fromEntries(
    Object.entries(flat)
      .filter(([key]) => key !== 'count' && !/ (owner|shares)$/.test(key))
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );

/** The newest shared version with the values on top that someone changed and kept. */
function onTop(base: Flat, mine: Flat, theirs: Flat): Flat {
  const next = { ...theirs };
  for (const key of new Set([...Object.keys(base), ...Object.keys(mine)])) {
    if (base[key] === mine[key]) continue;
    if (mine[key] === undefined) delete next[key];
    else next[key] = mine[key];
  }
  return next;
}

const sharesIn = (flat: Flat, p: string) =>
  Object.fromEntries(JSON.parse(String(flat[`${p} shares`] ?? '[]'))) as Record<string, number>;

/** Who holds a planet after someone kept their work on top of a newer version. */
function checkHolders(base: Flat, mine: State, theirs: Flat, now: Flat, say: string) {
  for (const p of PLANETS) {
    if (now[`${p} owner`] === undefined) continue;
    const [owner, shares] = [`${p} owner`, `${p} shares`];
    const same = (a: Flat, b: Flat) => a[owner] === b[owner] && a[shares] === b[shares];
    const got = { owner: now[owner], shares: now[shares] };
    if (same(mine.flat, base)) {
      expect(got, `${say}: ${p} is held as shared`).toEqual({
        owner: theirs[owner],
        shares: theirs[shares],
      });
      continue;
    }
    if (same(theirs, base)) {
      expect(got, `${say}: ${p} is held as chosen`).toEqual({
        owner: mine.flat[owner],
        shares: mine.flat[shares],
      });
      continue;
    }
    const held = sharesIn(now, p);
    const total = Object.values(held).reduce((a, b) => a + b, 0);
    expect(total, `${say}: the shares of ${p} add up`).toBe(100);
    if (mine.flat[shares] === base[shares]) {
      expect(held, `${say}: the shares of ${p} are theirs`).toEqual(sharesIn(theirs, p));
      expect(got.owner, `${say}: the owner of ${p} is mine`).toBe(mine.flat[owner]);
    }
    if (mine.held?.planet !== p) continue;
    const { pick, share } = mine.held;
    if (pick && mine.flat[owner] === pick && pick !== base[owner]) {
      expect(got.owner, `${say}: the owner of ${p} is the one picked`).toBe(pick);
    }
    if (share && mine.flat[shares] !== base[shares]) {
      const limit = largestShare(Object.keys(held).length);
      expect(held[share.faction], `${say}: the share of ${share.faction} on ${p}`).toBe(
        Object.keys(held).length === 1 ? 100 : Math.min(share.value, limit),
      );
      if (
        mine.flat[owner] === base[owner] &&
        !(String(theirs[owner]) in { ...sharesIn(theirs, p), ...held })
      ) {
        expect(got.owner, `${say}: ${p} stays with whoever holds no share`).toBe(theirs[owner]);
      }
    }
  }
}

async function join(name: string) {
  vi.resetModules();
  const token = server.session(name).access_token;
  const client = createClient(URL_BASE, PUBLIC_KEY, {
    accessToken: async () => token,
    global: { fetch: server.fetch },
  });
  const session = { user: { id: name } };
  vi.doMock('../src/lib/supabase', () => ({
    supabaseConfigured: true,
    supabase: {
      from: client.from.bind(client),
      rpc: client.rpc.bind(client),
      auth: {
        getUser: async () => ({ data: session, error: null }),
        getSession: async () => ({ data: { session }, error: null }),
      },
    },
  }));
  const { useGalaxyDataStore } = await import('../src/store/galaxyDataStore');
  const { setControl, removeControl } = await import('../src/components/map/core/actions');
  const { dbToSystem, dbToFleet } = await import('../src/data/supabaseStorage');
  const store = useGalaxyDataStore.getState;
  const decode = (kind: Kind, row: Row): StarSystem | Fleet =>
    kind === 'system' ? dbToSystem(row as never) : dbToFleet(row as never);
  const item = (kind: Kind) => {
    const found =
      kind === 'system'
        ? store().systems.find((s) => s.id === ID.system)
        : store().fleets.find((f) => f.id === ID.fleet);
    if (!found) throw new Error(`${name} has lost the ${kind}`);
    return found;
  };
  return {
    name,
    store,
    decode,
    setControl,
    removeControl,
    view: (kind: Kind) => flatten(item(kind)),
    system: () => item('system') as StarSystem,
    fleet: () => item('fleet') as Fleet,
    /** What others saved and this person has not heard of yet. */
    waiting: [] as Array<{ kind: Kind; row: Row }>,
    known: {} as Record<Kind, Flat>,
    work: new Map<Kind, Work>(),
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

let people: Person[];
beforeAll(async () => {
  reset();
  people = [];
  for (const name of ['ada', 'ben', 'cleo']) people.push(await join(name));
}, 60_000);

async function play(seed: number, moves: number) {
  const { upTo, of } = dice(seed);
  const seen = { kept: 0, theirs: 0, undone: 0, reverted: 0, saved: 0, blocked: 0 };
  let clock = 1_000_000;
  let turn = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  let trail: string[] = [];
  reset();
  server.tell = (table, _type, row) => {
    const kind = KINDS.find((k) => TABLE[k] === table);
    if (kind) for (const p of people) p.waiting.push({ kind, row: structuredClone(row) });
  };
  const shared = (p: Person, kind: Kind) => flatten(p.decode(kind, server.tables[TABLE[kind]][0]));
  for (const p of people) {
    p.waiting = [];
    p.work.clear();
    p.store().forgetChanges();
    await p.store().initializeData();
    for (const kind of KINDS) p.known[kind] = shared(p, kind);
  }

  const conflictOf = (p: Person, kind: Kind) => p.store().conflicts.find((c) => c.kind === kind);
  const isGone = (p: Person, { base, states }: Work) => {
    const mine = last({ base, states })?.flat ?? base;
    return PLANETS.some(
      (id) =>
        p.known.system[`${id} name`] === undefined &&
        Object.keys({ ...base, ...mine }).some(
          (key) => key.startsWith(`${id} `) && base[key] !== mine[key],
        ),
    );
  };

  function check(p: Person, say: string) {
    for (const kind of KINDS) {
      const view = p.view(kind);
      const work = p.work.get(kind);
      const expected = last(work)?.flat ?? p.known[kind];
      const where = `${say}: what ${p.name} sees of the ${kind}`;
      expect(plain(view), where).toEqual(plain(expected));
      const conflict = conflictOf(p, kind);
      if (!work) expect(conflict, `${say}: nothing to choose`).toBeUndefined();
      if (work && conflict && kind === 'system') {
        expect(conflict.deleted, `${say}: whether a changed planet is gone`).toBe(isGone(p, work));
      }
    }
    const { shipCount, composition } = p.fleet();
    if (composition?.length) {
      const total = composition.reduce((sum, e) => sum + e.quantity, 0);
      expect(shipCount, `${say}: the count of ${p.name}`).toBe(total);
    }
  }

  function edit(p: Person, kind: Kind, held: State['held'], act: () => void) {
    const before = p.view(kind);
    act();
    const flat = p.view(kind);
    if (JSON.stringify(flat) === JSON.stringify(before)) return;
    const work = p.work.get(kind) ?? { base: p.known[kind], states: [] };
    work.states.push({ flat, turn: ++turn, held: held ?? last(work)?.held });
    p.work.set(kind, work);
  }

  function change(p: Person) {
    const store = p.store();
    const planetId = of(p.system().planets).id;
    const here = () => p.system().planets.find((q) => q.id === planetId)!;
    const ships = p.fleet().composition ?? [];
    const ship = ships.length ? of(ships) : undefined;
    const list = (composition: FleetShipEntry[]) =>
      edit(p, 'fleet', undefined, () => store.updateFleetStats(ID.fleet, { composition }));
    const word = () => of(['A', 'B', 'C', 'D']);
    const what = upTo(14);
    if (what === 0) {
      edit(p, 'fleet', undefined, () => store.updateFleetStats(ID.fleet, { name: word() }));
    } else if (what === 1) {
      edit(p, 'fleet', undefined, () => store.updateFleetStats(ID.fleet, { commander: word() }));
    } else if (what === 2) {
      const { position } = p.fleet();
      const next = position.clone().setX(upTo(3)).setZ(upTo(3));
      edit(p, 'fleet', undefined, () => store.updateCustomFleetPosition(ID.fleet, next));
    } else if (what === 3) {
      const next = p.system().position.clone().setX(upTo(3)).setZ(upTo(3));
      edit(p, 'system', undefined, () => store.updateCustomSystemPosition(ID.system, next));
    } else if (what === 4) {
      edit(p, 'system', undefined, () => store.renameCustomSystem(ID.system, word()));
    } else if (what === 5) {
      const climate = word();
      edit(p, 'system', undefined, () => store.updatePlanetStats(ID.system, planetId, { climate }));
    } else if (what === 6) {
      const places = here().notable ?? [];
      const place = of(TAGS);
      const taken = places.includes(place);
      // Always in the same order, because the model only knows which ones there are.
      const notable = TAGS.filter((q) => (q === place ? !taken : places.includes(q)));
      edit(p, 'system', undefined, () =>
        store.updatePlanetStats(ID.system, planetId, { notable: notable.length ? notable : null }),
      );
    } else if (what === 7) {
      const faction = of([...FACTIONS, 'contested']);
      if (faction === here().faction) return;
      edit(p, 'system', { planet: planetId, pick: faction }, () =>
        store.updatePlanetStats(ID.system, planetId, { faction }),
      );
    } else if (what <= 9) {
      const share = { planet: planetId, faction: of(FACTIONS), value: 1 + upTo(80) };
      edit(p, 'system', { planet: planetId, share }, () =>
        p.setControl(here(), share.faction, share.value),
      );
    } else if (what === 10 || !ship) {
      const name = of(SHIPS);
      if (!ships.some((e) => e.name === name)) list([...ships, entry(name, 1 + upTo(20))]);
    } else if (what === 11) {
      if (ships.length > 1) list(ships.filter((e) => e !== ship));
    } else {
      // Often back to where it began, which is no change at all.
      const quantity = of([10, 11, 12, 20 + upTo(9)]);
      list(ships.map((e) => (e === ship ? { ...e, quantity } : e)));
    }
  }

  function hear(p: Person, all = false) {
    do {
      const message = p.waiting.shift();
      if (!message) return;
      const { kind, row } = message;
      const next = p.decode(kind, row);
      const version = String(row.updated_at);
      const held = p.store().versions(kind).get(ID[kind]);
      if (kind === 'system') p.store().applyRemoteSystemUpsert(next as StarSystem);
      else p.store().applyRemoteFleetUpsert(next as Fleet);
      // Older news than what a reload already brought changes nothing.
      if (held !== undefined && p.store().versions(kind).get(ID[kind]) === held) continue;
      expect(version).toBeTruthy();
      p.known[kind] = flatten(next);
    } while (all);
  }

  function rebase(p: Person, kind: Kind, say: string) {
    const work = p.work.get(kind);
    if (!work) return;
    const theirs = p.known[kind];
    const before = last(work)!;
    const now = p.view(kind);
    if (kind === 'system' && !before.loose) checkHolders(work.base, before, theirs, now, say);
    let previous = theirs;
    const states: State[] = [];
    for (const state of work.states) {
      const flat = onTop(work.base, state.flat, theirs);
      const next: State = { flat, turn: state.turn, held: state.held };
      for (const id of kind === 'system' ? PLANETS : []) {
        const keys = Object.keys(flat).filter((key) => key.startsWith(`${id} `));
        if (theirs[`${id} name`] === undefined) {
          // A planet that is gone takes along what was done to it and undone again.
          for (const key of keys) delete flat[key];
          continue;
        }
        const holds = (f: Flat) => `${f[`${id} owner`]} ${f[`${id} shares`]}`;
        const [mine, was, shared] = [state.flat, work.base, theirs].map(holds);
        if (state.loose || (mine !== was && shared !== was)) next.loose = true;
        if (state === before) adoptHolders(next, now);
      }
      if (JSON.stringify(plain(flat)) === JSON.stringify(plain(previous))) {
        const same = PLANETS.every((id) =>
          ['owner', 'shares'].every((key) => flat[`${id} ${key}`] === previous[`${id} ${key}`]),
        );
        if (same && !next.loose) continue;
        next.maybe = next.loose;
      }
      states.push(next);
      previous = flat;
    }
    const pending = p.store().pendingChanges.some((c) => c.kind === kind);
    if (states.length && pending) p.work.set(kind, { base: theirs, states });
    else p.work.delete(kind);
  }

  /** The rules leave some room for who holds what, so the model goes on with what the map made of it. */
  function adoptHolders({ flat }: State, now: Flat) {
    for (const id of PLANETS) {
      for (const key of [`${id} owner`, `${id} shares`]) {
        if (now[key] !== undefined) flat[key] = now[key];
      }
    }
  }

  async function save(p: Person, say: string) {
    const started = new Map(KINDS.map((kind) => [kind, shared(p, kind)]));
    // Every look was compared with the model already, so what is saved has to be just that.
    const looked = new Map(KINDS.map((kind) => [kind, p.view(kind)]));
    await p.store().saveAllChanges();
    expect(p.store().writeError ?? '', say).not.toMatch(/rejected|Could not save/);
    for (const kind of KINDS) {
      const work = p.work.get(kind);
      const now = shared(p, kind);
      const pending = p.store().pendingChanges.some((c) => c.kind === kind);
      if (!work || pending) {
        expect(now, `${say}: the ${kind} was not touched`).toEqual(started.get(kind));
        // A save that found something newer reads the whole map again.
        if (p.store().versions(kind).get(ID[kind])) p.known[kind] = heldBy(p, kind);
        continue;
      }
      expect(started.get(kind), `${say}: nothing newer was written over`).toEqual(p.known[kind]);
      expect(now, `${say}: what was saved of the ${kind}`).toEqual(looked.get(kind));
      seen.saved++;
      p.known[kind] = now;
      p.work.delete(kind);
    }
  }

  /** The shared version this person has, which is the stored one if theirs is as new. */
  function heldBy(p: Person, kind: Kind) {
    const row = server.tables[TABLE[kind]][0];
    return p.store().holdsVersion(kind, ID[kind], String(row.updated_at))
      ? shared(p, kind)
      : p.known[kind];
  }

  for (let move = 0; move < moves; move++) {
    clock += 1000;
    const p = of(people);
    const roll = upTo(100);
    const conflict = p.store().conflicts[0];
    let say = `seed ${seed}, move ${move}, ${p.name}`;
    const log = (what: string) => {
      say += ` ${what}`;
      trail = [...trail.slice(-400), say];
    };
    try {
      if (conflict && roll < 45) {
        const kind = conflict.kind as Kind;
        if (roll < 30) {
          log(`keeps their own ${kind}`);
          if (conflict.deleted) seen.blocked++;
          p.store().resolveConflict(conflict, 'local');
          if (!conflict.deleted) {
            seen.kept++;
            rebase(p, kind, say);
          }
        } else {
          log(`takes the other ${kind}`);
          p.store().resolveConflict(conflict, 'remote');
          p.work.delete(kind);
          seen.theirs++;
        }
      } else if (roll < 60) {
        log('changes something');
        change(p);
      } else if (roll < 72) {
        log('hears of a change');
        hear(p);
      } else if (roll < 82) {
        log('takes a step back');
        const before = Object.fromEntries(KINDS.map((k) => [k, p.view(k)]));
        const steps = new Map([...p.work].map(([k, w]) => [k, w.states.length]));
        if (p.store().canUndo) {
          p.store().undo();
          seen.undone++;
          const moved = KINDS.filter(
            (k) => JSON.stringify(p.view(k)) !== JSON.stringify(before[k]),
          );
          expect(moved.length, `${say}: one step`).toBeLessThanOrEqual(1);
          // A step that made the same change as someone else leaves nothing to see.
          const turnOf = (k: Kind) => last(p.work.get(k))?.turn ?? 0;
          const kind = moved[0] ?? [...KINDS].sort((a, b) => turnOf(b) - turnOf(a))[0];
          const work = kind && p.work.get(kind);
          if (work) {
            const now = p.view(kind);
            const choosing = conflictOf(p, kind)?.deleted === false;
            const fits = () => {
              const left = last(work)?.flat ?? (choosing ? work.base : p.known[kind]);
              const shown = choosing ? onTop(work.base, left, p.known[kind]) : left;
              const theirs = p.known[kind];
              const guess = (key: string) =>
                / (owner|shares)$/.test(key) &&
                (last(work)?.loose || (choosing && theirs[key] !== work.base[key]));
              return Object.keys({ ...shown, ...now }).every(
                (key) => key === 'count' || guess(key) || shown[key] === now[key],
              );
            };
            while (work.states.pop()?.maybe && !fits());
            const left = last(work);
            if (!left || !p.store().pendingChanges.some((c) => c.kind === kind)) {
              p.work.delete(kind);
            } else if (choosing) {
              // With a choice still open, what is left goes on top of the newer version already.
              rebase(p, kind, say);
            } else if (left.loose) adoptHolders(left, now);
            expect(steps.get(kind)).toBeGreaterThan(0);
          }
        }
      } else if (roll < 85) {
        const kind = of(KINDS);
        log(`reverts the ${kind}`);
        p.store().revertChange(kind, ID[kind]);
        p.work.delete(kind);
        seen.reverted++;
      } else if (roll < 87) {
        log('is elsewhere while the database is changed directly');
        const row = server.tables.custom_systems[0];
        const planets = row.planets as Array<Row & { id: string }>;
        if (upTo(2)) {
          const missing = PLANETS.filter((id) => !planets.some((q) => q.id === id));
          server.edit('custom_systems', ID.system, {
            planets: missing.length ? [...planets, planet(missing[0])] : planets.slice(0, 1),
          });
        } else server.edit(TABLE.fleet, ID.fleet, { position_y: upTo(9) });
      } else {
        log('saves');
        await save(p, say);
      }
      check(p, say);
      // Unknown parts of a row outlive every edit to it.
      for (const q of server.tables.custom_systems[0].planets as Row[]) {
        expect(q.old, say).toEqual({ note: q.id });
      }
    } catch (error) {
      if (error instanceof Error) error.message += `\n\n${trail.slice(-40).join('\n')}`;
      throw error;
    }
  }
  return seen;
}

describe('several people on one map', () => {
  // SEEDS=1 FROM=<seed> plays one game again.
  const seeds = Number(process.env.SEEDS ?? 40);
  const from = Number(process.env.FROM ?? 1);
  it('keeps what everyone chose to keep and moves nothing else', async () => {
    const total: Record<string, number> = {};
    for (let seed = from; seed < from + seeds; seed++) {
      for (const [key, n] of Object.entries(await play(seed, 250))) {
        total[key] = (total[key] ?? 0) + n;
      }
    }
    // It has to have come to every kind of choice, or it would prove nothing.
    for (const [key, n] of Object.entries(total)) expect(n, key).toBeGreaterThan(0);
  }, 120_000);
});

import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Answer, Request, Row } from './support/fakeSupabase';

/*
 * What saving the map writes into the history, under whose name, and how many requests that takes.
 * Everything is real, down to the database client. Only the server is stood in for.
 */

const { server, asked } = await vi.hoisted(async () => {
  const { fakeSupabase, PUBLIC_KEY, URL_BASE } = await import('./support/fakeSupabase');
  vi.stubEnv('VITE_SUPABASE_URL', URL_BASE);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', PUBLIC_KEY);
  const server = fakeSupabase({});
  const asked: string[] = [];
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input));
    asked.push(`${init?.method ?? 'GET'} ${pathname.split('/').pop()}`);
    return server.fetch(input, init);
  });
  const stored = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  });
  return { server, asked };
});

import { logAction } from '../src/data/supabaseStorage';
import { supabase } from '../src/lib/supabase';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';

const data = () => useGalaxyDataStore.getState();
const wait = (ms = 200) => vi.advanceTimersByTimeAsync(ms);

const at = { position_x: 1, position_y: 0, position_z: 1 };
const SYSTEM = (id: string) => ({
  id,
  name: id.toUpperCase(),
  ...at,
  custom_color: null,
  marker_size: 2,
  planets: [{ id: `${id}-1`, name: `${id} One`, type: 'ice', faction: 'neutral', description: '' }],
  created_by: 'ben',
  updated_at: server.stamp(),
});
const FLEET = (id: string) => ({
  id,
  name: id.toUpperCase(),
  ...at,
  faction: 'neutral',
  ship_count: 12,
  model_type: 'valor',
  marker_size: 2,
  commander: 'Old',
  composition: [],
  created_by: 'ben',
  updated_at: server.stamp(),
});

const signIn = (user: string) =>
  supabase.auth.signInWithPassword({ email: `${user}@example.test`, password: 'made-up' });

const refused: Answer = {
  status: 403,
  body: { code: '42501', message: 'new row violates row-level security policy' },
};
type Handler = (request: Request, go: () => Answer) => Answer | Promise<Answer>;
/** Like the rule in the database: nobody writes an entry under someone else's name. */
const intercept = (more: Handler = (_, go) => go()) => {
  server.intercept = (request, go) => {
    if (request.table === 'audit_logs' && (request.body as Row).user_id !== request.user) {
      return refused;
    }
    return more(request, go);
  };
};
const isSaveOf = ({ method, table, params }: Request, id: string) =>
  method === 'PATCH' && table === 'custom_systems' && params.get('id') === `eq.${id}`;

const entries = () => server.tables.audit_logs.map(({ updated_at: _, ...entry }) => entry);
/** Every entry someone tried to write, taken or not. */
const attempts = () =>
  server.requests.filter((r) => r.table === 'audit_logs').map((r) => r.body as Row);
const resized = (id: string, user = 'ada') => ({
  user_id: user,
  action: 'system_resized',
  entity_type: 'system',
  entity_id: id,
  entity_name: id.toUpperCase(),
  details: null,
});
const resize = (id: string) => data().updateCustomSystemMarkerSize(id, 5);
const requests = () => {
  const counts: Record<string, number> = {};
  for (const request of asked) counts[request] = (counts[request] ?? 0) + 1;
  return counts;
};

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-30T12:00:00Z'));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  Object.assign(server.tables, {
    profiles: [
      { id: 'ada', role: 'admin' },
      { id: 'ben', role: 'admin' },
    ],
    custom_systems: Array.from({ length: 12 }, (_, i) => SYSTEM(`s${i}`)),
    custom_fleets: [FLEET('dawn'), FLEET('dusk')],
    custom_factions: [],
    app_settings: [{ key: 'current_year', value: 190 }],
    audit_logs: [],
  });
  intercept();
  await signIn('ada');
  await data().initializeData();
  expect(data().loadError).toBeNull();
  server.requests = [];
  asked.length = 0;
});
afterEach(async () => {
  data().forgetChanges();
  server.intercept = null;
  await supabase.auth.signOut({ scope: 'local' });
  vi.useRealTimers();
});

describe('the history of a save', () => {
  it.each([
    [1, 3],
    [10, 21],
  ])('asks once who is saving: %i resized planets take %i requests', async (n, total) => {
    for (let i = 0; i < n; i++) resize(`s${i}`);
    void data().saveAllChanges();
    await wait();
    expect(data().pendingChanges).toEqual([]);
    expect(entries()).toHaveLength(n);
    expect(requests()).toEqual({
      'GET user': 1,
      'PATCH custom_systems': n,
      'POST audit_logs': n,
    });
    expect(asked).toHaveLength(total);
  });

  it('has the same entries as ever, for every kind of change', async () => {
    const spot = new THREE.Vector3(7, 0, 7);
    const system = data().systems.find((s) => s.id === 's0')!;
    const fleet = data().fleets.find((f) => f.id === 'dawn')!;
    const planets = system.planets.map((p) => ({ ...p, id: 'new-1', systemId: 'new' }));
    await data().addCustomSystem({ ...system, id: 'new', name: 'New', planets });
    await data().addCustomFleet({ ...fleet, id: 'wing', name: 'Wing' });
    data().removeCustomSystem('s1');
    data().removeCustomFleet('dusk');
    data().updateCustomSystemPosition('s2', spot);
    resize('s2');
    data().updatePlanetStats('s2', 's2-1', { climate: 'Cold', terrain: 'Ice' });
    data().updateCustomFleetPosition('dawn', spot);
    data().updateFleetMarkerSize('dawn', 5);
    data().updateFleetStats('dawn', { commander: 'New' });
    data().setCurrentYear(200);
    void data().saveAllChanges();
    await wait();
    expect(data().pendingChanges).toEqual([]);

    const entry = (
      action: string,
      entity_type: string,
      entity_id: string,
      entity_name: string,
      details: Row | null = null,
    ) => ({ user_id: 'ada', action, entity_type, entity_id, entity_name, details });
    const expected = [
      entry('system_created', 'system', 'new', 'New'),
      entry('fleet_created', 'fleet', 'wing', 'Wing'),
      entry('system_deleted', 'system', 's1', 'S1'),
      entry('fleet_deleted', 'fleet', 'dusk', 'DUSK'),
      entry('system_moved', 'system', 's2', 'S2'),
      entry('system_resized', 'system', 's2', 'S2'),
      entry('planet_stats_updated', 'system', 's2-1', 's2 One', { fields: ['climate', 'terrain'] }),
      entry('fleet_moved', 'fleet', 'dawn', 'DAWN'),
      entry('fleet_resized', 'fleet', 'dawn', 'DAWN'),
      entry('fleet_updated', 'fleet', 'dawn', 'DAWN', { fields: ['commander'] }),
      entry('timeline_changed', 'system', 'current_year', 'Timeline', { year: 200 }),
    ];
    expect(entries()).toHaveLength(expected.length);
    expect(entries()).toEqual(expect.arrayContaining(expected));
  });

  it('has no entry for the one item that fails', async () => {
    intercept((request, go) =>
      isSaveOf(request, 's1') ? { status: 400, body: { code: '23514', message: 'no' } } : go(),
    );
    ['s0', 's1', 's2'].forEach(resize);
    void data().saveAllChanges();
    await wait();
    expect(data().pendingChanges).toMatchObject([{ id: 's1' }]);
    expect(entries()).toEqual([resized('s0'), resized('s2')]);
    expect(requests()['GET user']).toBe(1);

    intercept();
    void data().saveAllChanges();
    await wait();
    expect(data().pendingChanges).toEqual([]);
    expect(entries()).toEqual([resized('s0'), resized('s2'), resized('s1')]);
  });

  /** The change arrives, but nobody hears of it. */
  const losesAnswer: Handler = (request, go) => {
    const answer = go();
    return isSaveOf(request, 's0') ? new Promise(() => {}) : answer;
  };

  it('has one entry for a save whose answer was lost, once it is confirmed', async () => {
    intercept(losesAnswer);
    resize('s0');
    void data().saveAllChanges();
    await wait(16_000);
    expect(data().pendingChanges).toMatchObject([{ id: 's0', lock: 'checking' }]);
    expect(entries()).toEqual([]);

    await data().settleSaves();
    await wait();
    expect(data().pendingChanges).toEqual([]);
    expect(entries()).toEqual([resized('s0')]);
    expect(requests()['GET user']).toBe(1);
  });

  it('names whoever made the save, even if someone else saved before it was confirmed', async () => {
    intercept(losesAnswer);
    resize('s0');
    void data().saveAllChanges();
    await wait(16_000);

    // Nothing here clears the map, as signing in does on the site. So this is the worst that can be.
    await signIn('ben');
    resize('s1');
    // Saving also looks what became of the first one.
    void data().saveAllChanges();
    await wait();
    expect(data().pendingChanges).toEqual([]);
    expect(attempts()).toHaveLength(2);
    expect(attempts()).toEqual(expect.arrayContaining([resized('s0'), resized('s1', 'ben')]));
    // The database takes no entry of ada's from ben, and none names ben for what ada did.
    expect(entries()).toEqual([resized('s1', 'ben')]);
  });

  it('names nobody else when the account is switched in the middle of a save', async () => {
    let arrive = () => {};
    intercept((request, go) => {
      if (!isSaveOf(request, 's0')) return go();
      return new Promise((done) => (arrive = () => done(go())));
    });
    resize('s0');
    void data().saveAllChanges();
    await wait();
    await signIn('ben');
    arrive();
    await wait();
    expect(data().pendingChanges).toEqual([]);
    expect(attempts()).toEqual([resized('s0')]);
    expect(entries()).toEqual([]);
  });

  it('writes nothing more for a save that was forgotten with its account', async () => {
    let arrive = () => {};
    intercept((request, go) => {
      if (!isSaveOf(request, 's0')) return go();
      return new Promise((done) => (arrive = () => done(go())));
    });
    resize('s0');
    void data().saveAllChanges();
    await wait();
    data().forgetChanges();
    await signIn('ben');
    arrive();
    await wait();
    expect(attempts()).toEqual([]);
  });

  it('still finds out who it is for entries that do not come from a save', async () => {
    await logAction('faction_created', 'faction', 'clan', 'Clan');
    expect(requests()).toEqual({ 'GET user': 1, 'POST audit_logs': 1 });
    expect(entries()).toMatchObject([{ user_id: 'ada', entity_id: 'clan' }]);

    await supabase.auth.signOut({ scope: 'local' });
    await logAction('faction_deleted', 'faction', 'clan', 'Clan');
    expect(entries()).toHaveLength(1);
  });
});

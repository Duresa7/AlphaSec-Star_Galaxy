import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import type { NavigateFunction } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapLook } from '../src/types';

/*
 * What someone sees when the session cannot be renewed or the connection breaks. Everything is
 * real, down to the database client. Only the server and the 3D scene are stood in for.
 */

const { server, storageKey, stored } = await vi.hoisted(async () => {
  const { fakeSupabase, PUBLIC_KEY, STORAGE_KEY, URL_BASE } =
    await import('./support/fakeSupabase');
  vi.stubEnv('VITE_SUPABASE_URL', URL_BASE);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', PUBLIC_KEY);
  const server = fakeSupabase({});
  vi.stubGlobal('fetch', server.fetch);
  vi.stubGlobal('WebSocket', server.WebSocket);
  // The tour has been seen before.
  const stored = new Map([['map_tour_completed', 'true']]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  });
  return { server, storageKey: STORAGE_KEY, stored };
});
vi.mock('../src/components/map/scene/MapScene', () => ({
  MapScene: () => <div className="map-surface" tabIndex={0} />,
}));

import { GalaxyRoute } from '../src/components/auth/GalaxyRoute';
import { remove } from '../src/components/map/core/actions';
import { choose } from '../src/components/map/core/selection';
import { AuthProvider } from '../src/contexts/AuthContext';
import {
  loadCustomFleets,
  loadCustomSystems,
  loadFactions,
  loadMapRow,
  loadSetting,
  saveFleet,
} from '../src/data/supabaseStorage';
import { supabase } from '../src/lib/supabase';
import { MapPage } from '../src/pages/MapPage';
import { useFactionStore } from '../src/store/factionStore';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';
import { useGalaxySelectionStore } from '../src/store/galaxySelectionStore';
import { useGalaxyUIStore } from '../src/store/galaxyUIStore';
import { forgetUnsavedWork } from '../src/store/unsavedWork';

// Loaded once up front, so that no test waits for a download.
import '../src/components/map/builders/Builder';
import '../src/components/map/console/Console';
import '../src/components/map/modern/Modern';

const data = () => useGalaxyDataStore.getState();
const fleet = (id = 'dawn') => data().fleets.find((f) => f.id === id);
const system = (id = 'vhal') => data().systems.find((s) => s.id === id);

const at = { position_x: 1, position_y: 0, position_z: 1 };
const FLEET = (id: string, name: string) => ({
  id,
  name,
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
const SYSTEM = (id: string, name: string) => ({
  id,
  name,
  ...at,
  custom_color: null,
  marker_size: 2,
  planets: [{ id: `${id}-1`, name, type: 'ice', faction: 'neutral', description: 'Record' }],
  created_by: 'ben',
  updated_at: server.stamp(),
});

const wait = (ms = 200) => act(() => vi.advanceTimersByTimeAsync(ms));
const page = () => document.body.textContent ?? '';

let go: NavigateFunction;
let path: string;
function Site() {
  go = useNavigate();
  path = useLocation().pathname;
  return (
    <Routes>
      <Route path="/" element={<p>Home</p>} />
      <Route
        path="/map"
        element={
          <GalaxyRoute>
            <MapPage />
          </GalaxyRoute>
        }
      />
    </Routes>
  );
}
const visit = async (to: string) => {
  act(() => void go(to));
  await wait();
};
/** Opens the map with a session that has this many seconds left. */
async function openMap(look: MapLook = 'modern', seconds = 3600) {
  useGalaxyUIStore.getState().setLook(look);
  const session = server.session('ada', seconds);
  stored.set(storageKey, JSON.stringify(session));
  // The client does this itself when it finds a session on starting up, which was long ago here.
  await supabase.realtime.setAuth(session.access_token);
  render(
    <MemoryRouter initialEntries={['/map']}>
      <AuthProvider>
        <Site />
      </AuthProvider>
    </MemoryRouter>,
  );
  await wait(400);
}
/** The session runs out and the server that renews it cannot be reached. */
async function loseSession() {
  server.renewal = 'unreachable';
  await wait(240_000);
}
const mayEdit = () =>
  screen.queryAllByRole('button', { name: /^(Add a planet or fleet|Build)$/ }).length > 0;
const note = () => /may be out of date/i.test(page());
const wholeReads = () =>
  server.requests.filter(
    (r) => r.method === 'GET' && /custom_(systems|fleets)/.test(r.table) && !r.params.has('id'),
  );
const fullReads = () => wholeReads().filter((r) => r.params.get('select') === '*');

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn() as never;
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-30T12:00:00Z'));
  void supabase.auth.startAutoRefresh();
  Object.assign(server, {
    renewal: 'works',
    renewals: 0,
    mostRenewals: Infinity,
    ahead: 0,
    live: true,
    listensAfter: 10,
    maxRows: 1000,
    intercept: null,
    requests: [],
  });
  Object.assign(server.tables, {
    profiles: [
      { id: 'ada', email: 'ada@example.test', role: 'admin' },
      { id: 'ben', email: 'ben@example.test', role: 'admin' },
    ],
    custom_systems: [SYSTEM('vhal', 'Vhal')],
    custom_fleets: [FLEET('dawn', 'Dawn'), FLEET('dusk', 'Dusk')],
    custom_factions: [
      {
        id: 'clan',
        label: 'Clan',
        marker_color: '#112233',
        bar_color: '#112233',
        sort_order: 9,
        is_builtin: false,
      },
    ],
    app_settings: [{ key: 'current_year', value: 190 }],
    audit_logs: [],
  });
});
afterEach(async () => {
  cleanup();
  server.renewal = 'works';
  server.live = true;
  // The client outlives a test, so nothing of it may still wait on this test's clock.
  void supabase.auth.signOut({ scope: 'local' });
  void supabase.auth.stopAutoRefresh();
  void supabase.realtime.removeAllChannels();
  await vi.advanceTimersByTimeAsync(15_000);
  void supabase.realtime.disconnect();
  await vi.advanceTimersByTimeAsync(1000);
  data().forgetChanges();
  useGalaxyDataStore.setState(useGalaxyDataStore.getInitialState(), true);
  useGalaxySelectionStore.getState().setSelectedSystem(null);
  useGalaxySelectionStore.getState().setSelectedFleet(null);
  useGalaxyUIStore.setState(useGalaxyUIStore.getInitialState(), true);
});

describe.each(['modern', 'console'] as const)('%s: a session that cannot be renewed', (look) => {
  it('leaves the map, the rights and the work of whoever is there alone', async () => {
    await openMap(look, 120);
    expect(mayEdit()).toBe(true);
    act(() => data().updateFleetStats('dawn', { commander: 'Mine' }));
    await loseSession();
    expect(page()).not.toContain('Access Restricted');
    expect(mayEdit()).toBe(true);
    expect(fleet()?.commander).toBe('Mine');
    expect(fleet('dusk')).toBeDefined();
    expect(data().currentYear).toBe(190);
    expect(page()).not.toMatch(/Someone else/);
  });

  it('counts opening the map again as a failed load, not as an empty map', async () => {
    await openMap(look, 120);
    act(() => data().updateFleetStats('dawn', { commander: 'Mine' }));
    await visit('/');
    await loseSession();
    await visit('/map');
    await wait(5000);
    expect(page()).not.toMatch(/Someone else deleted|Let it go|Access Restricted/);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(page()).toMatch(/sign-in/i);
    expect(data().pendingChanges).toHaveLength(1);
    expect(fleet()?.commander).toBe('Mine');

    server.edit('custom_fleets', 'dusk', { commander: 'Theirs' });
    server.renewal = 'works';
    await wait(120_000);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(data().loadError).toBeNull();
    expect(fleet()?.commander).toBe('Mine');
    expect(fleet('dusk')?.commander).toBe('Theirs');
    expect(data().currentYear).toBe(190);
    expect(data().conflicts).toEqual([]);
  });

  it('catches up and hears changes again once it is renewed', async () => {
    await openMap(look, 120);
    await loseSession();
    expect(note()).toBe(true);
    server.edit('custom_fleets', 'dusk', { commander: 'Meanwhile' });
    await wait(1000);
    expect(fleet('dusk')?.commander).toBe('Old');
    server.renewal = 'works';
    await wait(120_000);
    expect(fleet('dusk')?.commander).toBe('Meanwhile');
    expect(note()).toBe(false);
    server.edit('custom_fleets', 'dusk', { commander: 'Later' });
    await wait(1000);
    expect(fleet('dusk')?.commander).toBe('Later');
  });

  it('says why it cannot save, and saves later', async () => {
    await openMap(look, 120);
    act(() => data().updateFleetStats('dawn', { commander: 'Mine' }));
    await loseSession();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await wait(1000);
    expect(page()).toMatch(/confirm that you are signed in/i);
    expect(data().pendingChanges).toHaveLength(1);
    server.renewal = 'works';
    await wait(120_000);
    fireEvent.click(screen.getByRole('button', { name: /^(Save|Try again)$/ }));
    await wait(1000);
    expect(data().pendingChanges).toEqual([]);
    expect(server.tables.custom_fleets[0].commander).toBe('Mine');
  });

  it('does not show a map or send anyone away when it is opened in that state', async () => {
    server.renewal = 'unreachable';
    await openMap(look, -10);
    for (const seconds of [6, 10, 30]) {
      await wait(seconds * 1000);
      expect(path).toBe('/map');
      expect(document.querySelector('.map-look')).toBeNull();
      expect(page()).not.toContain('Access Restricted');
    }
    expect(page()).toMatch(/could not confirm your sign-in/i);
    server.renewal = 'works';
    await wait(120_000);
    expect(document.querySelector('.map-look')).not.toBeNull();
    expect(mayEdit()).toBe(true);
    expect(fleet()).toBeDefined();
  });
});

describe('someone who may no longer see the map', () => {
  it('does not find everything deleted', async () => {
    await openMap();
    await wait(2000);
    act(() => data().updateFleetStats('dawn', { commander: 'Mine' }));
    server.tables.profiles[0].role = 'user';
    const reads = [loadCustomSystems(), loadCustomFleets(), loadMapRow('fleet', 'dawn')];
    const results = Promise.allSettled(reads);
    server.drop();
    await wait(20_000);
    expect((await results).map((r) => r.status)).toEqual(['rejected', 'rejected', 'rejected']);
    expect(data().conflicts).toEqual([]);
    expect(fleet('dusk')).toBeDefined();
    expect(fleet()?.commander).toBe('Mine');
  });
});

describe('without a valid session', () => {
  it('no read of the map is believed, and nothing is sent', async () => {
    await openMap('modern', 120);
    const base = fleet()!;
    await loseSession();
    server.requests = [];
    const attempts = [
      loadCustomSystems(),
      loadCustomFleets(),
      loadFactions(),
      loadSetting('current_year'),
      loadMapRow('fleet', 'dawn'),
      saveFleet({ ...base, commander: 'X' }, 'ada', base),
    ].map((attempt) =>
      attempt.then(
        () => 'believed',
        (error: { code?: string }) => error.code,
      ),
    );
    await wait(1000);
    expect(new Set(await Promise.all(attempts))).toEqual(new Set(['no_session']));
    expect(server.requests).toEqual([]);
  });

  it('someone whose session really ended is asked to sign in', async () => {
    await openMap('modern', 120);
    act(() => data().updateFleetStats('dawn', { commander: 'Mine' }));
    server.renewal = 'refused';
    await wait(240_000);
    expect(path).toBe('/');
    expect(data().pendingChanges).toHaveLength(1);
  });

  it('a visitor who never signed in is sent to the front page', async () => {
    await openMap('modern', 120);
    cleanup();
    stored.delete(storageKey);
    render(
      <MemoryRouter initialEntries={['/map']}>
        <AuthProvider>
          <Site />
        </AuthProvider>
      </MemoryRouter>,
    );
    await wait(400);
    expect(path).toBe('/');
  });
});

describe.each(['modern', 'console'] as const)('%s: a connection that breaks', (look) => {
  /** Away for this long, and what others do in the meantime. */
  async function away(ms: number, meanwhile: () => void) {
    server.live = false;
    server.drop();
    await wait(ms / 2);
    meanwhile();
    await wait(ms / 2);
    server.live = true;
    await wait(40_000);
  }

  it('catches up with everything that happened, without loading the whole map', async () => {
    await openMap(look);
    await wait(15_000);
    act(() => choose({ kind: 'fleet', id: 'dusk' }, true));
    act(() => data().updateFleetStats('dawn', { commander: 'Mine' }));
    server.requests = [];
    await away(20_000, () => {
      server.edit('custom_fleets', 'dusk', { commander: 'Theirs' });
      server.edit('custom_systems', 'vhal', { name: 'Vhal Prime' });
      server.add('custom_fleets', FLEET('new', 'New Fleet'));
      server.edit('app_settings', 'current_year', { value: 200 });
      server.edit('custom_factions', 'clan', { label: 'New Clan' });
    });
    expect(fleet('dusk')?.commander).toBe('Theirs');
    expect(system()?.name).toBe('Vhal Prime');
    expect(fleet('new')).toBeDefined();
    expect(data().currentYear).toBe(200);
    expect(useFactionStore.getState().getFactionLabel('clan')).toBe('New Clan');
    expect(fleet()?.commander).toBe('Mine');
    expect(data().conflicts).toEqual([]);
    expect(useGalaxySelectionStore.getState().selectedFleetId).toBe('dusk');
    expect(fullReads()).toEqual([]);
  });

  it('asks about a change and a deletion as it does when it hears of them at once', async () => {
    await openMap(look);
    act(() => data().updateFleetStats('dawn', { commander: 'Mine' }));
    await away(20_000, () => server.edit('custom_fleets', 'dawn', { commander: 'Theirs' }));
    expect(page()).toContain('Someone else also changed Dawn');
    fireEvent.click(screen.getByRole('button', { name: 'Keep mine' }));
    act(() => choose({ kind: 'fleet', id: 'dusk' }, true));
    await wait(1000);
    await away(20_000, () => server.remove('custom_fleets', 'dusk'));
    expect(fleet('dusk')).toBeUndefined();
    expect(fleet()?.commander).toBe('Mine');
    await away(20_000, () => server.remove('custom_fleets', 'dawn'));
    expect(page()).toContain('Someone else deleted Dawn');
  });

  it('says that the map may be out of date, but only when it takes more than a moment', async () => {
    await openMap(look);
    await wait(15_000);
    expect(note()).toBe(false);
    server.drop();
    await wait(1500);
    expect(note()).toBe(false);
    await wait(15_000);
    expect(note()).toBe(false);

    server.live = false;
    server.drop();
    await wait(8000);
    expect(note()).toBe(true);
    // Unsaved work stays in reach, and so does the note.
    act(() => data().updateFleetStats('dawn', { commander: 'Mine' }));
    await wait(500);
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(note()).toBe(true);
    server.live = true;
    await wait(40_000);
    expect(note()).toBe(false);
  });

  it('tells someone who only looks as well', async () => {
    server.tables.profiles[0].role = 'galaxy_user';
    await openMap(look);
    await wait(2000);
    server.live = false;
    server.drop();
    await wait(8000);
    expect(mayEdit()).toBe(false);
    expect(note()).toBe(true);
  });
});

describe('the live channel', () => {
  it('misses nothing between loading and listening', async () => {
    server.listensAfter = 1500;
    await openMap();
    expect(fleet()).toBeDefined();
    server.edit('custom_fleets', 'dawn', { commander: 'In between' });
    await wait(15_000);
    expect(fleet()?.commander).toBe('In between');
  });

  it('comes back when the server closed it', async () => {
    await openMap();
    await wait(15_000);
    server.closeChannels();
    server.edit('custom_fleets', 'dawn', { commander: 'Unheard' });
    await wait(30_000);
    expect(fleet()?.commander).toBe('Unheard');
    server.edit('custom_fleets', 'dawn', { commander: 'Heard' });
    await wait(500);
    expect(fleet()?.commander).toBe('Heard');
  });

  it('does not ask for the map again and again when the connection flaps', async () => {
    await openMap();
    await wait(15_000);
    server.requests = [];
    for (let i = 0; i < 30; i++) {
      server.drop();
      await wait(2000);
    }
    server.edit('custom_fleets', 'dawn', { commander: 'Unheard' });
    await wait(20_000);
    expect(fullReads()).toEqual([]);
    // One look at each of the two lists, at most every ten seconds.
    expect(wholeReads().length).toBeLessThanOrEqual(2 * 9);
    expect(fleet()?.commander).toBe('Unheard');
  });

  it('keeps trying when catching up fails, and stops when the map is left', async () => {
    await openMap();
    await wait(15_000);
    server.intercept = (request, answer) =>
      request.params.get('select')?.includes('updated_at')
        ? { status: 500, body: { code: 'XX000', message: 'down' } }
        : answer();
    server.drop();
    server.edit('custom_fleets', 'dawn', { commander: 'Unheard' });
    await wait(30_000);
    expect(note()).toBe(true);
    expect(data().loadError).toBeNull();
    server.intercept = null;
    await wait(60_000);
    expect(fleet()?.commander).toBe('Unheard');
    expect(note()).toBe(false);
    await visit('/');
    await wait(1000);
    server.requests = [];
    server.drop();
    await wait(120_000);
    expect(wholeReads()).toEqual([]);
    expect(server.channels()).toEqual([]);
  });
});

describe('more than one page of planets and fleets', () => {
  const id = (n: number) => `item-${String(n).padStart(5, '0')}`;
  const many = <T,>(count: number, make: (id: string, name: string) => T) =>
    Array.from({ length: count }, (_, n) => make(id(n), `Item ${n}`));
  const load = async () => {
    stored.set(storageKey, JSON.stringify(server.session('ada')));
    void data().initializeData();
    await wait(1000);
  };

  beforeEach(() => {
    server.tables.custom_systems = many(2300, SYSTEM);
    server.tables.custom_fleets = many(1000, FLEET);
    server.tables.custom_factions = many(1100, (key, label) => ({
      id: key,
      label,
      marker_color: '#112233',
      bar_color: '#112233',
      sort_order: 9,
      is_builtin: false,
    }));
  });

  it.each([1000, 300])('loads all of them when the server sends %i at a time', async (rows) => {
    server.maxRows = rows;
    await load();
    expect(data().loadError).toBeNull();
    expect(data().systems.filter((s) => s.id.startsWith('item-'))).toHaveLength(2300);
    expect(data().fleets.filter((f) => f.id.startsWith('item-'))).toHaveLength(1000);
    expect(useFactionStore.getState().getFactionById(id(1099))).toBeDefined();
  });

  it('skips and repeats nothing when rows come and go between two pages', async () => {
    let answered = 0;
    server.intercept = (request, answer) => {
      const reply = answer();
      if (request.table === 'custom_systems' && ++answered === 1) {
        server.tables.custom_systems.splice(0, 5);
        server.tables.custom_systems.push(SYSTEM('item-01500b', 'Late'));
      }
      return reply;
    };
    await load();
    const loaded = data()
      .systems.map((s) => s.id)
      .filter((s) => s.startsWith('item-'));
    expect(new Set(loaded).size).toBe(loaded.length);
    for (let n = 5; n < 2300; n++) expect(loaded).toContain(id(n));
    expect(loaded).toContain('item-01500b');
  });

  it('counts as failed when one page does not arrive', async () => {
    server.intercept = (request, answer) =>
      request.table === 'custom_systems' && request.params.get('id')?.startsWith('gt.')
        ? { status: 500, body: { code: 'XX000', message: 'down' } }
        : answer();
    await load();
    expect(data().loadError).not.toBeNull();
    expect(system(id(1))).toBeUndefined();
  });

  it('catches up with all of them as well', async () => {
    await openMap();
    await wait(15_000);
    server.requests = [];
    server.live = false;
    server.drop();
    server.edit('custom_systems', id(2200), { name: 'Far Down' });
    server.remove('custom_systems', id(1500));
    server.live = true;
    await wait(40_000);
    expect(system(id(2200))?.name).toBe('Far Down');
    expect(system(id(1500))).toBeUndefined();
    expect(data().systems.filter((s) => s.id.startsWith('item-'))).toHaveLength(2299);
    expect(fullReads()).toEqual([]);
  });

  it('catches up even when the server sends fewer at a time than were asked for', async () => {
    server.maxRows = 25;
    server.tables.custom_systems = [];
    server.tables.custom_factions = [];
    server.tables.custom_fleets = many(10, FLEET);
    await openMap();
    await wait(15_000);
    server.live = false;
    server.drop();
    for (let n = 0; n < 41; n++) server.add('custom_fleets', FLEET(`late-${n}`, `Late ${n}`));
    server.live = true;
    await wait(40_000);
    expect(data().fleets.filter((f) => f.id.startsWith('late-'))).toHaveLength(41);
    expect(data().outOfDate).toBe(false);
  });
});

describe('a clock that is wrong', () => {
  const HOURS = 3600;
  /** Sets the clock of this computer, while the one of the server runs on. */
  const setClock = (seconds: number) => {
    vi.setSystemTime(Date.now() + seconds * 1000);
    server.ahead -= seconds;
  };
  const joins = () => {
    let count = 0;
    const listen = server.WebSocket.prototype.send;
    vi.spyOn(server.WebSocket.prototype, 'send').mockImplementation(function (
      this: WebSocket,
      data,
    ) {
      if (String(data).includes('phx_join')) count++;
      return listen.call(this, data);
    });
    return () => count;
  };
  const hears = async () => {
    server.edit('custom_fleets', 'dusk', { commander: `At ${Date.now()}` });
    const { commander } = server.tables.custom_fleets.find((f) => f.id === 'dusk')!;
    await wait(1000);
    return fleet('dusk')?.commander === commander;
  };

  it.each([2, 1, -2])('stays in touch when it is %i hours fast', async (hours) => {
    setClock(hours * HOURS);
    const opened = joins();
    await openMap();
    await wait(60_000);
    expect(server.renewals).toBeLessThanOrEqual(1);
    expect(opened()).toBeLessThanOrEqual(2);
    expect(note()).toBe(false);
    expect(await hears()).toBe(true);
    // Every hour the session is renewed, before it runs out.
    for (let n = 0; n < 4; n++) {
      await wait(1800_000);
      expect(await hears()).toBe(true);
    }
    expect(server.renewals).toBeLessThanOrEqual(4);
    expect(data().loadError).toBeNull();
    expect(mayEdit()).toBe(true);
  });

  it.each([5 * HOURS, -5 * HOURS])(
    'takes a jump of %i seconds while the map is open',
    async (by) => {
      await openMap();
      await wait(15_000);
      setClock(by);
      for (let n = 0; n < 12; n++) await wait(600_000);
      expect(await hears()).toBe(true);
      expect(note()).toBe(false);
      expect(mayEdit()).toBe(true);
      expect(server.renewals).toBeLessThanOrEqual(5);
      act(() => data().updateFleetStats('dawn', { commander: 'Mine' }));
      await act(() => data().saveAllChanges());
      expect(server.tables.custom_fleets[0].commander).toBe('Mine');
    },
  );

  it('comes back after a night asleep', async () => {
    await openMap();
    await wait(15_000);
    // Asleep, nothing runs and the connection is gone. The clock goes on.
    vi.setSystemTime(Date.now() + 9 * HOURS * 1000);
    server.drop();
    server.edit('custom_fleets', 'dusk', { commander: 'Overnight' });
    await wait(60_000);
    expect(fleet('dusk')?.commander).toBe('Overnight');
    expect(note()).toBe(false);
    expect(server.renewals).toBeLessThanOrEqual(2);
  });

  it('never renews without end, whatever it is that makes every session seem to have run out', async () => {
    const opened = joins();
    await openMap();
    await wait(15_000);
    // The server says so about every token, right after giving it out.
    server.intercept = () => ({ status: 401, body: { code: 'PGRST303', message: 'JWT expired' } });
    server.renewals = 0;
    for (let n = 0; n < 10; n++) {
      await wait(60_000);
      server.closeChannels();
    }
    expect(server.renewals).toBeGreaterThan(0);
    expect(server.renewals).toBeLessThanOrEqual(10);
    expect(opened()).toBeLessThanOrEqual(20);
    server.intercept = null;
    await wait(300_000);
    expect(await hears()).toBe(true);
    expect(mayEdit()).toBe(true);
  });

  it('does not sign anyone out because there were too many renewals', async () => {
    await openMap('modern', 120);
    server.mostRenewals = 0;
    act(() => data().updateFleetStats('dawn', { commander: 'Mine' }));
    await wait(600_000);
    expect(path).toBe('/map');
    expect(page()).not.toContain('Access Restricted');
    expect(server.renewals).toBeLessThanOrEqual(12);
    server.mostRenewals = Infinity;
    await wait(300_000);
    expect(note()).toBe(false);
    expect(await hears()).toBe(true);
    expect(fleet()?.commander).toBe('Mine');
  });
});

describe('many changes at once', () => {
  it('shows them together, in order, and the first one at once', async () => {
    server.tables.custom_systems = Array.from({ length: 150 }, (_, n) =>
      SYSTEM(`s-${n}`, `S ${n}`),
    );
    await openMap();
    await wait(15_000);
    let redrawn = 0;
    const stop = useGalaxyDataStore.subscribe((now, before) => {
      if (now.systems !== before.systems) redrawn++;
    });
    act(() => data().updateCustomSystemMarkerSize('s-7', 5));
    redrawn = 0;
    for (let n = 0; n < 150; n++) server.edit('custom_systems', `s-${n}`, { name: `New ${n}` });
    server.edit('custom_systems', 's-3', { name: 'Newest' });
    server.remove('custom_systems', 's-4');
    server.remove('custom_systems', 's-5');
    server.add('custom_systems', SYSTEM('s-5', 'Again'));
    await wait(0);
    expect(system('s-0')?.name).toBe('New 0');
    await wait(1000);
    stop();
    expect(redrawn).toBeLessThanOrEqual(5);
    expect(system('s-149')?.name).toBe('New 149');
    expect(system('s-3')?.name).toBe('Newest');
    expect(system('s-4')).toBeUndefined();
    expect(system('s-5')?.name).toBe('Again');
    expect(data().conflicts).toMatchObject([{ id: 's-7', deleted: false }]);
    expect(system('s-7')?.markerSize).toBe(5);
  });

  it('is one change to look at when many are caught up on', async () => {
    server.tables.custom_systems = Array.from({ length: 150 }, (_, n) =>
      SYSTEM(`s-${n}`, `S ${n}`),
    );
    await openMap();
    await wait(15_000);
    server.live = false;
    server.drop();
    await wait(500);
    for (let n = 0; n < 150; n++) server.edit('custom_systems', `s-${n}`, { name: `New ${n}` });
    let redrawn = 0;
    const stop = useGalaxyDataStore.subscribe((now, before) => {
      if (now.systems !== before.systems) redrawn++;
    });
    server.live = true;
    await wait(40_000);
    stop();
    expect(system('s-149')?.name).toBe('New 149');
    expect(redrawn).toBeLessThanOrEqual(3);
  });
});

describe.each(['modern', 'console'] as const)('%s: rights that are taken away', (look) => {
  const role = async (name: string) => {
    server.tables.profiles[0].role = name;
    await wait(61_000);
  };
  const openName = async () => {
    act(() => choose({ kind: 'fleet', id: 'dawn' }, true));
    await wait(500);
    if (look === 'console') fireEvent.click(screen.getByRole('switch', { name: 'Edit' }));
    else fireEvent.click(screen.getByRole('button', { name: /^Name: / }));
    return screen.getByRole('textbox', { name: 'Name' });
  };

  it('keeps what was being typed with the other unsaved work, and says so', async () => {
    await openMap(look);
    const field = await openName();
    fireEvent.change(field, { target: { value: 'Half a na' } });
    server.tables.profiles[0].role = 'galaxy_user';
    await wait(59_800);
    // Read the message before it goes away by itself.
    for (let i = 0; i < 8 && !useGalaxyUIStore.getState().toast; i++) await wait(500);
    expect(useGalaxyUIStore.getState().toast?.message).toMatch(/no longer edit/);
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    expect(data().pendingChanges.map((c) => c.fields)).toEqual([['name']]);
    await role('admin');
    expect(fleet()?.name).toBe('Half a na');
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
  });

  it.each([
    ['the map is taken away as well', () => void (server.tables.profiles[0].role = 'user')],
    ['the session ends', () => void supabase.auth.signOut({ scope: 'local' })],
  ])('keeps what was being typed when %s', async (_, leave) => {
    await openMap(look);
    const field = await openName();
    fireEvent.change(field, { target: { value: 'Half a na' } });
    leave();
    await wait(61_000);
    expect(screen.queryByRole('textbox', { name: 'Name' })).toBeNull();
    expect(data().pendingChanges.map((c) => c.fields)).toEqual([['name']]);
  });

  it('lets go of what was being typed when its owner chose to sign out', async () => {
    await openMap(look);
    const field = await openName();
    fireEvent.change(field, { target: { value: 'Half a na' } });
    act(() => {
      forgetUnsavedWork();
      void supabase.auth.signOut({ scope: 'local' });
    });
    await wait(1000);
    expect(data().pendingChanges).toEqual([]);
  });

  it('shows the shared map until the rights come back, and then the unsaved work again', async () => {
    await openMap(look);
    act(() => {
      void data().removeCustomFleet('dawn');
      data().updateFleetStats('dusk', { name: 'Mine' });
      void data().addCustomFleet({ ...fleet('dusk')!, id: 'fresh', name: 'Fresh' });
    });
    const names = () => data().fleets.map((f) => f.name);
    expect(names()).toEqual(['Mine', 'Fresh']);
    await role('galaxy_user');
    expect(names().sort()).toEqual(['Dawn', 'Dusk']);
    server.edit('custom_fleets', 'dawn', { name: 'Theirs' });
    await wait(500);
    expect(names().sort()).toEqual(['Dusk', 'Theirs']);
    expect(data().pendingChanges).toHaveLength(3);
    await role('admin');
    expect(names()).toEqual(['Mine', 'Fresh']);
    expect(data().conflicts).toMatchObject([{ id: 'dawn', deleted: false }]);
  });

  it('does not hand it to whoever signs in next', async () => {
    await openMap(look);
    const field = await openName();
    fireEvent.change(field, { target: { value: 'Half a na' } });
    server.tables.profiles[1].role = 'galaxy_user';
    void supabase.auth.signInWithPassword({ email: 'ben@example.test', password: 'x' });
    await wait(2000);
    expect(mayEdit()).toBe(false);
    expect(data().pendingChanges).toEqual([]);
    expect(fleet()?.name).toBe('Dawn');
  });

  it.each([
    ['a change', () => data().updateFleetStats('dawn', { commander: 'Mine' })],
    ['a deletion', () => void data().removeCustomFleet('dawn')],
    [
      'something new',
      () => void data().addCustomFleet({ ...fleet()!, id: 'fresh', name: 'Fresh' }),
    ],
  ])('says so when %s is refused', async (_, change) => {
    for (const name of ['galaxy_user', 'user']) {
      server.tables.profiles[0].role = 'admin';
      await openMap(look);
      act(change);
      server.tables.profiles[0].role = name;
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await wait(1000);
      expect(page()).toMatch(/no longer change the map/i);
      expect(page()).not.toMatch(/Someone else|Check your connection/);
      expect(data().pendingChanges).toHaveLength(1);
      expect(fleet('dusk')).toBeDefined();
      cleanup();
      data().forgetChanges();
    }
  });
});

describe('when the answer to a save gets lost', () => {
  let attempt = 0;
  /** The server stores the next change, but nobody hears back. */
  const loseAnswer = () => {
    server.intercept = (request, answer) => {
      if (request.method === 'GET') return answer();
      server.intercept = null;
      answer();
      throw new TypeError('Failed to fetch');
    };
  };
  /** The next change gets no answer, and nothing else does until the connection is back. */
  const goOffline = (arrives = true) => {
    let sent = false;
    server.live = false;
    server.drop();
    server.intercept = (request, answer) => {
      if (request.method !== 'GET' && !sent) {
        sent = true;
        if (arrives) answer();
      }
      throw new TypeError('Failed to fetch');
    };
  };
  const save = async () => {
    void data().saveAllChanges();
    await wait(500);
  };

  it.each([
    ['fleet', () => data().updateFleetStats('dawn', { commander: 'Mine' })],
    [
      'planet',
      () => data().updatePlanetStats('vhal', 'vhal-1', { description: 'Mine', climate: 'Cold' }),
    ],
    ['year', () => data().setCurrentYear(195)],
    ['deletion', () => void data().removeCustomFleet('dawn')],
  ])('recognises its own change to a %s when it comes back', async (_, change) => {
    await openMap();
    act(change);
    loseAnswer();
    await save();
    await wait(1000);
    expect(data().conflicts).toEqual([]);
    expect(data().pendingChanges).toEqual([]);
    expect(data().writeError).toBeNull();
  });

  it.each([
    ['fleet', () => data().updateFleetStats('dawn', { commander: 'Mine' })],
    ['year', () => data().setCurrentYear(195)],
  ])('recognises it when it only looks for it on the next try (%s)', async (_, change) => {
    await openMap();
    await wait(15_000);
    act(change);
    goOffline();
    await save();
    expect(data().pendingChanges).toHaveLength(1);
    expect(page()).toMatch(/Check your connection/);
    server.intercept = null;
    await save();
    expect(data().conflicts).toEqual([]);
    expect(data().pendingChanges).toEqual([]);
  });

  it('keeps what was typed after it', async () => {
    await openMap();
    act(() => data().updateFleetStats('dawn', { commander: 'Mine' }));
    loseAnswer();
    void data().saveAllChanges();
    act(() => data().updateFleetStats('dawn', { name: 'Later' }));
    await wait(1000);
    expect(data().conflicts).toEqual([]);
    expect(data().pendingChanges.map((c) => c.fields)).toEqual([['name']]);
    expect(fleet()).toMatchObject({ commander: 'Mine', name: 'Later' });
  });

  it('still asks when someone else changed it after that', async () => {
    await openMap();
    act(() => data().updateFleetStats('dawn', { commander: 'Mine' }));
    server.intercept = (request) => {
      if (request.method === 'GET') throw new TypeError('Failed to fetch');
      server.intercept = null;
      server.edit('custom_fleets', 'dawn', { commander: 'Theirs' });
      throw new TypeError('Failed to fetch');
    };
    await save();
    await wait(1000);
    expect(data().conflicts).toHaveLength(1);
    expect(data().pendingChanges).toHaveLength(1);
  });

  /** A new fleet whose first save got no answer, while this tab hears of nothing. */
  const placeUnanswered = async (arrives = true) => {
    await openMap();
    await wait(15_000);
    act(() => void data().addCustomFleet({ ...fleet()!, id: 'new', name: 'New' }));
    goOffline(arrives);
    await save();
    expect(server.tables.custom_fleets).toHaveLength(arrives ? 3 : 2);
  };
  const press = async (name: string) => {
    fireEvent.click(screen.getByRole('button', { name }));
    await wait(500);
  };

  // Nothing tells these two apart for certain, so the person who placed it is asked.
  it.each([
    ['was deleted since', true, 'Leave it out', 2],
    ['never arrived', false, 'Place it again', 3],
  ])('asks before it sends something new again that %s', async (_, arrives, answer, left) => {
    await placeUnanswered(arrives);
    if (arrives) server.remove('custom_fleets', 'new');
    server.intercept = null;
    await save();
    expect(page()).toContain('New may have been saved already');
    expect(server.tables.custom_fleets).toHaveLength(2);
    await press(answer);
    await save();
    expect(server.tables.custom_fleets).toHaveLength(left);
    expect(data().fleets).toHaveLength(left);
    expect(data().conflicts).toEqual([]);
    expect(data().pendingChanges).toEqual([]);
  });

  it.each([true, false])(
    'deletes something new for good, whether or not it had arrived (%s)',
    async (arrives) => {
      await placeUnanswered(arrives);
      act(() => remove({ kind: 'fleet', fleet: fleet('new')! }));
      expect(fleet('new')).toBeUndefined();
      expect(data().pendingChanges).toMatchObject([{ id: 'new', change: 'deleted' }]);
      server.intercept = null;
      await save();
      expect(server.tables.custom_fleets).toHaveLength(2);
      expect(data().conflicts).toEqual([]);
      expect(data().pendingChanges).toEqual([]);
    },
  );

  describe('and nothing else gets through either', () => {
    const stored = (id = 'dawn') => server.tables.custom_fleets.find((f) => f.id === id);
    const undoButton = () => screen.queryByRole('button', { name: 'Undo the last change' });
    const WAITS = /not known yet whether the last save of D.* arrived.*cannot be undone/;
    const start = async (change: () => void, arrives = true) => {
      await openMap();
      await wait(15_000);
      act(change);
      goOffline(arrives);
      await save();
      expect(data().pendingChanges).toMatchObject([{ unanswered: true }]);
    };
    const rename = () => data().updateFleetStats('dawn', { name: 'Dawn Two' });
    const CHANGES: Array<[string, () => void]> = [
      ['a deletion', () => void data().removeCustomFleet('dawn')],
      ['a new commander', () => data().updateFleetStats('dawn', { commander: 'Mine' })],
    ];

    it.each(CHANGES)('nothing takes back %s that may have arrived', async (_, change) => {
      await start(change);
      const shown = fleet()?.commander;
      expect(page()).toMatch(WAITS);
      expect(undoButton()).toBeNull();
      act(() => {
        data().undo();
        data().undoDeletion({ kind: 'fleet', id: 'dawn' });
        data().revertChange('fleet', 'dawn');
        void data().discardAllChanges();
      });
      expect(fleet()?.commander).toBe(shown);
      expect(data().pendingChanges).toHaveLength(1);
      // The connection is back, and the tab finds out by itself.
      server.intercept = null;
      await wait(11_000);
      expect(data().pendingChanges).toEqual([]);
      expect(fleet()?.commander).toBe(stored()?.commander);
      expect(page()).not.toMatch(WAITS);
    });

    it.each(CHANGES)('%s that never arrived can be taken back afterwards', async (_, change) => {
      await start(change, false);
      server.intercept = null;
      await wait(11_000);
      expect(page()).not.toMatch(WAITS);
      expect(data().pendingChanges).toHaveLength(1);
      fireEvent.click(undoButton()!);
      expect(data().pendingChanges).toEqual([]);
      expect(fleet()?.commander).toBe('Old');
      expect(stored()?.commander).toBe('Old');
    });

    it('a correction afterwards is saved, however often looking for it fails', async () => {
      await start(() => data().updateFleetStats('dawn', { commander: 'Mine' }));
      act(() => data().updateFleetStats('dawn', { commander: 'Old' }));
      // The correction itself can be taken back.
      act(() => data().undo());
      expect(fleet()?.commander).toBe('Mine');
      act(() => data().updateFleetStats('dawn', { commander: 'Old' }));
      for (let n = 0; n < 3; n++) {
        await save();
        // The client tries a read again by itself for a while.
        await wait(20_000);
        expect(data().pendingChanges).toMatchObject([{ id: 'dawn', unanswered: true }]);
        expect(page()).toMatch(WAITS);
      }
      server.intercept = null;
      act(() => data().updateFleetStats('dusk', { commander: 'Second' }));
      await save();
      expect(stored('dusk')?.commander).toBe('Second');
      expect(stored()?.commander).toBe('Old');
      expect(data().pendingChanges).toEqual([]);
    });

    it('discarding keeps only what may have arrived', async () => {
      await start(rename);
      act(() => {
        data().updateFleetStats('dawn', { commander: 'Later' });
        data().updateFleetStats('dusk', { commander: 'Mine' });
        void data().discardAllChanges();
      });
      expect(data().pendingChanges).toMatchObject([{ id: 'dawn', fields: ['name'] }]);
      expect(fleet('dusk')?.commander).toBe('Old');
    });

    it('a new fleet does not come back after it was taken away', async () => {
      await placeUnanswered();
      act(() => data().undo());
      expect(fleet('new')).toBeDefined();
      server.intercept = null;
      await wait(11_000);
      expect(data().pendingChanges).toEqual([]);
      expect(fleet('new')).toBeDefined();
      expect(stored('new')).toBeDefined();
    });

    it('taking away a new fleet that someone changed since is a question', async () => {
      await placeUnanswered();
      act(() => void data().removeCustomFleet('new'));
      // Someone who saw it on the shared map gives it a name, and this tab does not hear of it.
      const { tell } = server;
      server.tell = () => {};
      server.edit('custom_fleets', 'new', { name: 'Theirs' });
      server.tell = tell;
      server.intercept = null;
      await wait(11_000);
      expect(data().pendingChanges).toMatchObject([{ id: 'new', change: 'deleted' }]);
      expect(data().conflicts).toMatchObject([{ id: 'new', deleted: false }]);
      act(() => data().resolveConflict(data().conflicts[0], 'local'));
      await save();
      expect(stored('new')).toBeUndefined();
      expect(fleet('new')).toBeUndefined();
      expect(data().pendingChanges).toEqual([]);
    });

    it('later work on a new fleet joins what someone changed on it since', async () => {
      await placeUnanswered();
      act(() => data().updateFleetStats('new', { commander: 'Mine' }));
      server.edit('custom_fleets', 'new', { name: 'Theirs' });
      server.intercept = null;
      await wait(11_000);
      act(() => data().resolveConflict(data().conflicts[0], 'local'));
      await save();
      expect(stored('new')).toMatchObject({ name: 'Theirs', commander: 'Mine' });
      expect(data().pendingChanges).toEqual([]);
    });

    it('opening the map again tells as well', async () => {
      await start(rename);
      await visit('/');
      server.intercept = null;
      await visit('/map');
      await wait(500);
      expect(data().pendingChanges).toEqual([]);
      expect(fleet()?.name).toBe('Dawn Two');
    });
  });

  it.each([
    ['New', { bar_color: '#333333' }, true, { label: 'New', bar_color: '#333333' }],
    ['Newer', { bar_color: '#333333' }, true, { label: 'Newer', bar_color: '#333333' }],
    ['New', { label: 'Theirs' }, true, { label: 'Theirs', bar_color: '#123456' }],
    ['Newer', { label: 'Theirs' }, false, { label: 'Theirs', bar_color: '#123456' }],
  ])(
    'leaves a new faction to whoever changed it since (as %s, after %j)',
    async (label, theirs, works, result) => {
      const id = `new_${++attempt}`;
      await openMap();
      const share = async (name: string) => {
        let shared: boolean | undefined;
        const colors = { markerColor: '#123456', barColor: '#123456' };
        void useFactionStore
          .getState()
          .createFaction({ id, label: name, ...colors })
          .then((done) => (shared = done));
        await wait(20_000);
        return shared;
      };
      server.intercept = (request, answer) => {
        if (request.table !== 'custom_factions') return answer();
        if (request.method === 'POST') answer();
        throw new TypeError('Failed to fetch');
      };
      expect(await share('New')).toBe(false);
      server.intercept = null;
      server.edit('custom_factions', id, theirs);
      await wait(1000);
      expect(await share(label)).toBe(works);
      expect(server.tables.custom_factions[1]).toMatchObject(result);
      const shown = useFactionStore.getState().getFactionById(id);
      expect(shown).toMatchObject({ label: result.label, barColor: result.bar_color });
    },
  );

  it('remembers that something new was deleted while it was being saved', async () => {
    await openMap();
    await wait(15_000);
    act(() => void data().addCustomFleet({ ...fleet()!, id: 'new', name: 'New' }));
    let finish = () => {};
    server.intercept = (request, answer) => {
      if (request.method !== 'POST' || request.table !== 'custom_fleets') return answer();
      server.intercept = null;
      const result = answer();
      return new Promise((resolve) => (finish = () => resolve(result)));
    };
    await save();
    expect(data().isWriting).toBe(true);
    // The live message about it came first.
    expect(data().versions('fleet').has('new')).toBe(true);
    act(() => remove({ kind: 'fleet', fleet: fleet('new')! }));
    expect(fleet('new')).toBeUndefined();
    finish();
    await wait(500);
    expect(fleet('new')).toBeUndefined();
    expect(data().pendingChanges).toMatchObject([{ id: 'new', change: 'deleted' }]);
    await save();
    expect(server.tables.custom_fleets).toHaveLength(2);
  });
});

describe('someone else who signs in in another tab', () => {
  it('sends nothing of whoever is still here, before this tab has heard of it', async () => {
    await openMap();
    act(() => {
      data().updateFleetStats('dawn', { name: 'Private' });
      data().updatePlanetStats('vhal', 'vhal-1', { climate: 'Private' });
      data().setCurrentYear(195);
    });
    stored.set(storageKey, JSON.stringify(server.session('ben')));
    void data().saveAllChanges();
    const { createFaction, updateFaction } = useFactionStore.getState();
    void createFaction({ id: 'x', label: 'X', markerColor: '#123456', barColor: '#123456' });
    void updateFaction('clan', { label: 'Private' });
    await wait(1000);
    const written = server.requests.filter((r) => r.method !== 'GET' && r.table !== 'audit_logs');
    expect(written).toEqual([]);
    expect(data().pendingChanges).toHaveLength(3);
    expect(page()).toMatch(/Could not confirm that you are signed in/);
  });
});

describe('what a read says and what live messages say', () => {
  it('shows something made again, though the messages about it lag behind a read', async () => {
    await openMap();
    await wait(15_000);
    const [old] = server.tables.custom_fleets;
    const again = { ...old, name: 'Again', updated_at: server.stamp() };
    server.tables.custom_fleets[0] = again;
    void data().initializeData();
    await wait(500);
    expect(fleet()?.name).toBe('Again');
    server.tell('custom_fleets', 'DELETE', old);
    server.tell('custom_fleets', 'INSERT', again);
    await wait(500);
    expect(fleet()?.name).toBe('Again');
  });

  it('drops a read from before a break in the connection', async () => {
    await openMap();
    await wait(15_000);
    const [old] = server.tables.custom_fleets.splice(0, 1);
    let finish = () => {};
    server.intercept = (request, answer) => {
      if (request.table !== 'custom_fleets' || !request.params.has('id')) return answer();
      server.intercept = null;
      const result = answer();
      return new Promise((resolve) => (finish = () => resolve(result)));
    };
    server.tell('custom_fleets', 'UPDATE', { id: 'dawn', updated_at: server.stamp() });
    await wait(500);
    server.drop();
    server.tables.custom_fleets.push({ ...old, name: 'Again', updated_at: server.stamp() });
    await wait(60_000);
    expect(fleet()?.name).toBe('Again');
    finish();
    await wait(500);
    expect(fleet()?.name).toBe('Again');
  });

  it('goes on saying that the map is out of date while a changed row does not come', async () => {
    await openMap();
    await wait(15_000);
    server.live = false;
    server.drop();
    server.edit('custom_fleets', 'dawn', { name: 'Theirs' });
    await wait(15_000);
    expect(note()).toBe(true);
    // The role is gone for exactly as long as this one question takes.
    server.intercept = (request, answer) => {
      if (!request.params.get('id')?.startsWith('in.')) return answer();
      server.intercept = null;
      server.tables.profiles[0].role = 'user';
      const result = answer();
      server.tables.profiles[0].role = 'admin';
      return result;
    };
    server.live = true;
    for (let i = 0; i < 200 && server.intercept; i++) await wait(500);
    expect(server.intercept).toBeNull();
    expect(fleet()?.name).toBe('Dawn');
    expect(note()).toBe(true);
    await wait(10_000);
    expect(fleet()?.name).toBe('Theirs');
    expect(note()).toBe(false);
  });
});

describe('deleting what someone else has just changed', () => {
  it('asks about their version when it came while the question was open', async () => {
    const [first] = server.tables.custom_systems[0].planets as object[];
    const planets = [first, { ...first, id: 'b', name: 'B' }];
    server.tables.custom_systems[0].planets = planets;
    await openMap();
    await wait(15_000);
    act(() => remove({ kind: 'system', system: system()! }));
    server.edit('custom_systems', 'vhal', {
      planets: planets.map((p) => ({ ...p, climate: 'Theirs' })),
    });
    await wait(500);
    act(() => useGalaxyUIStore.getState().question!.onConfirm());
    await wait(100);
    expect(page()).toMatch(/Someone else changed Vhal, which you deleted/);
    expect(screen.getByRole('button', { name: 'Bring theirs back' })).toBeTruthy();
  });

  it('does not ask when only this person saved it in the meantime', async () => {
    await openMap();
    await wait(15_000);
    act(() => data().updateFleetStats('dawn', { commander: 'Mine' }));
    const seen = fleet()!;
    void data().saveAllChanges();
    await wait(1000);
    act(() => remove({ kind: 'fleet', fleet: seen }));
    expect(data().conflicts).toEqual([]);
    expect(data().pendingChanges).toMatchObject([{ change: 'deleted' }]);
  });
});

describe('two planets of one system with the same ID', () => {
  it('edits, shows and saves the one that was meant', async () => {
    const [first] = server.tables.custom_systems[0].planets as object[];
    server.tables.custom_systems[0].planets = [first, { ...first, name: 'B', description: 'B' }];
    await openMap();
    act(() => choose({ kind: 'system', id: 'vhal' }, true));
    await wait(500);
    fireEvent.click(screen.getByRole('button', { name: /^B/ }));
    await wait(500);
    fireEvent.click(screen.getByRole('button', { name: /^Planetary record: / }));
    const field = screen.getByRole('textbox', { name: 'Planetary record' });
    fireEvent.change(field, { target: { value: 'New record' } });
    fireEvent.blur(field);
    void data().saveAllChanges();
    await wait(500);
    expect(server.tables.custom_systems[0].planets).toEqual([
      first,
      { ...first, name: 'B', description: 'New record' },
    ]);
  });
});

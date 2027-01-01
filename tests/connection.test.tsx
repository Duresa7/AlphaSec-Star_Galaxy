import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import type { NavigateFunction } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapLook } from '../src/types';
import type { Answer } from './support/fakeSupabase';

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
import {
  commitMarkerMove,
  designPlanet,
  finishBuilder,
  outfitFleet,
  previewMarkerMove,
  remove,
  setDown,
  startMoving,
  undo,
  undoDeletion,
} from '../src/components/map/core/actions';
import { catchUpWith } from '../src/components/map/core/catchUp';
import { FactionManager } from '../src/components/map/core/FactionManager';
import { choose } from '../src/components/map/core/selection';
import { landing } from '../src/components/map/scene/mapView';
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
import '../src/components/map/classic/Classic';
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
  screen.queryAllByRole('button', { name: /^(Add a planet or fleet|Build|Create Planet)$/ })
    .length > 0;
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

describe.each(['classic', 'modern', 'console'] as const)(
  '%s: a session that cannot be renewed',
  (look) => {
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
  },
);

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

describe.each(['classic', 'modern', 'console'] as const)('%s: a connection that breaks', (look) => {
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

  it('gets all 1000 changed fleets in one slow read after a disconnect', async () => {
    server.tables.custom_systems = [];
    server.tables.custom_factions = [];
    await openMap();
    await wait(15_000);
    server.live = false;
    server.drop();
    for (const row of server.tables.custom_fleets) {
      row.ship_count = 55;
      row.updated_at = server.stamp();
    }
    server.requests = [];
    const starts: number[] = [];
    let end = 0;
    server.intercept = async (request, answer) => {
      if (request.table === 'custom_fleets' && request.params.get('select') === '*') {
        starts.push(Date.now());
        await new Promise((resolve) => setTimeout(resolve, 1000));
        end = Date.now();
      }
      return answer();
    };
    server.live = true;
    await wait(40_000);
    expect(data().fleets.filter((f) => f.shipCount === 55)).toHaveLength(1000);
    expect(data().outOfDate).toBe(false);
    expect(end - starts[0]).toBe(1000);
    expect(server.requests.filter((r) => r.table === 'custom_fleets')).toHaveLength(2);
  });

  describe('catching up by ID or by page', () => {
    beforeEach(() => {
      server.tables.custom_systems = [];
      server.tables.custom_factions = [];
    });
    const catchUp = () =>
      catchUpWith('fleet', {
        signal: new AbortController().signal,
        deleted: () => false,
        onDelete: (key) => data().applyRemoteFleetDelete(key),
      });
    const reads = () =>
      server.requests
        .filter((r) => r.table === 'custom_fleets' && r.params.get('select') === '*')
        .map((r) => r.params.get('id'));

    it.each([
      [1, 1],
      [50, 50],
      [1000, 0],
      [1000, 1],
      [1000, 51],
      [52, 51],
    ])('keeps reads targeted with %i fleets and %i changes', async (total, changed) => {
      server.tables.custom_fleets = many(total, FLEET);
      await load();
      for (let n = 0; n < changed; n++) server.edit('custom_fleets', id(n), { ship_count: 42 });
      server.requests = [];
      await catchUp();
      const ids = Array.from({ length: changed }, (_, n) => id(n));
      expect(reads()).toEqual(
        [ids.slice(0, 50), ids.slice(50)]
          .filter((batch) => batch.length)
          .map((batch) => `in.(${batch.join(',')})`),
      );
      expect(data().fleets.filter((f) => f.shipCount === 42)).toHaveLength(changed);
    });

    it('handles short pages, local edits, a deletion and a row added after the version list', async () => {
      server.tables.custom_fleets = many(101, FLEET);
      await load();
      data().updateFleetStats(id(0), { commander: 'Local' });
      server.tables.custom_fleets = many(100, FLEET).map((row) => ({
        ...row,
        commander: 'Remote',
      }));
      server.maxRows = 40;
      server.requests = [];
      server.intercept = (request, answer) => {
        if (
          request.table === 'custom_fleets' &&
          request.params.get('select') === '*' &&
          !request.params.has('id')
        ) {
          server.tables.custom_fleets.push(FLEET('extra', 'Extra'));
        }
        return answer();
      };
      await catchUp();
      expect(reads()).toEqual([null, `gt.${id(38)}`, `gt.${id(78)}`]);
      expect(fleet('extra')).toBeUndefined();
      expect(fleet(id(100))).toBeUndefined();
      expect(fleet(id(0))?.commander).toBe('Local');
      expect(data().conflicts).toMatchObject([{ id: id(0), deleted: false }]);
      expect(data().fleets.filter((f) => f.commander === 'Remote')).toHaveLength(99);
    });

    it.each(['failure', 'lost access'])(
      'discards partial pages on %s and can retry',
      async (problem) => {
        server.tables.custom_fleets = many(60, FLEET);
        await load();
        server.tables.custom_fleets = many(60, FLEET).map((row) => ({ ...row, ship_count: 42 }));
        server.maxRows = 30;
        server.requests = [];
        server.intercept = (request, answer) => {
          if (
            request.table === 'custom_fleets' &&
            request.params.get('select') === '*' &&
            request.params.get('id')?.startsWith('gt.')
          ) {
            if (problem === 'failure') return { status: 400, body: { message: 'down' } };
            server.tables.profiles[0].role = 'user';
          }
          return answer();
        };
        await expect(catchUp()).rejects.toMatchObject({
          message: expect.stringContaining(problem === 'failure' ? 'down' : 'may not see the map'),
        });
        expect(data().fleets.filter((f) => f.shipCount === 12)).toHaveLength(60);
        server.tables.profiles[0].role = 'admin';
        server.intercept = null;
        server.requests = [];
        await catchUp();
        expect(reads()).toEqual([null, `gt.${id(29)}`]);
        expect(data().fleets.filter((f) => f.shipCount === 42)).toHaveLength(60);
      },
    );

    // Every row changed, which is read by page, and all but one, which is read by ID.
    describe.each([
      ['page', 60],
      ['ID', 59],
    ])('by %s', (_, changed) => {
      /** Does something once the versions are known, right before the first rows are read. */
      const beforeRows = (act: () => void) => {
        let done = false;
        server.intercept = (request, answer) => {
          if (!done && request.table === 'custom_fleets' && request.params.get('select') === '*') {
            done = true;
            act();
          }
          return answer();
        };
      };
      beforeEach(async () => {
        server.tables.custom_fleets = many(60, FLEET);
        await load();
        for (let n = 0; n < changed; n++) server.edit('custom_fleets', id(n), { ship_count: 42 });
      });

      it('does not take a row that is missing for a deletion until the list says so', async () => {
        beforeRows(() => server.remove('custom_fleets', id(5)));
        await expect(catchUp()).rejects.toThrow('Not every fleet that changed has come.');
        expect(fleet(id(5))?.shipCount).toBe(12);
        expect(data().fleets.filter((f) => f.shipCount === 42)).toHaveLength(changed - 1);
        await catchUp();
        expect(fleet(id(5))).toBeUndefined();
        expect(data().fleets).toHaveLength(59);
      });

      it('deletes nothing when the role is lost after the version list', async () => {
        beforeRows(() => (server.tables.profiles[0].role = 'user'));
        await expect(catchUp()).rejects.toThrow();
        expect(data().fleets.filter((f) => f.shipCount === 12)).toHaveLength(60);
        server.tables.profiles[0].role = 'admin';
        await catchUp();
        expect(data().fleets.filter((f) => f.shipCount === 42)).toHaveLength(changed);
      });
    });

    it.each([
      [1000, 1000, 1],
      [2500, 2500, 3],
      [2500, 120, 3],
    ])('of %i fleets reads %i in %i requests, each once', async (total, changed, requests) => {
      server.tables.custom_fleets = many(total, FLEET);
      await load();
      for (let n = 0; n < changed; n++) server.edit('custom_fleets', id(n), { ship_count: 42 });
      server.requests = [];
      const sent: unknown[] = [];
      server.intercept = (request, answer) => {
        const reply = answer();
        if (request.params.get('select') === '*') {
          sent.push(...(reply.body as Array<{ id: string }>).map((row) => row.id));
        }
        return reply;
      };
      await catchUp();
      expect(reads()).toHaveLength(requests);
      expect(sent).toEqual(Array.from({ length: changed }, (_, n) => id(n)));
      expect(data().fleets.filter((f) => f.shipCount === 42)).toHaveLength(changed);
    });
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

describe('a read of the map that gets no answer, or a late one', () => {
  type Ask = { table: string; params: URLSearchParams };
  const lists = (r: Ask) => !!r.params.get('select')?.includes('updated_at');
  const planets = (r: Ask) => r.table === 'custom_systems' && lists(r);
  const later = <T,>(ms: number, answer: () => T) =>
    new Promise<T>((resolve) => setTimeout(() => resolve(answer()), ms));
  const never = () => new Promise<never>(() => {});
  const begin = async () => {
    await openMap();
    await wait(15_000);
    server.drop();
  };

  it.each<[string, (r: Ask) => boolean]>([
    ['list of planets', planets],
    ['list of fleets', (r) => r.table === 'custom_fleets' && lists(r)],
    ['changed fleets', (r) => r.table === 'custom_fleets' && !lists(r)],
    ['year', (r) => r.table === 'app_settings'],
    ['factions', (r) => r.table === 'custom_factions'],
    ['role', (r) => r.table === 'profiles'],
  ])('asks for the %s again, and ignores the first answer after that', async (_, lost) => {
    let asked = 0;
    let release: (() => void) | undefined;
    await begin();
    act(() => data().updateFleetStats('dawn', { commander: 'Mine' }));
    server.requests = [];
    server.intercept = (request, answer) => {
      if (!lost(request) || ++asked > 1) return answer();
      const old = answer();
      return new Promise((resolve) => (release = () => resolve(old)));
    };
    // With no planet left, it is the role that tells whether they are really gone.
    server.remove('custom_systems', 'vhal');
    server.edit('custom_fleets', 'dusk', { commander: 'Missed' });
    server.edit('app_settings', 'current_year', { value: 201 });
    server.edit('custom_factions', 'clan', { label: 'Missed' });
    await wait(12_000);
    expect(data().outOfDate).toBe(true);
    // Another lost connection neither helps nor hurts.
    server.drop();
    await wait(21_000);
    const isCurrent = () => {
      expect(data().outOfDate).toBe(false);
      expect(system()).toBeUndefined();
      expect(fleet('dusk')?.commander).toBe('Missed');
      expect(data().currentYear).toBe(201);
      expect(useFactionStore.getState().getFactionLabel('clan')).toBe('Missed');
      expect(fleet()?.commander).toBe('Mine');
      expect(data().pendingChanges).toHaveLength(1);
    };
    isCurrent();
    release!();
    await wait(500);
    isCurrent();
    expect(server.requests.filter((r) => r.method !== 'GET')).toEqual([]);
  });

  it.each([29_000, 31_500, 100_000, 300_000])(
    'takes an answer that needs %i ms as soon as it is there',
    async (ms) => {
      await begin();
      server.edit('custom_systems', 'vhal', { name: 'Renamed' });
      server.intercept = (request, answer) =>
        request.table === 'custom_systems' ? later(ms, answer) : answer();
      // The list and then the planet, after a second to connect.
      await wait(1000 + 2 * ms - 1000);
      expect(system()?.name).toBe('Vhal');
      await wait(1500);
      expect(system()?.name).toBe('Renamed');
      expect(data().outOfDate).toBe(false);
    },
  );

  it('keeps asking, with one more request at a time, until an answer comes', async () => {
    await begin();
    const start = Date.now();
    const asked: number[] = [];
    server.edit('custom_systems', 'vhal', { name: 'Renamed' });
    server.intercept = (request, answer) => {
      if (!planets(request)) return answer();
      asked.push(Math.floor((Date.now() - start) / 1000));
      return asked.length < 7 ? never() : answer();
    };
    await wait(935_000);
    expect(asked).toEqual([1, 32, 92, 212, 452, 692, 932]);
    expect(system()?.name).toBe('Renamed');
    expect(data().outOfDate).toBe(false);
  });

  it('asks only once when every answer takes 20 seconds, however many pages there are', async () => {
    server.tables.custom_systems = Array.from({ length: 1000 }, (_, n) => SYSTEM(`p${n}`, 'P'));
    await openMap();
    await wait(15_000);
    server.maxRows = 100;
    server.drop();
    server.edit('custom_systems', 'p999', { name: 'Renamed' });
    let asked = 0;
    server.intercept = (request, answer) => {
      if (request.table !== 'custom_systems') return answer();
      asked++;
      return later(20_000, answer);
    };
    await wait(222_000);
    expect(system('p999')?.name).toBe('Renamed');
    expect(data().outOfDate).toBe(false);
    // Ten pages of the list and the one planet.
    expect(asked).toBe(11);
  });

  it('asks again for just the page that got lost', async () => {
    server.tables.custom_systems = Array.from({ length: 30 }, (_, n) => SYSTEM(`p${n + 10}`, 'P'));
    await openMap();
    await wait(15_000);
    server.maxRows = 10;
    server.drop();
    server.remove('custom_systems', 'p15');
    const asked: Array<string | null> = [];
    server.intercept = (request, answer) => {
      if (!planets(request)) return answer();
      asked.push(request.params.get('id'));
      return asked.length === 2 ? never() : answer();
    };
    await wait(31_000);
    expect(data().systems.filter((s) => /^p\d/.test(s.id))).toHaveLength(30);
    await wait(2000);
    expect(asked).toEqual([null, 'gt.p20', 'gt.p20', 'gt.p30']);
    expect(data().systems.filter((s) => /^p\d/.test(s.id))).toHaveLength(29);
    expect(system('p15')).toBeUndefined();
  });

  it('does not bring back what was deleted while the second answer was on its way', async () => {
    await begin();
    server.edit('custom_fleets', 'dusk', { commander: 'Missed' });
    let asked = 0;
    server.intercept = (request, answer) => {
      if (request.table !== 'custom_fleets' || lists(request)) return answer();
      if (++asked === 1) return never();
      const old = answer();
      return later(5000, () => old);
    };
    await wait(34_000);
    expect(asked).toBe(2);
    server.remove('custom_fleets', 'dusk');
    await wait(1000);
    expect(fleet('dusk')).toBeUndefined();
    await wait(20_000);
    expect(fleet('dusk')).toBeUndefined();
    expect(data().outOfDate).toBe(false);
  });

  it('asks again for one fleet whose change came without its ships', async () => {
    await begin();
    await wait(15_000);
    vi.spyOn(server, 'told').mockImplementation(({ composition: _, ...row }) => row);
    let asked = 0;
    server.intercept = (request, answer) =>
      request.table === 'custom_fleets' && !lists(request) && ++asked === 1 ? never() : answer();
    server.edit('custom_fleets', 'dusk', { commander: 'Missed' });
    await wait(30_000);
    expect(asked).toBe(1);
    expect(fleet('dusk')?.commander).not.toBe('Missed');
    await wait(3000);
    expect(asked).toBe(2);
    expect(fleet('dusk')?.commander).toBe('Missed');
  });

  it('does not wait for it before trying again after another read failed', async () => {
    await begin();
    let failed = 0;
    let years = 0;
    server.intercept = (request, answer) => {
      if (request.table === 'app_settings' && ++years === 1) return never();
      if (planets(request) && ++failed === 1) return { status: 400, body: { message: 'down' } };
      return answer();
    };
    server.edit('app_settings', 'current_year', { value: 201 });
    await wait(12_000);
    expect(data().currentYear).toBe(201);
    expect(data().outOfDate).toBe(false);
  });

  it('does not ask twice when the map opens, which is given up before that', async () => {
    let asked = 0;
    server.intercept = (request, answer) => {
      if (request.table !== 'custom_systems') return answer();
      asked++;
      return never();
    };
    await openMap();
    await wait(30_000);
    expect(data().loadError).not.toBeNull();
    expect(asked).toBe(1);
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
    server.requests = [];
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
    expect(fullReads().map((r) => r.table)).toEqual(['custom_systems']);
    expect(system('s-149')?.name).toBe('New 149');
    expect(redrawn).toBeLessThanOrEqual(3);
  });
});

describe.each(['classic', 'modern', 'console'] as const)(
  '%s: rights that are taken away',
  (look) => {
    const role = async (name: string) => {
      server.tables.profiles[0].role = name;
      await wait(61_000);
    };
    const openName = async () => {
      act(() => choose({ kind: 'fleet', id: 'dawn' }, true));
      await wait(500);
      fireEvent.click(screen.getByRole('button', { name: /^Name: / }));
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
  },
);

/**
 * Holds on to the next change to the map. `arrive` lets the server store it, `answer` tells this tab
 * as well, and `lose` breaks the connection under it, after which it can still arrive.
 */
const holdSave = () => {
  const held = { arrive: () => {}, answer: () => {}, lose: () => {} };
  server.intercept = (request, answer) => {
    if (request.method === 'GET') return answer();
    server.intercept = null;
    let result: Answer | undefined;
    held.arrive = () => void (result ??= answer());
    return new Promise((resolve, reject) => {
      held.lose = () => reject(new TypeError('Failed to fetch'));
      held.answer = () => {
        held.arrive();
        resolve(result!);
      };
    });
  };
  return held;
};
const save = async (ms = 100) => {
  void data().saveAllChanges();
  await wait(ms);
};
const row = (id = 'dawn') => server.tables.custom_fleets.find((f) => f.id === id);
const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await wait(300);
};
const closeTab = () => {
  const close = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(close);
  return close.defaultPrevented;
};
const message = () => useGalaxyUIStore.getState().toast?.message;
const openPanel = async (where: Parameters<typeof choose>[0]) => {
  act(() => choose(where, true));
  await wait(500);
};
const openName = async () => {
  await openPanel({ kind: 'fleet', id: 'dawn' });
  fireEvent.click(screen.getByRole('button', { name: /^Name: / }));
  return screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' });
};

describe('while something is being saved', () => {
  const dawn = { kind: 'fleet', id: 'dawn' } as const;
  const vhalOne = { kind: 'system', id: 'vhal' } as const;
  const COMMANDER = () => void data().updateFleetStats('dawn', { commander: 'Mine' });
  const CLIMATE = () => void data().updatePlanetStats('vhal', 'vhal-1', { climate: 'Mine' });
  const EVERYTHING: Array<[string, () => void]> = [
    ['a field', () => data().updateFleetStats('dawn', { commander: 'Again' })],
    ['its old value', () => data().updateFleetStats('dawn', { commander: 'Old' })],
    ['the marker size', () => data().updateFleetMarkerSize('dawn', 7)],
    ['a move', () => void commitMarkerMove('fleet', 'dawn', { x: 9, z: 9 }, { x: 1, z: 1 })],
    ['deleting', () => remove({ kind: 'fleet', fleet: fleet()! })],
    ['Undo', undo],
    ['undoing a deletion', () => undoDeletion(dawn)],
    ['giving it up', () => data().revertChange('fleet', 'dawn')],
    ['discarding everything', () => data().discardAllChanges()],
  ];

  it.each(EVERYTHING)('%s does nothing to it', async (_, attempt) => {
    await openMap();
    act(COMMANDER);
    const held = holdSave();
    await save();
    const before = [fleet(), data().pendingChanges];
    act(attempt);
    expect([fleet(), data().pendingChanges]).toEqual(before);
    held.answer();
    await wait(500);
    expect(data().pendingChanges).toEqual([]);
    expect(data().canUndo).toBe(false);
    expect(row()?.commander).toBe('Mine');
    expect(fleet()?.commander).toBe('Mine');
  });

  it('says why, unless what was typed is kept for later', async () => {
    await openMap();
    act(COMMANDER);
    const held = holdSave();
    await save();
    act(() => void data().updateFleetStats('dawn', { name: 'Typed' }, false));
    expect(message()).toBeUndefined();
    act(() => data().updateFleetMarkerSize('dawn', 7));
    expect(message()).toMatch(/^Saving Dawn\. You can change it again as soon as that is done/);
    held.answer();
    await wait(500);
  });

  it.each([
    [
      'a planet',
      CLIMATE,
      () => {
        void data().updatePlanetStats('vhal', 'vhal-1', { climate: 'Again' });
        data().updatePlanetShare('vhal', 'vhal-1', 'clan', 40);
        data().renameCustomSystem('vhal', 'Again');
        data().updateCustomSystemMarkerSize('vhal', 7);
        void commitMarkerMove('system', 'vhal', { x: 9, z: 9 }, { x: 1, z: 1 });
        remove({ kind: 'system', system: system()! });
      },
      () => system(),
    ],
    [
      'the year',
      () => void data().setCurrentYear(195),
      () => void data().setCurrentYear(196),
      () => data().currentYear,
    ],
  ])('changes nothing about %s either', async (_, change, attempts, shown) => {
    await openMap();
    act(change);
    const held = holdSave();
    await save();
    const before = shown();
    act(attempts);
    expect(shown()).toEqual(before);
    held.answer();
    await wait(500);
    expect(data().pendingChanges).toEqual([]);
    expect(data().canUndo).toBe(false);
  });

  it('puts a marker back that was being dragged when it began', async () => {
    await openMap();
    act(COMMANDER);
    act(() => previewMarkerMove('fleet', 'dawn', { x: 5, z: 5 }));
    const held = holdSave();
    await save();
    act(() => previewMarkerMove('fleet', 'dawn', { x: 6, z: 6 }));
    act(() => void commitMarkerMove('fleet', 'dawn', { x: 7, z: 7 }, { x: 1, z: 1 }));
    expect(fleet()?.position).toMatchObject({ x: 1, z: 1 });
    held.answer();
    await wait(500);
    expect(fleet()?.position).toMatchObject({ x: 1, z: 1 });
    expect(row()).toMatchObject({ position_x: 1, position_z: 1 });
  });

  it('lets someone set down what they were moving once it is saved', async () => {
    await openMap();
    act(() => startMoving({ kind: 'fleet', fleet: fleet()! }));
    act(COMMANDER);
    const held = holdSave();
    await save();
    landing.point = { x: 4, z: 4 };
    await act(() => setDown());
    expect(useGalaxyUIStore.getState().placement).toMatchObject({ kind: 'move', id: 'dawn' });
    held.answer();
    await wait(500);
    await act(() => setDown());
    expect(fleet()?.position).toMatchObject({ x: 4, z: 4 });
    expect(data().pendingChanges).toMatchObject([{ fields: ['position'] }]);
  });

  it('leaves everything else to be changed, undone, saved and given up', async () => {
    await openMap();
    act(COMMANDER);
    const held = holdSave();
    await save();
    act(() => void data().updateFleetStats('dusk', { commander: 'First' }));
    act(() => undo());
    expect(fleet('dusk')?.commander).toBe('Old');
    act(() => void data().updateFleetStats('dusk', { commander: 'Second' }));
    await save(500);
    expect(row('dusk')?.commander).toBe('Second');
    act(CLIMATE);
    act(() => data().discardAllChanges());
    expect(data().pendingChanges).toMatchObject([{ id: 'dawn', lock: 'saving' }]);
    held.answer();
    await wait(500);
    expect(data().pendingChanges).toEqual([]);
    expect(row()?.commander).toBe('Mine');
  });

  it('takes back one step at a time afterwards', async () => {
    await openMap();
    act(COMMANDER);
    const held = holdSave();
    await save();
    act(() => void data().updateFleetStats('dawn', { name: 'Too early' }));
    held.answer();
    await wait(500);
    act(() => void data().updateFleetStats('dawn', { commander: 'Keep this' }));
    await wait(1000);
    act(() => remove({ kind: 'fleet', fleet: fleet()! }));
    act(() => undoDeletion(dawn));
    expect(fleet()).toMatchObject({ name: 'Dawn', commander: 'Keep this' });
    act(() => void data().updateFleetStats('dawn', { name: 'Undo this' }));
    act(() => undo());
    expect(fleet()).toMatchObject({ name: 'Dawn', commander: 'Keep this' });
  });

  it('warns before the tab is closed, until the outcome is known', async () => {
    await openMap();
    act(() => void data().updateFleetStats('dawn', { shipCount: 89 }));
    const held = holdSave();
    await save();
    act(() => void data().updateFleetStats('dawn', { shipCount: 12 }));
    expect(closeTab()).toBe(true);
    held.lose();
    server.live = false;
    server.drop();
    await wait(1000);
    expect(data().pendingChanges).toMatchObject([{ lock: 'checking' }]);
    expect(closeTab()).toBe(true);
    held.arrive();
    await wait(6000);
    expect(data().pendingChanges).toEqual([]);
    expect(closeTab()).toBe(false);
  });

  it('says nothing about a save that takes no longer than usual', async () => {
    await openMap();
    await openPanel(dawn);
    act(COMMANDER);
    const held = holdSave();
    await save(500);
    expect(page()).not.toMatch(/You can change it again/);
    await wait(200);
    expect(page()).toMatch(/Saving Dawn\. You can change it again/);
    held.answer();
    await wait(300);
    expect(page()).not.toMatch(/You can change it again/);
  });

  describe.each(['classic', 'modern', 'console'] as const)('%s', (look) => {
    it('keeps what is being typed, and hands it over when that is done', async () => {
      await openMap(look);
      act(COMMANDER);
      const field = await openName();
      field.focus();
      fireEvent.change(field, { target: { value: 'Half' } });
      const held = holdSave();
      await save(1500);
      expect(document.activeElement).toBe(field);
      fireEvent.change(field, { target: { value: 'Half a name' } });
      await wait(1500);
      expect(field.value).toBe('Half a name');
      fireEvent.blur(field);
      await wait(100);
      expect(page() + field.value).toContain('Half a name');
      expect(data().pendingChanges.map((c) => c.fields)).toEqual([['commander']]);
      held.answer();
      await wait(500);
      expect(row()).toMatchObject({ name: 'Dawn', commander: 'Mine' });
      expect(data().pendingChanges.map((c) => c.fields)).toEqual([['name']]);
      expect(data().conflicts).toEqual([]);
      expect(fleet()?.name).toBe('Half a name');
      act(() => undo());
      expect(fleet()).toMatchObject({ name: 'Dawn', commander: 'Mine' });
    });

    it('keeps it when its field has gone in the meantime', async () => {
      await openMap(look);
      act(COMMANDER);
      const field = await openName();
      fireEvent.change(field, { target: { value: 'Typed' } });
      const held = holdSave();
      await save(1000);
      fireEvent.blur(field);
      act(() => choose({ kind: 'system', id: 'vhal' }));
      await wait(1000);
      held.answer();
      await wait(500);
      expect(data().pendingChanges.map((c) => c.fields)).toEqual([['name']]);
      expect(fleet()?.name).toBe('Typed');
    });

    it('lets go of it when Escape is pressed instead', async () => {
      await openMap(look);
      act(COMMANDER);
      const field = await openName();
      fireEvent.change(field, { target: { value: 'Typed' } });
      const held = holdSave();
      await save(1000);
      fireEvent.keyDown(field, { key: 'Escape' });
      held.answer();
      await wait(500);
      expect(data().pendingChanges).toEqual([]);
      expect(fleet()?.name).toBe('Dawn');
    });
  });

  it('asks about what was typed if someone else changed the same in the meantime', async () => {
    await openMap();
    act(COMMANDER);
    const field = await openName();
    fireEvent.change(field, { target: { value: 'Typed' } });
    const held = holdSave();
    await save(1000);
    fireEvent.blur(field);
    held.answer();
    // Both live messages come before the answer is dealt with, or right after it.
    server.edit('custom_fleets', 'dawn', { name: 'Theirs' });
    await wait(500);
    expect(data().conflicts).toMatchObject([{ id: 'dawn', deleted: false }]);
    expect(fleet()?.name).toBe('Typed');
  });

  it('keeps a point of interest that was added meanwhile', async () => {
    await openMap('console');
    act(CLIMATE);
    await openPanel(vhalOne);
    fireEvent.click(screen.getByRole('tab', { name: 'The world' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Points of interest' }));
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Points of interest' });
    const held = holdSave();
    await save(500);
    fireEvent.change(field, { target: { value: 'Old gate, Tower' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(field.value).toBe('Old gate, Tower');
    held.answer();
    await wait(500);
    expect(field.value).toBe('');
    expect(system()?.planets[0].notable).toEqual(['Old gate', 'Tower']);
    expect(data().pendingChanges.map((c) => c.fields)).toEqual([['notable']]);
  });

  it.each(['fleet', 'planet'] as const)('finishes a %s in its builder afterwards', async (kind) => {
    await openMap();
    act(kind === 'fleet' ? COMMANDER : CLIMATE);
    act(() => (kind === 'fleet' ? outfitFleet(fleet()!) : designPlanet(system()!.planets[0])));
    const held = holdSave();
    await save(200);
    const { builder, setBuilder } = useGalaxyUIStore.getState();
    act(() => {
      if (builder?.kind === 'fleet') {
        setBuilder({ ...builder, draft: { ...builder.draft, faction: 'sith_empire' } });
      } else if (builder?.kind === 'planet') {
        const appearance = { ...builder.draft.appearance, rings: 0.9 };
        setBuilder({ ...builder, draft: { ...builder.draft, appearance } });
      }
    });
    act(() => finishBuilder());
    expect(useGalaxyUIStore.getState().builder).not.toBeNull();
    await wait(1000);
    expect(page()).toMatch(/You can change it again as soon as that is done/);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Use this/ }).disabled).toBe(
      true,
    );
    held.answer();
    await wait(500);
    expect(useGalaxyUIStore.getState().builder).toBeNull();
    if (kind === 'fleet')
      expect(fleet()).toMatchObject({ faction: 'sith_empire', commander: 'Mine' });
    else
      expect(system()?.planets[0]).toMatchObject({ climate: 'Mine', appearance: { rings: 0.9 } });
    expect(data().pendingChanges).toHaveLength(1);
    expect(data().conflicts).toEqual([]);
  });

  it('applies nothing from a builder that was closed instead', async () => {
    await openMap();
    act(COMMANDER);
    act(() => outfitFleet(fleet()!));
    const held = holdSave();
    await save(200);
    act(() => finishBuilder());
    act(() => useGalaxyUIStore.getState().setBuilder(null));
    held.answer();
    await wait(500);
    expect(data().pendingChanges).toEqual([]);
  });

  it('stops waiting for an answer that never comes, and holds up nothing else', async () => {
    await openMap();
    await wait(15_000);
    act(COMMANDER);
    holdSave();
    await save(14_000);
    expect(data().pendingChanges).toMatchObject([{ id: 'dawn', lock: 'saving' }]);
    act(() => void data().updateFleetStats('dusk', { commander: 'Second' }));
    await save(500);
    expect(row('dusk')?.commander).toBe('Second');
    expect(data().pendingChanges).toMatchObject([{ id: 'dawn' }]);
    await wait(8000);
    // It was looked for, and it had not arrived.
    expect(data().pendingChanges).toMatchObject([{ id: 'dawn', fields: ['commander'] }]);
    expect(data().pendingChanges[0].lock).toBeUndefined();
    expect(page()).toMatch(/Could not save Dawn/);
    await save(500);
    expect(data().pendingChanges).toEqual([]);
    expect(row()?.commander).toBe('Mine');
  });

  it('sends many changes side by side, so that one without an answer does not hold up the rest', async () => {
    const ids = Array.from({ length: 20 }, (_, n) => `f${n}`);
    server.tables.custom_fleets = ids.map((id) => FLEET(id, id));
    await openMap();
    act(() => ids.forEach((id) => void data().updateFleetStats(id, { commander: 'Mine' })));
    holdSave();
    await save(1000);
    expect(data().pendingChanges).toHaveLength(1);
    expect(server.tables.custom_fleets.filter((f) => f.commander === 'Mine')).toHaveLength(19);
  });
});

/** The page of the datapad and the part of it where something is edited, if it has to be opened. */
const PLACES: Array<[RegExp, page: string, part?: string]> = [
  [/^(Climate|Terrain)$/, 'The world', 'The world'],
  [/^Points of interest$/, 'The world', 'Points of interest'],
  [/ count$|^Ships in total$/, 'Ships', 'Ships'],
  [/^(Commander|Type)$/, 'Overview'],
];
const reveal = (label: string) => {
  const [, tab, part] = PLACES.find(([name]) => name.test(label)) ?? [];
  if (!tab) return;
  // Classic has no pages to turn to.
  const page = screen.queryByRole('tab', { name: tab });
  if (page) fireEvent.click(page);
  const closed = part
    ? screen.queryByRole('button', { name: `Edit ${part}` })
    : screen.queryByRole('button', { name: new RegExp(`^${label}: `) });
  if (closed) fireEvent.click(closed);
};

/** Types into a field and leaves it. */
const type = (label: string, value: string) => {
  reveal(label);
  const field = screen.getByLabelText<HTMLInputElement>(label, { selector: 'input, textarea' });
  act(() => field.focus());
  fireEvent.change(field, { target: { value } });
  act(() => field.blur());
};

describe('several things typed into one item while it is being saved', () => {
  const dawn = { kind: 'fleet', id: 'dawn' } as const;
  const commander = () => act(() => void data().updateFleetStats('dawn', { commander: 'Mine' }));
  const ship = (name: string, quantity: number, more = {}) => ({
    ...{ catalogId: name, name, shipClass: 'Cruiser', modelType: null, quantity },
    ...more,
  });
  const numbers = (list: unknown) => (list as Array<{ quantity: number }>).map((s) => s.quantity);
  const openShips = async (look: MapLook, composition: unknown[]) => {
    Object.assign(row()!, { composition });
    await openMap(look);
    await openPanel(dawn);
    reveal('Ships in total');
  };

  it.each(['console', 'modern', 'classic'] as const)(
    'keeps every number of ships (%s)',
    async (look) => {
      await openShips(look, [ship('Valor', 10), ship('Swift', 2), ship('Nova', 5)]);
      commander();
      const held = holdSave();
      await save();
      type('Valor count', '13');
      type('Swift count', '7');
      // Whoever thinks again means the last one.
      type('Swift count', '8');
      held.answer();
      await wait(500);
      expect(data().conflicts).toEqual([]);
      expect(numbers(fleet()?.composition)).toEqual([13, 8, 5]);
      // Each is a step of its own to take back.
      act(undo);
      expect(numbers(fleet()?.composition)).toEqual([13, 2, 5]);
      type('Swift count', '8');
      await save(500);
      expect(data().pendingChanges).toEqual([]);
      expect(numbers(row()?.composition)).toEqual([13, 8, 5]);
    },
  );

  it('keeps them next to what someone else changed, and tells two of the same ship apart', async () => {
    const twice = [
      ship('Wasp', 2, { catalogId: 'red', isCustomEntry: true }),
      ship('Wasp', 3, { catalogId: 'blue', isCustomEntry: true }),
      ship('Valor', 9),
    ];
    await openShips('console', twice);
    commander();
    const held = holdSave();
    await save();
    held.arrive();
    const [first, second] = screen.getAllByLabelText('Wasp count', { selector: 'input' });
    for (const [field, value] of [
      [second, '30'],
      [first, '20'],
    ] as const) {
      act(() => field.focus());
      fireEvent.change(field, { target: { value } });
      act(() => field.blur());
    }
    type('Valor count', '90');
    server.edit('custom_fleets', 'dawn', { name: 'Theirs' });
    await wait(500);
    held.answer();
    await wait(500);
    expect(numbers(fleet()?.composition)).toEqual([20, 30, 90]);
    expect(page()).toContain('Someone else also changed');
    await press('Keep mine');
    await save(500);
    expect(row()).toMatchObject({ name: 'Theirs', commander: 'Mine' });
    expect(numbers(row()?.composition)).toEqual([20, 30, 90]);
  });

  it('keeps a number typed in the panel next to one from the builder', async () => {
    await openShips('console', [ship('Valor', 10), ship('Swift', 2)]);
    commander();
    const held = holdSave();
    await save();
    type('Valor count', '13');
    act(() => outfitFleet(fleet()!));
    const { builder, setBuilder } = useGalaxyUIStore.getState();
    if (builder?.kind !== 'fleet') throw new Error('No builder');
    const composition = builder.draft.composition.map((s) =>
      s.name === 'Swift' ? { ...s, quantity: 7 } : s,
    );
    act(() => setBuilder({ ...builder, draft: { ...builder.draft, composition } }));
    act(() => finishBuilder());
    held.answer();
    await wait(500);
    expect(numbers(fleet()?.composition)).toEqual([13, 7]);
  });

  it('keeps every tag, also when the panel was closed in between', async () => {
    server.tables.custom_systems[0].planets = [
      { id: 'vhal-1', name: 'Vhal', type: 'ice', faction: 'neutral', notable: ['Port'] },
    ];
    await openMap('console');
    const vhal = { kind: 'system', id: 'vhal' } as const;
    await openPanel(vhal);
    act(() => void data().updatePlanetStats('vhal', 'vhal-1', { climate: 'Cold' }));
    const held = holdSave();
    await save();
    type('Points of interest', 'Mine');
    type('Climate', 'Wet');
    act(() => choose(dawn, true));
    await wait(1000);
    act(() => choose(vhal, true));
    await wait(1000);
    type('Points of interest', 'Dock');
    type('Climate', 'Windy');
    held.answer();
    await wait(500);
    expect(data().conflicts).toEqual([]);
    await save(500);
    const [planet] = server.tables.custom_systems[0].planets as Array<Record<string, unknown>>;
    expect(planet).toMatchObject({
      notable: ['Port', 'Mine', 'Dock'],
      climate: 'Cold, Wet, Windy',
    });
  });

  it('keeps what was typed about every planet of a system', async () => {
    const planet = (id: string) => ({ id, name: id, type: 'ice', faction: 'neutral' });
    server.tables.custom_systems[0].planets = [planet('one'), planet('two')];
    await openMap('console');
    act(() => void data().renameCustomSystem('vhal', 'Pair'));
    const held = holdSave();
    await save();
    for (const planetId of ['one', 'two']) {
      act(() => choose({ kind: 'system', id: 'vhal', planetId }, true));
      await wait(500);
      type('Terrain', `${planetId} hills`);
      type('Type', `${planetId} moon`);
      act(() => choose(dawn, true));
      await wait(1000);
    }
    held.answer();
    await wait(500);
    await save(500);
    expect(server.tables.custom_systems[0]).toMatchObject({
      name: 'Pair',
      planets: [
        { terrain: 'one hills', customType: 'one moon' },
        { terrain: 'two hills', customType: 'two moon' },
      ],
    });
  });

  it('asks when they typed what was there before their save, and someone else a third number', async () => {
    await openMap('console');
    await wait(16_000);
    await openPanel(dawn);
    act(() => void data().updateFleetStats('dawn', { shipCount: 89, commander: 'Mine' }));
    const held = holdSave();
    await save();
    held.arrive();
    await wait(500);
    type('Ships in total', '12');
    server.edit('custom_fleets', 'dawn', { ship_count: 40, commander: 'Old' });
    await wait(500);
    held.lose();
    await wait(6000);
    expect(fleet()).toMatchObject({ shipCount: 12, commander: 'Mine' });
    expect(page()).toMatch(/12 ships without a list in all instead of 40/);
    await press('Keep mine');
    await save(500);
    expect(row()).toMatchObject({ ship_count: 12, commander: 'Mine' });
  });

  it('asks as well when they typed the old total and someone else listed the ships', async () => {
    await openMap('console');
    await wait(16_000);
    await openPanel(dawn);
    act(() => void data().updateFleetStats('dawn', { shipCount: 89 }));
    const held = holdSave();
    await save();
    type('Ships in total', '12');
    server.edit('custom_fleets', 'dawn', { composition: [ship('Valor', 8)], ship_count: 8 });
    await wait(500);
    held.lose();
    await wait(6000);
    expect(fleet()).toMatchObject({ shipCount: 12 });
    expect(page()).toMatch(/Keeping yours replaces their ships.*12 ships without a list/);
    await press('Keep mine');
    await save(500);
    expect(row()).toMatchObject({ ship_count: 12, composition: [] });
  });

  it('asks when their save and what someone else made of it are heard of together', async () => {
    await openMap('console');
    await wait(16_000);
    await openPanel(dawn);
    commander();
    const held = holdSave();
    await save();
    held.lose();
    await wait(100);
    type('Commander', 'Typed');
    // The first message shows at once, and those right after it all together.
    server.edit('custom_fleets', 'dusk', { name: 'Other' });
    held.arrive();
    server.edit('custom_fleets', 'dawn', { commander: 'Theirs' });
    await wait(500);
    expect(fleet()?.commander).toBe('Typed');
    expect(page()).toContain('Someone else also changed');
    await press('Keep mine');
    await save(500);
    expect(row()?.commander).toBe('Typed');
  });

  it('shows the faction someone else gave a planet with its marker, whatever is asked', async () => {
    await openMap('console');
    await wait(16_000);
    await openPanel({ kind: 'system', id: 'vhal' });
    act(() => void data().updatePlanetStats('vhal', 'vhal-1', { climate: 'Cold' }));
    const held = holdSave();
    await save();
    held.arrive();
    type('Climate', 'Wet');
    const [planet] = server.tables.custom_systems[0].planets as Array<Record<string, unknown>>;
    server.edit('custom_systems', 'vhal', { planets: [{ ...planet, faction: 'sith_empire' }] });
    await wait(500);
    held.answer();
    await wait(500);
    expect(page()).toContain('Someone else also changed');
    expect(system()?.faction).toBe(system()?.planets[0].faction);
    await press('Keep mine');
    await save(500);
    const [stored] = server.tables.custom_systems[0].planets as Array<Record<string, unknown>>;
    expect(stored).toMatchObject({ faction: 'sith_empire', climate: 'Cold, Wet' });
  });

  it('does the same about the year', async () => {
    await openMap('console');
    await wait(16_000);
    act(() => void data().setCurrentYear(195));
    const held = holdSave();
    await save();
    type('Year', '190');
    expect(data().pendingChanges).toMatchObject([{ lock: 'saving' }]);
    server.edit('app_settings', 'current_year', { value: 200 });
    act(() => data().applyRemoteYear(200));
    held.lose();
    await wait(8000);
    expect(data().currentYear).toBe(190);
    expect(data().conflicts).toMatchObject([{ kind: 'timeline' }]);
    await press('Keep mine');
    await save(500);
    expect(server.tables.app_settings[0].value).toBe(190);
  });

  it('puts it in the version to download if someone else deleted the fleet', async () => {
    await openMap();
    await wait(16_000);
    const field = await openName();
    commander();
    const held = holdSave();
    await save();
    held.arrive();
    await wait(500);
    act(() => field.focus());
    fireEvent.change(field, { target: { value: 'Long new name' } });
    act(() => field.blur());
    server.remove('custom_fleets', 'dawn');
    await wait(500);
    held.answer();
    await wait(500);
    expect(page()).toContain('Someone else deleted Dawn');
    expect(data().conflicts[0].savedCopy).toMatchObject({
      name: 'Long new name',
      commander: 'Mine',
    });
  });
});

describe('a place on the map with more digits than the server gives back', () => {
  // The server says 92.2783876719382 and -33.3333333333333.
  const spot = { x: 92.27838767193818, z: -33.333333333333336 };
  const drag = (kind: 'system' | 'fleet', id: string, to = spot, from = { x: 1, z: 1 }) =>
    act(() => void commitMarkerMove(kind, id, to, from));
  const asked = () => /Someone else|clashes with/.test(page()) || data().conflicts.length > 0;

  it.each([
    ['fleet', 'dawn'],
    ['system', 'vhal'],
  ] as const)('blames nobody for moving a %s when the answer gets lost', async (kind, id) => {
    await openMap();
    await wait(16_000);
    drag(kind, id);
    const held = holdSave();
    await save();
    held.arrive();
    held.lose();
    await wait(8000);
    expect(asked()).toBe(false);
    expect(data().pendingChanges).toEqual([]);
  });

  it('nor for placing a new one that arrives after the page gave up', async () => {
    await openMap();
    await wait(16_000);
    const position = fleet()!.position.clone().set(spot.x, 0, spot.z);
    act(() => void data().addCustomFleet({ ...fleet()!, id: 'new', name: 'New', position }));
    const held = holdSave();
    await save();
    held.lose();
    await wait(8000);
    expect(page()).toContain('may have been saved already');
    held.arrive();
    await wait(1000);
    expect(asked()).toBe(false);
    expect(data().pendingChanges).toEqual([]);
    expect(server.tables.custom_fleets.filter((f) => f.id === 'new')).toHaveLength(1);
  });

  it('nor for picking a marker up while its last move is being saved', async () => {
    await openMap();
    await wait(16_000);
    drag('fleet', 'dawn');
    const held = holdSave();
    await save();
    const { x, z } = fleet()!.position;
    held.answer();
    await wait(500);
    drag('fleet', 'dawn', { x: 5, z: 5 }, { x, z });
    expect(asked()).toBe(false);
    await save(500);
    expect(row()).toMatchObject({ position_x: 5, position_z: 5 });
  });

  it('still counts the smallest move', async () => {
    Object.assign(row()!, { position_x: spot.x, position_z: spot.z });
    await openMap();
    const from = { x: fleet()!.position.x, z: fleet()!.position.z };
    drag('fleet', 'dawn', { x: from.x + 1e-9, z: from.z }, from);
    expect(data().pendingChanges).toMatchObject([{ id: 'dawn', fields: ['position'] }]);
    await save(500);
    expect(row()?.position_x).not.toBe(spot.x);
    expect(row()?.position_x).toBeCloseTo(spot.x + 1e-9, 12);
  });

  it('leaves the stored place alone when something else is saved', async () => {
    Object.assign(row()!, { position_x: spot.x, position_z: spot.z });
    await openMap();
    act(() => void data().updateFleetStats('dawn', { commander: 'Mine' }));
    server.edit('custom_fleets', 'dawn', { name: 'Theirs' });
    await wait(500);
    await press('Keep mine');
    await save(500);
    expect(row()).toMatchObject({
      ...{ commander: 'Mine', name: 'Theirs' },
      ...{ position_x: spot.x, position_z: spot.z },
    });
  });
});

describe('when it cannot be found out who is saving', () => {
  const LOOKUPS: Array<[string, () => Promise<Response>]> = [
    ['gets no answer', () => new Promise(() => {})],
    ['fails', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['is refused', async () => new Response('{"msg":"no"}', { status: 403 })],
  ];
  const lookup = (how: () => Promise<Response>, ms = 0) => {
    const ask = global.fetch;
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
      if (!String(args[0]).endsWith('/auth/v1/user')) return ask(...args);
      await new Promise((resolve) => setTimeout(resolve, ms));
      return how();
    });
    return () => void vi.stubGlobal('fetch', ask);
  };

  it.each(
    LOOKUPS.flatMap(([says, how]) => [
      { says, how, work: 'a change' },
      { says, how, work: 'a deletion' },
    ]),
  )('asks about $work that someone else outran when that $says', async ({ how, work }) => {
    await openMap();
    await wait(16_000);
    act(() => {
      if (work === 'a deletion') remove({ kind: 'fleet', fleet: fleet()! });
      else void data().updateFleetStats('dawn', { commander: 'Mine' });
      void data().updateFleetStats('dusk', { commander: 'Mine' });
    });
    const restore = lookup(how, 1000);
    await save(500);
    server.edit('custom_fleets', 'dawn', { name: 'Theirs' });
    await wait(10_000);
    restore();
    expect(data().pendingChanges.map(({ lock }) => lock)).toEqual([undefined, undefined]);
    expect(data().conflicts).toMatchObject([{ id: 'dawn' }]);
    await save(500);
    expect(row()).toMatchObject({ name: 'Theirs', commander: 'Old' });
    await press(work === 'a deletion' ? 'Bring theirs back' : 'Keep mine');
    await save(500);
    expect(data().pendingChanges).toEqual([]);
    expect(row()).toMatchObject({
      name: 'Theirs',
      commander: work === 'a deletion' ? 'Old' : 'Mine',
    });
    expect(row('dusk')?.commander).toBe('Mine');
  });

  it.each(LOOKUPS)('says so and saves on the next try when it %s', async (_, how) => {
    await openMap();
    act(() => void data().updateFleetStats('dawn', { commander: 'Mine' }));
    const restore = lookup(how);
    await save(9000);
    restore();
    expect(page()).toContain('Could not confirm that you are signed in');
    await press('Try again');
    await wait(500);
    expect(data().pendingChanges).toEqual([]);
    expect(row()?.commander).toBe('Mine');
  });
});

describe('coming back to the map while one read gets no answer', () => {
  const TABLES = ['custom_systems', 'custom_fleets', 'custom_factions', 'app_settings'];
  /** Stops the next `times` whole reads of this table. */
  const stall = (table: string, times = Infinity) => {
    server.intercept = (request, answer) =>
      request.table === table && request.method === 'GET' && times-- > 0
        ? new Promise(() => {})
        : answer();
  };
  const comeBack = async (table: string, times?: number) => {
    await openMap();
    await wait(16_000);
    act(() => void data().updateFleetStats('dusk', { commander: 'Mine' }));
    await visit('/');
    stall(table, times);
    await visit('/map');
  };

  it.each(TABLES)('offers to try again and keeps the work (%s)', async (table) => {
    await comeBack(table);
    await wait(31_000);
    expect(data().isLoading).toBe(false);
    expect(page()).toMatch(/Try again/);
    expect(data().pendingChanges).toMatchObject([{ id: 'dusk' }]);
    server.intercept = null;
    await press('Try again');
    await wait(500);
    expect(data()).toMatchObject({ isLoading: false, loadError: null });
    await press('Save');
    await wait(500);
    expect(row('dusk')?.commander).toBe('Mine');
    expect(data().pendingChanges).toEqual([]);
  });

  it('comes back by itself as well, and finds out about a save without an answer', async () => {
    await openMap();
    await wait(16_000);
    act(() => void data().updateFleetStats('dawn', { commander: 'Mine' }));
    const held = holdSave();
    await save();
    held.lose();
    await wait(300);
    await visit('/');
    stall('custom_systems', 1);
    await visit('/map');
    await wait(60_000);
    expect(data()).toMatchObject({ isLoading: false, loadError: null });
    expect(data().pendingChanges).toMatchObject([{ id: 'dawn' }]);
    expect(data().pendingChanges[0].lock).toBeUndefined();
    await save(500);
    expect(row()?.commander).toBe('Mine');
  });

  it('lets a slow map take its time', async () => {
    await openMap();
    await wait(16_000);
    await visit('/');
    server.intercept = (request, answer) =>
      request.table === 'custom_systems'
        ? new Promise((resolve) => setTimeout(() => resolve(answer()), 25_000))
        : answer();
    await visit('/map');
    await wait(26_000);
    expect(data()).toMatchObject({ isLoading: false, loadError: null });
  });
});

describe('a page that is out of date', () => {
  const outdated = () => {
    server.intercept = (request, answer) =>
      request.method === 'GET'
        ? answer()
        : {
            status: 400,
            body: {
              code: 'P0001',
              message: 'This page is out of date. Reload it to change the map.',
            },
          };
  };

  it('says so in words, and keeps the work', async () => {
    await openMap();
    act(() => void data().updateFleetStats('dawn', { commander: 'Mine' }));
    outdated();
    await save(500);
    expect(page()).toMatch(/This page is out of date\. Reload it to change the map\./);
    expect(page()).not.toMatch(/P0001/);
    expect(data().pendingChanges).toMatchObject([{ id: 'dawn', fields: ['commander'] }]);
    expect(fleet()?.commander).toBe('Mine');
    expect(data().canUndo).toBe(true);
  });

  it('says so for a faction too', async () => {
    await openMap();
    outdated();
    let shared: boolean | undefined;
    void useFactionStore
      .getState()
      .updateFaction('clan', { label: 'Mine' })
      .then((done) => (shared = done));
    await wait(500);
    expect(shared).toBe(false);
    expect(useFactionStore.getState().failure).toMatch(/This page is out of date/);
    expect(useFactionStore.getState().getFactionById('clan')?.label).toBe('Clan');
  });
});

it('names both numbers when two people give the same ship another one', async () => {
  const ship = { catalogId: 'valor-cruiser', name: 'Valor-class Cruiser', shipClass: 'Cruiser' };
  Object.assign(server.tables.custom_fleets[0], {
    composition: [{ ...ship, quantity: 10 }],
    ship_count: 10,
  });
  await openMap();
  await wait(15_000);
  const [mine] = fleet()!.composition!;
  act(() => void data().updateFleetStats('dawn', { composition: [{ ...mine, quantity: 13 }] }));
  server.edit('custom_fleets', 'dawn', {
    composition: [{ ...ship, quantity: 20 }],
    ship_count: 20,
  });
  await wait(500);
  expect(page()).toMatch(/13 Valor-class Cruiser instead of 20/);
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
  const undoButton = () => screen.queryByRole('button', { name: 'Undo the last change' });
  const CHECKING = /Checking whether your last save of .* arrived\. You can change it again/;

  /** Makes a change whose save gets no answer, while this tab hears of nothing. */
  const start = async (change: () => void, arrives = true) => {
    await openMap();
    await wait(15_000);
    act(change);
    goOffline(arrives);
    await save(500);
    expect(data().pendingChanges).toMatchObject([{ lock: 'checking' }]);
    expect(page()).toMatch(CHECKING);
  };
  const place = () => void data().addCustomFleet({ ...fleet()!, id: 'new', name: 'New' });
  const CHANGES: Array<[string, () => void]> = [
    ['a fleet', () => void data().updateFleetStats('dawn', { commander: 'Mine' })],
    [
      'a planet',
      () =>
        void data().updatePlanetStats('vhal', 'vhal-1', { description: 'Mine', climate: 'Cold' }),
    ],
    ['the year', () => void data().setCurrentYear(195)],
    ['a deletion', () => void data().removeCustomFleet('dawn')],
  ];

  it.each(CHANGES)('recognises its own change to %s when it comes back', async (_, change) => {
    await openMap();
    act(change);
    loseAnswer();
    await save(1000);
    expect(data().conflicts).toEqual([]);
    expect(data().pendingChanges).toEqual([]);
    expect(data().writeError).toBeNull();
  });

  it.each([...CHANGES, ['something new', place] as [string, () => void]])(
    'finds out by itself that %s was saved',
    async (_, change) => {
      await start(change);
      server.intercept = null;
      await wait(11_000);
      expect(data().pendingChanges).toEqual([]);
      expect(data().conflicts).toEqual([]);
      expect(data().canUndo).toBe(false);
      expect(page()).not.toMatch(CHECKING);
      expect(closeTab()).toBe(false);
    },
  );

  it.each(CHANGES)(
    'finds out by itself that %s was not, and opens it as it was',
    async (_, change) => {
      await start(change, false);
      const [{ lock: _lock, ...before }] = data().pendingChanges;
      expect(undoButton()).toBeNull();
      server.intercept = null;
      await wait(11_000);
      expect(page()).not.toMatch(CHECKING);
      expect(page()).toMatch(/Could not save/);
      expect(data().pendingChanges).toEqual([before]);
      fireEvent.click(undoButton()!);
      expect(data().pendingChanges).toEqual([]);
      expect(data().canUndo).toBe(false);
    },
  );

  it('keeps every step of the change it was not', async () => {
    await start(() => {
      void data().updateFleetStats('dawn', { commander: 'Mine' });
      void data().updateFleetStats('dawn', { shipCount: 40 });
    }, false);
    server.intercept = null;
    await wait(11_000);
    act(() => undo());
    expect(fleet()).toMatchObject({ commander: 'Mine', shipCount: 12 });
    act(() => undo());
    expect(fleet()).toMatchObject({ commander: 'Old', shipCount: 12 });
  });

  it('does not wait for the next look when Save is pressed', async () => {
    await start(CHANGES[0][1]);
    server.intercept = null;
    await wait(200);
    expect(data().pendingChanges).toHaveLength(1);
    await save(500);
    expect(data().pendingChanges).toEqual([]);
  });

  it('changes nothing until it is known, and then what others did is there too', async () => {
    await start(() => void data().updateFleetStats('dawn', { shipCount: 89 }));
    act(() => {
      void data().updateFleetStats('dawn', { shipCount: 12 });
      undo();
      undoDeletion({ kind: 'fleet', id: 'dawn' });
      data().revertChange('fleet', 'dawn');
      data().discardAllChanges();
      remove({ kind: 'fleet', fleet: fleet()! });
    });
    expect(message()).toMatch(CHECKING);
    expect(fleet()?.shipCount).toBe(89);
    expect(data().pendingChanges).toHaveLength(1);
    server.edit('custom_fleets', 'dawn', { name: 'Ben renamed' });
    server.intercept = null;
    await wait(11_000);
    expect(data().conflicts).toEqual([]);
    expect(data().pendingChanges).toEqual([]);
    expect(fleet()).toMatchObject({ name: 'Ben renamed', shipCount: 89 });
    // Now it can be changed, and nobody has to be asked about it.
    act(() => void data().updateFleetStats('dawn', { shipCount: 12 }));
    await save(500);
    expect(data().pendingChanges).toEqual([]);
    expect(row()).toMatchObject({ name: 'Ben renamed', ship_count: 12 });
  });

  it('looks once at a time and not for long, and saves everything else meanwhile', async () => {
    await start(CHANGES[0][1]);
    let looking = 0;
    let most = 0;
    let looks = 0;
    server.intercept = (request, answer) => {
      if (request.method !== 'GET' || request.params.get('id') !== 'eq.dawn') return answer();
      looks++;
      most = Math.max(most, ++looking);
      // It never answers. The test ends it when the look has to be over.
      setTimeout(() => looking--, 10_100);
      return new Promise(() => {});
    };
    await wait(20_000);
    act(() => void data().updateFleetStats('dusk', { commander: 'First' }));
    act(() => undo());
    act(() => void data().updateFleetStats('dusk', { commander: 'Second' }));
    await save(500);
    expect(row('dusk')?.commander).toBe('Second');
    act(() => void data().updateFleetStats('dusk', { commander: 'Third' }));
    act(() => data().discardAllChanges());
    expect(fleet('dusk')?.commander).toBe('Second');
    await wait(60_000);
    expect(looks).toBeGreaterThan(4);
    expect(most).toBeLessThanOrEqual(1);
    expect(data().pendingChanges).toMatchObject([{ id: 'dawn', lock: 'checking' }]);
    server.intercept = null;
    await wait(16_000);
    expect(data().pendingChanges).toEqual([]);
  });

  it('says what stays when the rest is discarded', async () => {
    await start(CHANGES[0][1]);
    act(() => void data().updateFleetStats('dusk', { commander: 'Mine' }));
    await press('Discard');
    expect(page()).toMatch(/Discard 1 change\?/);
    expect(page()).toMatch(/Dawn stays as it is, because it is not known yet/);
    // It is known by the time the answer comes, and it stays all the same.
    server.tables.custom_fleets[0].commander = 'Old';
    server.tables.custom_fleets[0].updated_at = data().fleets[0].stored?.updatedAt;
    server.intercept = null;
    await wait(11_000);
    expect(data().pendingChanges.map((c) => c.lock)).toEqual([undefined, undefined]);
    act(() => useGalaxyUIStore.getState().question!.onConfirm());
    expect(data().pendingChanges).toMatchObject([{ id: 'dawn', fields: ['commander'] }]);
    expect(fleet('dusk')?.commander).toBe('Old');
  });

  it('still asks when someone else changed it after that', async () => {
    await openMap();
    act(() => void data().updateFleetStats('dawn', { commander: 'Mine' }));
    server.intercept = (request) => {
      if (request.method === 'GET') throw new TypeError('Failed to fetch');
      server.intercept = null;
      server.edit('custom_fleets', 'dawn', { commander: 'Theirs' });
      throw new TypeError('Failed to fetch');
    };
    await save(1000);
    expect(data().conflicts).toHaveLength(1);
    expect(data().pendingChanges).toHaveLength(1);
  });

  it('opening the map again tells as well', async () => {
    await start(() => void data().updateFleetStats('dawn', { name: 'Dawn Two' }));
    await visit('/');
    server.intercept = null;
    await visit('/map');
    await wait(500);
    expect(data().pendingChanges).toEqual([]);
    expect(fleet()?.name).toBe('Dawn Two');
  });

  // Nothing tells these two apart for certain, so the person who placed it is asked.
  it.each([
    ['was deleted since', true, 'Leave it out', 2],
    ['never arrived', false, 'Place it again', 3],
  ])('asks before it sends something new again that %s', async (_, arrives, answer, left) => {
    await start(place, arrives);
    if (arrives) server.remove('custom_fleets', 'new');
    server.intercept = null;
    await save(500);
    expect(page()).toContain('New may have been saved already');
    expect(server.tables.custom_fleets).toHaveLength(2);
    await press(answer);
    await save(500);
    expect(server.tables.custom_fleets).toHaveLength(left);
    expect(data().fleets).toHaveLength(left);
    expect(data().conflicts).toEqual([]);
    expect(data().pendingChanges).toEqual([]);
  });

  it('takes over what someone changed on a new fleet since', async () => {
    await start(place);
    server.edit('custom_fleets', 'new', { name: 'Theirs' });
    server.intercept = null;
    await wait(11_000);
    expect(data().pendingChanges).toEqual([]);
    expect(data().conflicts).toEqual([]);
    expect(fleet('new')?.name).toBe('Theirs');
  });

  describe('and it only arrives after someone looked for it', () => {
    const ships = (shipCount: number) => void data().updateFleetStats('dawn', { shipCount });
    /** The save is on its way for so long that a look finds the old version, and it opens again. */
    const startLate = async (change: () => void) => {
      await openMap();
      await wait(15_000);
      act(change);
      const held = holdSave();
      await save();
      held.lose();
      await wait(6000);
      expect(data().pendingChanges).toHaveLength(1);
      expect(data().pendingChanges[0].lock).toBeUndefined();
      return held;
    };

    it.each(CHANGES)('%s that was left alone is simply saved', async (_, change) => {
      const held = await startLate(change);
      held.arrive();
      await wait(500);
      expect(data().pendingChanges).toEqual([]);
      expect(data().conflicts).toEqual([]);
      expect(data().canUndo).toBe(false);
    });

    it('a correction made too early is refused, not silently replaced later', async () => {
      await openMap();
      await wait(15_000);
      act(() => ships(89));
      const held = holdSave();
      await save();
      held.lose();
      await wait(100);
      act(() => ships(12));
      expect(message()).toMatch(/last save of Dawn arrived/);
      expect(fleet()?.shipCount).toBe(89);
      expect(closeTab()).toBe(true);
      await wait(6000);
      act(() => ships(40));
      held.arrive();
      await wait(500);
      expect(fleet()?.shipCount).toBe(40);
      expect(data().conflicts).toMatchObject([{ id: 'dawn' }]);
    });

    it('it shows up even if it was undone', async () => {
      const held = await startLate(() => ships(89));
      act(() => undo());
      expect(fleet()?.shipCount).toBe(12);
      held.arrive();
      await wait(500);
      expect(fleet()?.shipCount).toBe(89);
      expect(row()?.ship_count).toBe(89);
      expect(data().pendingChanges).toEqual([]);
    });

    it.each([
      ['Keep mine', 42],
      ['Use theirs', 89],
    ])('it is a question if something else was chosen since (%s)', async (answer, left) => {
      const held = await startLate(() => ships(89));
      act(() => ships(42));
      held.arrive();
      await wait(500);
      expect(fleet()?.shipCount).toBe(42);
      expect(data().conflicts).toMatchObject([{ id: 'dawn', deleted: false }]);
      expect(page()).toMatch(/42 .* instead of 89/);
      await press(answer);
      await save(500);
      expect(row()?.ship_count).toBe(left);
      expect(fleet()?.shipCount).toBe(left);
      expect(data().pendingChanges).toEqual([]);
    });

    it.each([true, false])(
      'it never replaces what was saved since (chosen anew: %s)',
      async (anew) => {
        const held = await startLate(() => ships(89));
        if (anew) act(() => ships(42));
        await save(500);
        expect(data().pendingChanges).toEqual([]);
        const saved = structuredClone(row());
        held.arrive();
        await wait(500);
        expect(row()).toEqual(saved);
        expect(fleet()?.shipCount).toBe(anew ? 42 : 89);
      },
    );

    it('a deletion that was taken back still happens, in sight', async () => {
      const held = await startLate(() => void data().removeCustomFleet('dawn'));
      act(() => undo());
      expect(fleet()).toBeDefined();
      held.arrive();
      await wait(500);
      expect(fleet()).toBeUndefined();
    });

    it('a deletion does not take what was saved since', async () => {
      const held = await startLate(() => void data().removeCustomFleet('dawn'));
      act(() => undo());
      act(() => ships(42));
      await save(500);
      held.arrive();
      await wait(500);
      expect(fleet()?.shipCount).toBe(42);
      expect(row()?.ship_count).toBe(42);
    });

    it.each([
      ['Place it again', 'left alone', 1],
      ['Leave it out', 'left out', 1],
    ])('something new shows up once, also if it was %s', async (answer, _, times) => {
      const held = await startLate(place);
      await press(answer);
      held.arrive();
      await wait(500);
      expect(server.tables.custom_fleets.filter((f) => f.id === 'new')).toHaveLength(times);
      expect(fleet('new')).toBeDefined();
      expect(data().pendingChanges).toEqual([]);
      expect(data().conflicts).toEqual([]);
    });

    it('something new that was changed since is a question', async () => {
      const held = await startLate(place);
      await press('Place it again');
      act(() => void data().updateFleetStats('new', { commander: 'Later' }));
      held.arrive();
      await wait(500);
      expect(data().conflicts).toMatchObject([{ id: 'new', deleted: false }]);
      expect(fleet('new')?.commander).toBe('Later');
      await press('Keep mine');
      await save(500);
      expect(row('new')?.commander).toBe('Later');
      expect(server.tables.custom_fleets).toHaveLength(3);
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
        await wait(100);
        held.lose();
        await wait(6000);
        return shared;
      };
      const held = holdSave();
      expect(await share('New')).toBe(false);
      // Only now does it arrive.
      held.arrive();
      server.edit('custom_factions', id, theirs);
      await wait(1000);
      expect(await share(label)).toBe(works);
      expect(server.tables.custom_factions[1]).toMatchObject(result);
      const shown = useFactionStore.getState().getFactionById(id);
      expect(shown).toMatchObject({ label: result.label, barColor: result.bar_color });
    },
  );

  describe('about a faction', () => {
    const clan = () => useFactionStore.getState().getFactionById('clan');
    const stored = () => server.tables.custom_factions.find((f) => f.id === 'clan');
    const openForm = async () => {
      await openMap();
      act(() => useGalaxyUIStore.getState().setFactionForms({ open: 'clan' }));
      render(<FactionManager />);
      return screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' });
    };

    it.each([true, false])(
      'nobody can change it again until it is known whether that arrived (%s)',
      async (arrives) => {
        const field = await openForm();
        fireEvent.change(field, { target: { value: 'Mine' } });
        await press('Update faction');
        goOffline(arrives);
        await press('Share it');
        await wait(8000);
        expect(page()).toMatch(/Checking whether your last save of Mine arrived/);
        expect(field.closest('fieldset')?.disabled).toBe(true);
        let shared: boolean | undefined;
        const { updateFaction, removeFaction } = useFactionStore.getState();
        void updateFaction('clan', { label: 'Second' }).then((done) => (shared = done));
        void removeFaction('clan');
        await wait(1000);
        expect(shared).toBe(false);
        server.intercept = null;
        await wait(6000);
        expect(page()).not.toMatch(/Checking whether/);
        expect(stored()?.label).toBe(arrives ? 'Mine' : 'Clan');
        expect(clan()?.label).toBe(arrives ? 'Mine' : 'Clan');
        if (arrives) return;
        expect(field.value).toBe('Mine');
        expect(page()).toMatch(/Could not share this/);
        await press('Try again');
        expect(stored()?.label).toBe('Mine');
      },
    );

    it.each([true, false])(
      'finds out what became of deleting it (arrived: %s)',
      async (arrives) => {
        server.tables.custom_fleets[0].faction = 'clan';
        await openMap();
        server.rpc = () => {
          if (arrives) {
            server.tables.custom_factions = [];
            Object.assign(row()!, { faction: 'neutral', updated_at: server.stamp() });
          }
          throw new TypeError('Failed to fetch');
        };
        let done: boolean | undefined;
        void useFactionStore
          .getState()
          .removeFaction('clan')
          .then((result) => (done = result));
        await wait(1000);
        server.rpc = null;
        expect(done).toBe(arrives);
        expect(clan() === undefined).toBe(arrives);
        expect(fleet()?.faction).toBe(arrives ? 'neutral' : 'clan');
      },
    );

    it('waits for planets and fleets of it that are being checked', async () => {
      await start(() => void data().updateFleetStats('dawn', { faction: 'clan' }));
      let done: boolean | undefined;
      void useFactionStore
        .getState()
        .removeFaction('clan')
        .then((result) => (done = result));
      await wait(100);
      expect(done).toBe(false);
      expect(clan()).toBeDefined();
    });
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

describe('a burst of incomplete live messages', () => {
  async function listen() {
    await openMap();
    await wait(15_000);
    expect(server.channels().some((channel) => channel.listening)).toBe(true);
    server.requests = [];
    // A complete message takes the immediate turn. The next messages are handled together.
    server.tell('custom_systems', 'UPDATE', server.tables.custom_systems[0]);
    vi.spyOn(server, 'told').mockImplementation(
      ({ composition: _, planets: _planets, ...row }) => row,
    );
  }

  it('reads only the changed fleets in bounded groups, even with slow replies', async () => {
    const ids = Array.from({ length: 100 }, (_, i) => `fixture-${i}`);
    server.tables.custom_fleets.push(...ids.map((id) => FLEET(id, id)));
    await listen();
    server.intercept = async (_, answer) => {
      const result = answer();
      await new Promise((resolve) => setTimeout(resolve, 250));
      return result;
    };
    for (const id of ids.slice().reverse()) server.edit('custom_fleets', id, { commander: id });
    await wait(150);
    expect(server.requests).toHaveLength(2);
    expect(
      server.requests
        .flatMap(({ method, table, params }) => {
          expect([method, table]).toEqual(['GET', 'custom_fleets']);
          expect(params.get('id')).toMatch(/^in\.\(/);
          return params.get('id')!.slice(4, -1).split(',');
        })
        .sort(),
    ).toEqual(ids.slice().sort());
    await wait(250);
    for (const id of ids) expect(fleet(id)?.commander).toBe(id);
    expect(server.requests).toHaveLength(2);
  });

  const fleetReads = () =>
    server.requests.filter((r) => r.table === 'custom_fleets').map((r) => r.params.get('id')!);
  const fixtures = (count: number) => {
    const ids = Array.from({ length: count }, (_, i) => `fixture-${i}`);
    server.tables.custom_fleets.push(...ids.map((id) => FLEET(id, id)));
    return ids;
  };
  const editAll = (ids: string[], commander = 'Remote') => {
    for (const id of ids) server.edit('custom_fleets', id, { commander });
  };
  const behind = (ids: string[], commander = 'Remote') =>
    ids.filter((id) => fleet(id)?.commander !== commander);
  const lose = () => {
    throw new TypeError('Failed to fetch');
  };
  const refuse = (): Answer => ({ status: 500, body: { code: 'XX000', message: 'No' } });
  const silent = () => new Promise<Answer>(() => {});
  const refuseLate = () =>
    new Promise<Answer>((resolve) => setTimeout(() => resolve(refuse()), 9000));

  it('keeps local work when a dropped request is made up for', async () => {
    await listen();
    act(() => data().updateFleetStats('dawn', { commander: 'Local' }));
    server.intercept = () => {
      server.intercept = null;
      return lose();
    };
    editAll(['dawn', 'dusk']);
    await wait(150);
    expect(fleet('dusk')?.commander).toBe('Remote');
    expect(fleet()?.commander).toBe('Local');
    expect(data().conflicts).toMatchObject([{ id: 'dawn', deleted: false }]);
    expect(data().loadError).toBeNull();
    expect(fleetReads()).toEqual(['in.(dawn,dusk)', 'in.(dawn)', 'in.(dusk)']);
  });

  it.each([
    ['gets lost', lose, 150],
    ['fails', refuse, 150],
    ['is very slow', refuseLate, 1150],
    ['gets no answer', silent, 1150],
  ])('shows everything soon when a request %s', async (_, fault, soon) => {
    const ids = fixtures(50);
    await listen();
    server.intercept = () => {
      server.intercept = null;
      return fault();
    };
    editAll(ids);
    await wait(soon);
    expect(behind(ids)).toEqual([]);
    expect(fleetReads()).toHaveLength(9);
    await wait(20_000);
    expect(fleetReads()).toHaveLength(9);
    expect(data().loadError).toBeNull();
  });

  it('lets the first message, which is read alone, and the others not wait for each other', async () => {
    const ids = fixtures(51);
    await listen();
    await wait(1000);
    let asked = 0;
    server.intercept = (_, go) => (++asked <= 2 ? silent() : go());
    editAll(ids);
    await wait(50);
    expect(fleetReads()).toEqual(['eq.fixture-0']);
    await wait(1200);
    expect(behind(ids)).toEqual(['fixture-0']);
    expect(fleetReads()).toHaveLength(1 + 1 + 8);
  });

  it('takes no empty answer for a deletion when smaller requests follow a lost one', async () => {
    const ids = fixtures(9);
    await listen();
    server.intercept = () => {
      server.intercept = null;
      return lose();
    };
    editAll(ids);
    server.tables.profiles[0].role = 'user';
    await wait(300);
    expect(data().fleets).toHaveLength(11);
    server.tables.profiles[0].role = 'admin';
    server.tables.custom_fleets = server.tables.custom_fleets.filter((f) => f.id !== 'fixture-3');
    await wait(1500);
    expect(fleet('fixture-3')).toBeUndefined();
    expect(data().fleets).toHaveLength(10);
    expect(behind(ids)).toEqual(['fixture-3']);
    expect(data().loadError).toBeNull();
  });

  it('lets one row that the server fails on hold up no other', async () => {
    const ids = fixtures(50);
    await listen();
    server.intercept = ({ params }, go) =>
      /fixture-7[,)]|fixture-7$/.test(params.get('id') ?? '') ? refuse() : go();
    editAll(ids);
    await wait(150);
    expect(behind(ids)).toEqual(['fixture-7']);
    expect(fleetReads()).toHaveLength(1 + 8 + 7);
    await wait(20_000);
    expect(data().loadError).not.toBeNull();
  });

  it('leaves a row that cannot be read to itself', async () => {
    const ids = fixtures(50);
    await listen();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    editAll(ids);
    server.tables.custom_fleets.find((f) => f.id === 'fixture-7')!.position_x = null;
    await wait(150);
    expect(behind(ids)).toEqual(['fixture-7']);
    expect(fleetReads()).toHaveLength(2);
    server.tables.custom_fleets.find((f) => f.id === 'fixture-7')!.position_x = 3;
    await wait(1100);
    expect(behind(ids)).toEqual([]);
  });

  it('asks a server that is down seldom, and for all of them once it is back', async () => {
    const ids = fixtures(50);
    await listen();
    server.intercept = lose;
    editAll(ids);
    await wait(20_000);
    expect(behind(ids)).toHaveLength(50);
    // By themselves they would have been 500.
    expect(fleetReads().length).toBeLessThan(40);
    expect(data().loadError).toBeNull();
    server.intercept = null;
    await wait(15_000);
    expect(behind(ids)).toEqual([]);
    expect(data().loadError).toBeNull();
  });

  it('waits for answers that all take long, and says so when none come at all', async () => {
    const ids = fixtures(50);
    await listen();
    server.intercept = async (_, go) => {
      const answer = go();
      await new Promise((resolve) => setTimeout(resolve, 8000));
      return answer;
    };
    editAll(ids);
    await wait(8150);
    expect(behind(ids)).toEqual([]);
    expect(fleetReads()).toHaveLength(10);
    server.intercept = lose;
    editAll(ids, 'Later');
    await wait(60_000);
    expect(data().loadError).not.toBeNull();
    expect(behind(ids, 'Remote')).toEqual([]);
  });

  it('does not stay behind when nothing was answered for a while', async () => {
    const ids = fixtures(50);
    await listen();
    server.intercept = silent;
    editAll(ids);
    await wait(5000);
    expect(fleetReads()).toHaveLength(1 + 8 + 1);
    server.intercept = null;
    await wait(16_000);
    expect(behind(ids)).toHaveLength(50);
    await wait(1500);
    expect(behind(ids)).toEqual([]);
    expect(data().loadError).toBeNull();
  });

  it('takes no late answer over a newer message, a deletion or work of its own', async () => {
    const ids = fixtures(4);
    const [whole, cut, gone, mine] = ids;
    await listen();
    const answers: Array<() => void> = [];
    server.intercept = (_, go) => {
      const answer = go();
      return new Promise((resolve) => answers.push(() => resolve(answer)));
    };
    editAll(ids, 'First');
    await wait(1200);
    // One for all of them, and then two for two each.
    expect(answers).toHaveLength(3);
    server.intercept = null;
    act(() => data().updateFleetStats(mine, { commander: 'Mine' }));
    editAll([cut, mine], 'Second');
    server.remove('custom_fleets', gone);
    vi.mocked(server.told).mockRestore();
    editAll([whole], 'Second');
    await wait(150);
    expect(fleet(whole)?.commander).toBe('Second');
    for (const answer of answers.reverse()) answer();
    await wait();
    expect(fleet(whole)?.commander).toBe('Second');
    expect(fleet(cut)?.commander).toBe('Second');
    expect(fleet(gone)).toBeUndefined();
    expect(fleet(mine)?.commander).toBe('Mine');
    expect(data().conflicts).toMatchObject([{ id: mine, deleted: false }]);
    act(() => data().resolveConflict(data().conflicts[0], 'remote'));
    expect(fleet(mine)?.commander).toBe('Second');
  });

  it('drops deleted and superseded results and repeats only the row asked for again', async () => {
    server.tables.custom_fleets.push(FLEET('third', 'Third'));
    await listen();
    let finish = () => {};
    server.intercept = (_, answer) => {
      server.intercept = null;
      const result = answer();
      return new Promise((resolve) => (finish = () => resolve(result)));
    };
    for (const id of ['dawn', 'dusk', 'third'])
      server.edit('custom_fleets', id, { commander: 'First' });
    await wait(150);
    server.remove('custom_fleets', 'dawn');
    server.edit('custom_fleets', 'dusk', { commander: 'Second' });
    server.edit('custom_fleets', 'dusk', { commander: 'Last' });
    vi.mocked(server.told).mockRestore();
    server.edit('custom_fleets', 'third', { commander: 'Complete' });
    await wait(150);
    finish();
    await wait();
    expect(fleet()).toBeUndefined();
    expect(fleet('dusk')?.commander).toBe('Last');
    expect(fleet('third')?.commander).toBe('Complete');
    expect(server.requests.map((r) => r.params.get('id'))).toEqual([
      'in.(dawn,dusk,third)',
      'eq.dusk',
    ]);
  });

  it('checks access before believing an empty batch and recovers when access returns', async () => {
    await listen();
    for (const id of ['dawn', 'dusk']) server.edit('custom_fleets', id, { commander: 'Remote' });
    server.tables.profiles[0].role = 'user';
    await wait();
    expect(
      server.requests.filter((r) => r.table === 'custom_fleets').map((r) => r.params.get('id')),
    ).toEqual(['in.(dawn,dusk)', 'eq.dawn', 'eq.dusk']);
    expect(server.requests.filter((r) => r.table === 'profiles')).toHaveLength(2);
    expect(data().fleets).toHaveLength(2);
    server.tables.profiles[0].role = 'admin';
    await wait(1500);
    expect(data().fleets.map((f) => f.commander)).toEqual(['Remote', 'Remote']);
    expect(data().loadError).toBeNull();
  });

  it('confirms only the missing row and skips a read cancelled in the same turn', async () => {
    server.tables.custom_fleets.push(FLEET('third', 'Third'));
    await listen();
    for (const id of ['dawn', 'dusk', 'third'])
      server.edit('custom_fleets', id, { commander: 'Remote' });
    // The delete for the first fleet never arrives. The last fleet is deleted before dispatch.
    server.tables.custom_fleets.shift();
    server.remove('custom_fleets', 'third');
    await wait();
    expect(data().fleets).toMatchObject([{ id: 'dusk', commander: 'Remote' }]);
    expect(
      server.requests.filter((r) => r.params.get('id')?.startsWith('eq.')).map((r) => r.table),
    ).toEqual(['custom_fleets', 'profiles']);
    expect(server.requests[0].params.get('id')).toBe('in.(dawn,dusk)');
    expect(server.requests.some((r) => r.params.get('id') === 'eq.dawn')).toBe(true);
  });

  it('separates systems from fleets and leaves long or quoted IDs to single reads', async () => {
    const unusual = ['a,b', 'f'.repeat(100)];
    server.tables.custom_fleets.push(...unusual.map((id) => FLEET(id, id)));
    server.tables.custom_systems.push(SYSTEM('dawn', 'Other'));
    await listen();
    for (const id of ['dawn', 'dusk', ...unusual])
      server.edit('custom_fleets', id, { commander: 'Remote' });
    for (const id of ['dawn', 'vhal']) server.edit('custom_systems', id, { marker_size: 4 });
    await wait();
    expect(server.requests.map((r) => [r.table, r.params.get('id')])).toEqual(
      expect.arrayContaining([
        ['custom_systems', 'in.(dawn,vhal)'],
        ['custom_fleets', 'in.(dawn,dusk)'],
        ...unusual.map((id) => ['custom_fleets', `eq.${id}`]),
      ]),
    );
    expect(server.requests).toHaveLength(4);
    expect(system('dawn')?.markerSize).toBe(4);
    expect(fleet()?.commander).toBe('Remote');
  });
});

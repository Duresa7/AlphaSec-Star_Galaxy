import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate, type NavigateFunction } from 'react-router';
import * as THREE from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Fleet, MapLook } from '../src/types';

/*
 * Whose work is it? The real sign-in, page guard and map page, with only the database and the 3D
 * scene stood in for.
 */

const db = vi.hoisted(() => {
  const channel = { on: () => channel, subscribe: () => channel };
  return {
    channel,
    auth: new Set<(event: string, session: unknown) => void>(),
    roles: {} as Record<string, string>,
    /** Holds back the answer to who someone is. */
    profile: null as null | Promise<void>,
    signOut: vi.fn(async () => ({ error: null })),
    fleets: [] as unknown[],
    saveFleet: vi.fn(),
    audit: vi.fn(async () => {}),
  };
});
vi.mock('@/lib/supabase', () => ({
  supabaseConfigured: true,
  supabase: {
    auth: {
      onAuthStateChange: (callback: (event: string, session: unknown) => void) => {
        db.auth.add(callback);
        return { data: { subscription: { unsubscribe: () => db.auth.delete(callback) } } };
      },
      getSession: () => new Promise(() => {}),
      signOut: db.signOut,
    },
    from: () => ({
      select: () => ({
        eq: (_: string, id: string) => ({
          maybeSingle: async () => {
            await db.profile;
            return { data: { id, email: `${id}@example.test`, role: db.roles[id] }, error: null };
          },
        }),
      }),
    }),
    channel: () => db.channel,
    removeChannel: async () => {},
  },
}));
vi.mock('@/data/supabaseStorage', async (original) => ({
  ...(await original<object>()),
  loadFactions: async () => [],
  loadCustomSystems: async () => [],
  loadCustomFleets: async () => db.fleets,
  loadSetting: async () => 180,
  getAuthenticatedUserId: async () => 'ada',
  saveFleet: db.saveFleet,
  logAction: db.audit,
}));
vi.mock('../src/components/map/scene/MapScene', () => ({
  MapScene: () => <div className="map-surface" tabIndex={0} />,
}));
vi.mock('../src/components/map/builders/Stage', () => ({
  FleetStage: () => null,
  PlanetStage: () => null,
}));
vi.mock('../src/components/map/builders/ShipPreview', () => ({
  ShipPreview: () => null,
  LivePreviews: ({ children }: { children: unknown }) => children,
}));

import { GalaxyRoute } from '../src/components/auth/GalaxyRoute';
import {
  newFleetDraft,
  newPlanetDraft,
  outfitFleet,
  startPlacing,
} from '../src/components/map/core/actions';
import { choose } from '../src/components/map/core/selection';
import { NewsProfileMenu } from '../src/components/news/NewsProfileMenu';
import { AuthProvider } from '../src/contexts/AuthContext';
import { MapPage } from '../src/pages/MapPage';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';
import { useGalaxySelectionStore } from '../src/store/galaxySelectionStore';
import { useGalaxyUIStore } from '../src/store/galaxyUIStore';

// Loaded once up front, so that no test waits for a download.
import '../src/components/map/builders/Builder';
import '../src/components/map/classic/Classic';
import '../src/components/map/console/Console';
import '../src/components/map/modern/Modern';

const data = () => useGalaxyDataStore.getState();
const ui = () => useGalaxyUIStore.getState();
const fleet = (id: string, name: string): Fleet => ({
  id,
  name,
  faction: 'neutral',
  position: new THREE.Vector3(5, 0, 5),
  shipCount: 12,
  modelType: 'valor',
  isCustom: true,
  stored: { createdBy: 'someone', updatedAt: '2026-12-30T10:00:00.000001', composition: [] },
});

let go: NavigateFunction;
function Site() {
  go = useNavigate();
  return (
    <Routes>
      <Route path="/" element={<NewsProfileMenu />} />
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
const settle = (ms = 30) =>
  act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))));
const tell = async (event: string, id: string | null) => {
  act(() =>
    db.auth.forEach((hear) =>
      hear(event, id && { user: { id, email: `${id}@example.test` }, access_token: 'x' }),
    ),
  );
  await settle();
};
const visit = async (path: string) => {
  act(() => void go(path));
  await settle(60);
};
const becomes = async (id: string, role: string) => {
  db.roles[id] = role;
  await tell('USER_UPDATED', id);
};

async function openMap(look: MapLook = 'modern') {
  ui().setLook(look);
  render(
    <MemoryRouter initialEntries={['/map']}>
      <AuthProvider>
        <Site />
      </AuthProvider>
    </MemoryRouter>,
  );
  await tell('SIGNED_IN', 'ada');
  await waitFor(() => expect(document.querySelector('.map-look')).not.toBeNull());
  await settle();
}

/** Some of everything an admin can leave unfinished. */
function leaveWork() {
  act(() => {
    data().updateFleetStats('f1', { commander: 'Unsaved' });
    ui().setDrafts({
      kind: 'fleet',
      planet: { ...newPlanetDraft(), name: 'Secret Planet' },
      fleet: { ...newFleetDraft(), name: 'Secret Fleet' },
    });
    ui().setFactionForms({
      open: 'new',
      edited: { new: { edits: { label: 'Secret Clan' }, seen: { label: '' } } },
    });
    outfitFleet(data().fleets.find((f) => f.id === 'f2')!);
    const { builder } = ui();
    if (builder?.kind === 'fleet') {
      ui().setBuilder({ ...builder, draft: { ...builder.draft, commander: 'Half typed' } });
    }
    ui().setSearchQuery('secret');
  });
}
const work = () => {
  const { drafts, factionForms, builder, placement } = ui();
  return {
    planet: drafts.planet?.name ?? null,
    fleet: drafts.fleet?.name ?? null,
    forms: Object.keys(factionForms.edited),
    builder: builder?.draft.name ?? null,
    placing: placement !== null,
    changes: data().pendingChanges.length,
    canUndo: data().canUndo,
  };
};
const NOTHING = {
  planet: null,
  fleet: null,
  forms: [],
  builder: null,
  placing: false,
  changes: 0,
  canUndo: false,
};
const EVERYTHING = {
  planet: 'Secret Planet',
  fleet: 'Secret Fleet',
  forms: ['new'],
  builder: 'Dusk',
  placing: false,
  changes: 1,
  canUndo: true,
};
const signOutByMenu = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Profile menu' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
  await settle();
};

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  // The tour has been seen before.
  vi.stubGlobal('localStorage', { getItem: () => 'true', setItem: () => {} });
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn() as never;
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
});
beforeEach(async () => {
  vi.clearAllMocks();
  db.roles = { ada: 'admin', ben: 'bossman', vic: 'galaxy_user' };
  db.profile = null;
  db.fleets = [fleet('f1', 'Dawn'), fleet('f2', 'Dusk')];
  await data().discardAllChanges();
  useGalaxyUIStore.setState(useGalaxyUIStore.getInitialState(), true);
  useGalaxySelectionStore.getState().setSelectedSystem(null);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('unsaved work and who it belongs to', () => {
  it.each(['vic', 'ben'])('is gone when someone else (%s) signs in', async (next) => {
    await openMap();
    leaveWork();
    await visit('/');
    expect(work()).toEqual(EVERYTHING);
    await tell('SIGNED_OUT', null);
    await tell('SIGNED_IN', next);
    expect(work()).toEqual(NOTHING);
    expect(ui().searchQuery).toBe('');
    await visit('/map');
    expect(work()).toEqual(NOTHING);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(data().fleets.find((f) => f.id === 'f1')?.commander).toBeUndefined();
  });

  it('is gone when someone else takes over in the middle of the map', async () => {
    await openMap();
    leaveWork();
    act(() => choose({ kind: 'fleet', id: 'f1' }, false));
    await tell('SIGNED_IN', 'ben');
    expect(work()).toEqual(NOTHING);
    expect(useGalaxySelectionStore.getState().selectedFleetId).toBeNull();
  });

  it('is kept through an expired session, a refresh and signing in again', async () => {
    await openMap();
    leaveWork();
    await tell('TOKEN_REFRESHED', 'ada');
    expect(work()).toEqual(EVERYTHING);
    await tell('SIGNED_OUT', null);
    expect(work()).toEqual(EVERYTHING);
    await tell('SIGNED_IN', 'ada');
    await visit('/map');
    expect(work()).toEqual(EVERYTHING);
    expect(screen.getByRole('dialog', { name: 'Fit out Dusk' })).toBeDefined();
  });

  it('is asked about before signing out on another page', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await openMap();
    leaveWork();
    await visit('/');
    await signOutByMenu();
    expect(confirm).toHaveBeenCalledOnce();
    expect(confirm.mock.calls[0][0]).toMatch(/1 change on the map.*Secret Planet.*Secret Clan/s);
    expect(db.signOut).not.toHaveBeenCalled();
    expect(work()).toEqual(EVERYTHING);
    confirm.mockReturnValue(true);
    await signOutByMenu();
    expect(db.signOut).toHaveBeenCalledOnce();
    expect(work()).toEqual(NOTHING);
    // The same person starts afresh too, because they said that it may go.
    await tell('SIGNED_OUT', null);
    await tell('SIGNED_IN', 'ada');
    expect(work()).toEqual(NOTHING);
  });

  it('does not hold up signing out when there is none', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    await openMap();
    await visit('/');
    await signOutByMenu();
    expect(confirm).not.toHaveBeenCalled();
    expect(db.signOut).toHaveBeenCalledOnce();
  });

  it('stops being saved once its owner has left', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    // More than are sent side by side.
    db.fleets = Array.from({ length: 10 }, (_, n) => fleet(`f${n}`, `F ${n}`));
    let answer = () => {};
    db.saveFleet.mockImplementation(
      (item: Fleet) => new Promise((resolve) => (answer = () => resolve(item))),
    );
    await openMap();
    act(() => {
      for (const { id } of data().fleets) data().updateFleetStats(id, { commander: 'Mine' });
      void data().saveAllChanges();
    });
    await settle();
    const sent = db.saveFleet.mock.calls.length;
    expect(sent).toBeLessThan(10);
    await visit('/');
    await signOutByMenu();
    expect(work()).toEqual(NOTHING);
    act(() => answer());
    await settle();
    expect(db.saveFleet).toHaveBeenCalledTimes(sent);
    expect(data()).toMatchObject({ isWriting: false, writeError: null, conflicts: [] });
    expect(work()).toEqual(NOTHING);
  });
});

describe.each(['classic', 'modern', 'console'] as const)(
  '%s, for someone who may not edit',
  (look) => {
    const editing = () =>
      [
        ...screen.queryAllByRole('dialog'),
        ...screen.queryAllByRole('textbox').filter((e) => !e.closest('[cmdk-root], [role=search]')),
        ...screen.queryAllByRole('button', {
          name: /^(Add a planet or fleet|Create Planet|Create Fleet|Create here|Set it down here|Move here|Move|Delete|Undo|Save|Share it|Add faction|New faction|Build|Throw away|Start over|Manage.*)$/,
        }),
      ].map((e) => e.getAttribute('aria-label') ?? e.textContent);

    it('never lends out the rights of whoever was there before', async () => {
      await openMap(look);
      let arrive = () => {};
      db.profile = new Promise((resolve) => (arrive = resolve));
      await tell('SIGNED_IN', 'vic');
      expect(editing()).toEqual([]);
      arrive();
      await settle(60);
      expect(document.querySelector('.map-look')).not.toBeNull();
      expect(editing()).toEqual([]);
    });

    it.each([
      ['an open builder', () => leaveWork()],
      [
        'something being placed',
        () =>
          act(() => startPlacing({ kind: 'planet', draft: { ...newPlanetDraft(), name: 'Mid' } })),
      ],
      [
        'an open question',
        () =>
          act(() =>
            ui().setQuestion({ title: 'Sure?', body: '', confirm: 'Delete', onConfirm: vi.fn() }),
          ),
      ],
      [
        'an undo in a message',
        () => {
          act(() => {
            void data().removeCustomFleet('f1');
            ui().notify('Dawn deleted', { kind: 'fleet', id: 'f1' });
          });
          expect(document.querySelector('.p-toast')?.textContent).toContain('Undo');
        },
      ],
      [
        'details open for editing',
        async () => {
          act(() => choose({ kind: 'fleet', id: 'f1' }, true));
          await settle(300);
          fireEvent.click(screen.getByRole('button', { name: /^Name: / }));
          expect(screen.getAllByRole('textbox').length).toBeGreaterThan(0);
        },
      ],
    ])('puts away %s when the role is lost', async (_, begin) => {
      await openMap(look);
      await begin();
      await settle();
      await becomes('ada', 'galaxy_user');
      await settle(300);
      expect(document.querySelector('.map-look')).not.toBeNull();
      expect(editing()).toEqual([]);
      expect(screen.queryByRole('switch', { name: 'Edit' })).toBeNull();
      // The keyboard still works for looking around, and undoes nothing.
      const changes = data().pendingChanges.length;
      fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
      expect(data().pendingChanges).toHaveLength(changes);
      fireEvent.keyDown(document.body, { key: 'h' });
      expect(ui().uiHidden).toBe(true);
    });

    it('brings the work back when the role returns, and mentions it only to an editor', async () => {
      await openMap(look);
      leaveWork();
      await becomes('ada', 'galaxy_user');
      expect(ui().toast?.message).toMatch(/no longer edit/);
      await becomes('ada', 'admin');
      expect(ui().toast).toBeNull();
      await becomes('ada', 'galaxy_user');
      act(() => ui().dismissToast());
      await settle(300);
      const under = { classic: 'Try our new look', modern: 'Menu', console: 'Display' }[look];
      fireEvent.click(screen.getByRole('button', { name: under }));
      fireEvent.click(
        screen.getByRole('button', { name: look === 'console' ? /^Modern/ : /^Console/ }),
      );
      expect(ui().toast).toBeNull();
      await becomes('ada', 'admin');
      expect(work()).toEqual(EVERYTHING);
    });
  },
);

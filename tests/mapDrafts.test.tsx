import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import * as THREE from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FactionConfig, Fleet, MapLook, StarSystem } from '../src/types';

/* Work that is not on the map yet: nobody loses it by looking elsewhere, and undo means what it says. */

const auth = vi.hoisted(() => ({ signOut: vi.fn(async () => {}) }));
const db = vi.hoisted(() => ({
  loadFactions: vi.fn<() => Promise<unknown[]>>(async () => []),
  getAuthenticatedUserId: vi.fn(async () => 'me'),
  upsertFaction: vi.fn<(faction: FactionConfig, uid: string) => Promise<void>>(async () => {}),
  updateFactionInDb: vi.fn<(...change: unknown[]) => Promise<boolean>>(async () => true),
  deleteFactionFromDb: vi.fn<(id: string) => Promise<object>>(async () => ({
    systems: [],
    fleets: [],
  })),
  logAction: vi.fn(async () => {}),
}));
vi.mock('@/lib/supabase', () => ({ supabase: null, supabaseConfigured: false }));
vi.mock('@/data/supabaseStorage', async (original) => ({ ...(await original<object>()), ...db }));
vi.mock('@/hooks/useRole', () => ({ useRole: () => ({ isAdmin: true }) }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ session: null, profile: null, signOut: auth.signOut }),
}));
vi.mock('../src/components/map/builders/Stage', () => ({
  FleetStage: () => null,
  PlanetStage: () => null,
}));
vi.mock('../src/components/map/builders/ShipPreview', () => ({
  ShipPreview: () => null,
  LivePreviews: ({ children }: { children: unknown }) => children,
}));

import Builder from '../src/components/map/builders/Builder';
import Classic from '../src/components/map/classic/Classic';
import Console from '../src/components/map/console/Console';
import {
  askToSignOut,
  cancelPlacing,
  forgetWork,
  leaveMap,
  newPlanetDraft,
  newThing,
  remove,
  setDown,
  startPlacing,
  switchLook,
} from '../src/components/map/core/actions';
import { QuestionHost, ToastHost } from '../src/components/map/core/overlays';
import { choose, resolveSelection } from '../src/components/map/core/selection';
import Modern from '../src/components/map/modern/Modern';
import { useFactionStore } from '../src/store/factionStore';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';
import { useGalaxySelectionStore } from '../src/store/galaxySelectionStore';
import { useGalaxyUIStore } from '../src/store/galaxyUIStore';

const data = () => useGalaxyDataStore.getState();
const ui = () => useGalaxyUIStore.getState();
const pristine = useGalaxyUIStore.getState();
let version = 0;
const stored = () => ({
  createdBy: 'someone',
  updatedAt: `2026-12-30T10:00:00.${String(++version).padStart(6, '0')}`,
});
const fleet = (id: string, name: string): Fleet => ({
  id,
  name,
  faction: 'neutral',
  position: new THREE.Vector3(5, 0, 5),
  shipCount: 12,
  modelType: 'valor',
  isCustom: true,
});
const system = (name: string, planetName: string): StarSystem => ({
  id: 'sys',
  name,
  position: new THREE.Vector3(10, 0, 10),
  faction: 'neutral',
  starType: 'white',
  importance: 'minor',
  description: '',
  region: 'unknown_regions',
  isCustom: true,
  planets: [
    {
      id: 'p',
      systemId: 'sys',
      name: planetName,
      type: 'terrestrial',
      position: new THREE.Vector3(),
      radius: 1,
      faction: 'neutral',
      description: '',
    },
  ],
});

/** The page as the map draws it: the look in use, a builder over it, questions and messages. */
function Page() {
  const look = useGalaxyUIStore((s) => s.look);
  const builder = useGalaxyUIStore((s) => s.builder);
  const Look = { classic: Classic, modern: Modern, console: Console }[look];
  return (
    <MemoryRouter>
      <div className="map-root">
        <div className="map-surface" tabIndex={0} />
        <div className="map-look">
          <Look key={look} load="ready" onRetry={vi.fn()} tour={false} onTour={vi.fn()} />
        </div>
        {builder && <Builder builder={builder} />}
        <QuestionHost />
        <ToastHost />
      </div>
    </MemoryRouter>
  );
}
const show = (look: MapLook) => {
  act(() => ui().setLook(look));
  render(<Page />);
};
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const nameField = () => screen.getByRole<HTMLInputElement>('textbox', { name: /^Name/ });
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const escape = () => fireEvent.keyDown(document.body, { key: 'Escape' });
const toast = () => ui().toast?.message ?? '';

/** Starts a planet the way each look does it, up to its name. */
function startPlanet(look: MapLook) {
  if (look === 'console') return press('Build');
  press('Add a planet or fleet');
  press('New planet');
}
/** Long enough for a panel to leave, which otherwise comes back with what it held. */
const gone = () => act(async () => void (await new Promise((r) => setTimeout(r, 260))));
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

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
beforeEach(async () => {
  vi.clearAllMocks();
  db.loadFactions.mockResolvedValue([]);
  await data().discardAllChanges();
  useGalaxyDataStore.setState({ isLoading: false, loadError: null, conflicts: [] });
  useGalaxySelectionStore.getState().setSelectedSystem(null);
  useGalaxyUIStore.setState(pristine, true);
  await useFactionStore.getState().initializeFactions();
  data().applyRemoteFleetUpsert({ ...fleet('f1', 'Dawn'), stored: stored() });
  data().applyRemoteFleetUpsert({ ...fleet('f2', 'Dusk'), stored: stored() });
  data().applyRemoteSystemUpsert({
    ...system('Vhal', 'Vhal'),
    stored: { ...stored(), planets: [] },
  });
});
afterEach(cleanup);

describe('the undo in "X deleted"', () => {
  const dawn = () => data().fleets.some((f) => f.id === 'f1');
  const deleteDawn = () => act(() => remove(resolveSelection({ kind: 'fleet', id: 'f1' })!));
  const undoButton = () =>
    within(document.querySelector<HTMLElement>('.p-toast')!).queryByRole('button', {
      name: 'Undo',
    });

  it('brings back that deletion, not whatever was changed last', () => {
    show('modern');
    deleteDawn();
    act(() => data().updateFleetMarkerSize('f2', 3));
    fireEvent.click(undoButton()!);
    expect(dawn()).toBe(true);
    expect(data().fleets.find((f) => f.id === 'f2')?.markerSize).toBe(3);
    expect(data().pendingChanges.map((c) => c.id)).toEqual(['f2']);
  });

  it('keeps earlier unsaved work on what it brings back', () => {
    show('modern');
    act(() => data().updateFleetStats('f1', { commander: 'Mine' }));
    deleteDawn();
    act(() => data().updateFleetMarkerSize('f2', 3));
    fireEvent.click(undoButton()!);
    expect(data().fleets.find((f) => f.id === 'f1')?.commander).toBe('Mine');
  });

  it('brings back something that was never saved', async () => {
    show('modern');
    await act(() => data().addCustomFleet(fleet('new', 'Brand New')));
    act(() => remove(resolveSelection({ kind: 'fleet', id: 'new' })!));
    act(() => data().updateFleetMarkerSize('f2', 3));
    fireEvent.click(undoButton()!);
    expect(data().fleets.some((f) => f.id === 'new')).toBe(true);
  });

  it.each([
    ['was undone another way', () => data().undo()],
    ['was discarded', () => void data().discardAllChanges()],
    ['was settled by someone else', () => data().applyRemoteFleetDelete('f1')],
  ])('is not offered once the deletion %s', async (_, settleIt) => {
    show('modern');
    act(() => data().updateFleetMarkerSize('f2', 3));
    deleteDawn();
    expect(undoButton()).toBeTruthy();
    await act(async () => settleIt());
    expect(undoButton()).toBeNull();
  });
});

describe('renaming a planet that is a place of its own', () => {
  it.each([
    ['Case World', 'case world'],
    ['Case World', 'Case World '],
    [' Case World', 'Case World'],
  ])('renames the place on the map too (%j, %j)', (name, planetName) => {
    act(() =>
      data().applyRemoteSystemUpsert({
        ...system(name, planetName),
        stored: { ...stored(), planets: [] },
      }),
    );
    data().updatePlanetStats('sys', 'p', { name: 'New Name' });
    const now = data().systems.find((s) => s.id === 'sys')!;
    expect([now.name, now.planets[0].name]).toEqual(['New Name', 'New Name']);
    data().undo();
    data().renameCustomSystem('sys', 'Other Name');
    const then = data().systems.find((s) => s.id === 'sys')!;
    expect([then.name, then.planets[0].name]).toEqual(['Other Name', 'Other Name']);
  });
});

describe('half-finished planets and fleets', () => {
  it("keeps what was typed in Console's Build form while another station is open", async () => {
    show('console');
    press('Build');
    type(nameField(), 'Half Typed World');
    press('Display');
    await gone();
    press('Build');
    expect(nameField().value).toBe('Half Typed World');
  });

  it('is there in the other look, which says so', () => {
    show('console');
    press('Build');
    type(nameField(), 'Half Typed World');
    press('Display');
    press(/^Modern/);
    expect(toast()).toContain('Half Typed World');
    startPlanet('modern');
    expect(nameField().value).toBe('Half Typed World');
    act(() => switchLook('console', true));
    press('Cancel');
    expect(nameField().value).toBe('Half Typed World');
  });

  it.each(['Display', 'Navigate', 'Factions'])(
    'keeps the design when %s is pressed while choosing its place',
    (station) => {
      show('console');
      press('Build');
      type(nameField(), 'Placed World');
      press('Choose position');
      expect(ui().placement).not.toBeNull();
      press(station);
      expect(ui().placement).toBeNull();
      expect(toast()).toContain('Placed World');
      press('Build');
      expect(nameField().value).toBe('Placed World');
    },
  );

  it.each(['Cancel', 'Escape'])(
    'goes back to the filled-in form after %s in Console',
    async (how) => {
      show('console');
      press('Build');
      press('Fleet');
      type(nameField(), 'Long Fleet');
      press('Sith Dreadnought');
      press('Choose position');
      await gone();
      if (how === 'Cancel') press('Cancel');
      else escape();
      expect(nameField().value).toBe('Long Fleet');
      expect(screen.getByRole('textbox', { name: 'Sith Dreadnought count' })).toBeTruthy();
    },
  );

  it.each(['modern', 'console'] as const)(
    'keeps a design finished in the builder after one Escape (%s)',
    (look) => {
      show(look);
      startPlanet(look);
      type(nameField(), 'Finished World');
      press(look === 'modern' ? 'Open planet builder' : 'Planet builder');
      const builder = within(screen.getByRole('dialog', { hidden: true }));
      fireEvent.click(builder.getByRole('button', { name: 'Ice', hidden: true }));
      fireEvent.submit(
        builder
          .getByRole('button', { name: 'Choose where it goes', hidden: true })
          .closest('form')!,
      );
      expect(ui().placement).toMatchObject({ draft: { type: 'ice' } });
      escape();
      expect(ui().placement).toBeNull();
      if (look === 'modern') {
        expect(toast()).toContain('Finished World');
        startPlanet(look);
      }
      expect(nameField().value).toBe('Finished World');
      expect(screen.getByRole('button', { name: 'Ice' }).getAttribute('aria-pressed')).toBe('true');
    },
  );

  it('takes the message away once the design is back, but not an undo', () => {
    const draft = { ...newPlanetDraft(), name: 'Kept World' };
    startPlacing({ kind: 'planet', draft });
    cancelPlacing();
    expect(ui().toast?.message).toContain('Kept World');
    startPlacing(newThing('planet'));
    expect(ui().toast).toBeNull();
    ui().notify('Dawn deleted', { kind: 'fleet', id: 'f1' });
    startPlacing(newThing('planet'));
    expect(ui().toast).not.toBeNull();
  });

  it('keeps one kind while another is started', () => {
    show('modern');
    startPlanet('modern');
    type(nameField(), 'First World');
    press('Add a planet or fleet');
    press('New fleet');
    expect(nameField().value).toBe('');
    escape();
    startPlanet('modern');
    expect(nameField().value).toBe('First World');
  });

  it.each(['modern', 'console'] as const)(
    'starts empty once it was placed, or thrown away on request (%s)',
    async (look) => {
      show(look);
      startPlanet(look);
      expect(screen.queryByRole('button', { name: 'Start over' })).toBeNull();
      type(nameField(), 'Unwanted');
      press('Start over');
      expect(nameField().value).toBe('Unwanted');
      fireEvent.click(screen.getByRole('button', { name: 'Throw away', hidden: true }));
      expect(nameField().value).toBe('');
      type(nameField(), 'Wanted');
      if (look === 'console') press('Choose position');
      await act(() => setDown());
      expect(data().systems.some((s) => s.name === 'Wanted')).toBe(true);
      act(() => useGalaxySelectionStore.getState().setSelectedSystem(null));
      startPlanet(look);
      expect(nameField().value).toBe('');
    },
  );

  it('survives a visit to another page, together with an open builder', () => {
    show('modern');
    startPlanet('modern');
    type(nameField(), 'Travelling World');
    cleanup();
    leaveMap();
    expect(ui().placement).toBeNull();
    show('modern');
    startPlanet('modern');
    expect(nameField().value).toBe('Travelling World');
  });

  it('is mentioned before signing out', () => {
    show('modern');
    startPlanet('modern');
    type(nameField(), 'Travelling World');
    escape();
    askToSignOut(auth.signOut);
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(ui().question?.body).toContain('Travelling World');
  });

  it('does not hold up signing out when nothing was made', () => {
    show('modern');
    startPlanet('modern');
    escape();
    expect(toast()).toBe('');
    askToSignOut(auth.signOut);
    expect(auth.signOut).toHaveBeenCalled();
  });
});

describe('a half-typed faction', () => {
  const openNew = (look: MapLook) => {
    if (look === 'classic') press('Map Controls');
    if (look === 'console') press('Factions');
    press(/^Manage factions$/i);
    press(/^(New|Create) faction$/i);
  };
  const other = { classic: 'modern', modern: 'console', console: 'classic' } as const;

  it.each(['classic', 'modern', 'console'] as const)(
    'is still there after switching from %s',
    (look) => {
      show(look);
      openNew(look);
      type(nameField(), 'Typed Faction');
      act(() => switchLook(other[look], true));
      expect(nameField().value).toBe('Typed Faction');
    },
  );

  it('is still there after closing the panel, and after editing another one', async () => {
    show('modern');
    openNew('modern');
    type(nameField(), 'Typed Faction');
    press('Edit Neutral');
    press('Cancel');
    press('New faction');
    expect(nameField().value).toBe('Typed Faction');
    escape();
    await gone();
    press('Manage factions');
    expect(nameField().value).toBe('Typed Faction');
  });

  it('is gone once it was shared or cancelled', async () => {
    show('modern');
    openNew('modern');
    type(nameField(), 'Typed Faction');
    press('Add faction');
    press('Share it');
    await settle();
    press('New faction');
    expect(nameField().value).toBe('');
    type(nameField(), 'Second');
    press('Cancel');
    press('New faction');
    expect(nameField().value).toBe('');
  });

  it('still notices what someone else changed while it was out of sight', async () => {
    const clans: FactionConfig = {
      id: 'clans',
      label: 'Clans',
      markerColor: '#112233',
      barColor: '#112233',
      sortOrder: 9,
      isBuiltin: false,
    };
    db.loadFactions.mockResolvedValue([clans]);
    await useFactionStore.getState().initializeFactions();
    show('modern');
    openNew('modern');
    press('Edit Clans');
    type(nameField(), 'War Clans');
    escape();
    await gone();
    db.loadFactions.mockResolvedValue([{ ...clans, label: 'Old Clans' }]);
    await act(() => useFactionStore.getState().initializeFactions());
    press('Manage factions');
    expect(nameField().value).toBe('War Clans');
    expect(screen.getByText(/Someone else changed the name to Old Clans/)).toBeTruthy();
  });
});

describe.each(['classic', 'modern', 'console'] as const)(
  '%s: focus after a builder closes',
  (look) => {
    const open = () => {
      choose({ kind: 'fleet', id: 'f1' }, true);
      show(look);
      if (look !== 'classic') {
        fireEvent.click(screen.getByRole('tab', { name: 'Ships' }));
        press('Edit Ships');
      }
      const opener = screen.getByRole('button', { name: 'Open fleet builder' });
      opener.focus();
      fireEvent.click(opener);
      expect(document.activeElement?.closest('dialog')).toBeTruthy();
      return opener;
    };

    it('returns to what opened it', async () => {
      const opener = open();
      fireEvent.click(screen.getByRole('button', { name: 'Close the builder', hidden: true }));
      await settle();
      expect(ui().builder).toBeNull();
      expect(document.activeElement).toBe(opener);
    });

    it('goes to the map when that is gone', async () => {
      open();
      act(() => data().applyRemoteFleetDelete('f1'));
      fireEvent.click(screen.getByRole('button', { name: 'Close the builder', hidden: true }));
      await settle();
      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement?.isConnected).toBe(true);
    });
  },
);

it('goes to the button that sets a new planet down after its builder in Console', async () => {
  show('console');
  press('Build');
  type(nameField(), 'World');
  const opener = screen.getByRole('button', { name: 'Planet builder' });
  opener.focus();
  fireEvent.click(opener);
  const done = screen.getByRole('button', { name: 'Choose where it goes', hidden: true });
  fireEvent.submit(done.closest('form')!);
  await settle();
  await act(async () => void (await new Promise((r) => setTimeout(r, 300))));
  expect(document.activeElement?.textContent).toContain('Set it down here');
});

describe.each(['classic', 'modern', 'console'] as const)('sharing a faction from %s', (look) => {
  const other = ({ classic: 'console', modern: 'classic', console: 'modern' } as const)[look];
  const CLANS = {
    id: 'clans',
    label: 'Clans',
    markerColor: '#111111',
    barColor: '#222222',
    sortOrder: 9,
    isBuiltin: false,
  };
  const pending = () => {
    let settleWith = { yes: () => {}, no: () => {} };
    const answer = new Promise<void>((yes, no) => {
      settleWith = { yes, no: () => no(new Error('offline')) };
    });
    return { answer, ...settleWith };
  };
  const openFactions = (at: MapLook) => {
    press({ classic: 'Map Controls', modern: /^Filters/, console: 'Factions' }[at]);
    press(/^Manage( factions)?$/i);
  };
  const shareNew = () => {
    openFactions(look);
    press(/^(New|Create) faction$/i);
    type(nameField(), 'War Clans');
    press('Add faction');
    press('Share it');
  };
  const ids = () => db.upsertFaction.mock.calls.map(([faction]) => faction.id);
  const swap = async (to: MapLook) => {
    act(() => ui().setLook(to));
    await settle();
  };

  it('creates it once when the look changes in the meantime', async () => {
    const request = pending();
    db.upsertFaction.mockReturnValueOnce(request.answer);
    show(look);
    shareNew();
    await swap(other);
    expect(nameField().value).toBe('War Clans');
    expect(nameField().matches(':disabled')).toBe(true);
    expect(screen.queryByRole('button', { name: /^(Share it|Add faction|Try again)$/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sharing…' }));
    await swap(look);
    fireEvent.click(screen.getByRole('button', { name: 'Sharing…' }));
    request.yes();
    await settle();
    expect(db.upsertFaction).toHaveBeenCalledOnce();
    expect(toast()).toBe('War Clans added for everyone');
    expect(screen.queryByRole('textbox', { name: /^Name/ })).toBeNull();
    expect(ui().factionForms.edited).toEqual({});
  });

  it('is still the same faction after a failure, in either look and by another name', async () => {
    db.upsertFaction.mockRejectedValueOnce(new Error('offline'));
    db.upsertFaction.mockRejectedValueOnce(new Error('offline'));
    show(look);
    shareNew();
    await settle();
    await swap(other);
    expect(screen.getByRole('alert').textContent).toMatch(/Could not share/);
    press('Try again');
    await settle();
    type(nameField(), 'Peace Clans');
    press('Add faction');
    press('Share it');
    await settle();
    expect(ids()).toHaveLength(3);
    expect(new Set(ids()).size).toBe(1);
    expect(toast()).toBe('Peace Clans added for everyone');
    // The next one is a faction of its own.
    press(/^(New|Create) faction$/i);
    type(nameField(), 'Others');
    press('Add faction');
    press('Share it');
    await settle();
    expect(new Set(ids()).size).toBe(2);
  });

  it('notices that it was stored when only the answer got lost', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      db.upsertFaction.mockReturnValueOnce(new Promise(() => {}));
      show(look);
      shareNew();
      await act(() => vi.advanceTimersByTimeAsync(5000));
      const [[faction]] = db.upsertFaction.mock.calls;
      db.loadFactions.mockResolvedValue([faction]);
      await act(() => vi.advanceTimersByTimeAsync(11_000));
      expect(toast()).toBe('War Clans added for everyone');
      expect(db.upsertFaction).toHaveBeenCalledOnce();
      expect(
        useFactionStore.getState().factions.filter((f) => f.label === 'War Clans'),
      ).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('can be tried again when no answer ever comes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      db.upsertFaction.mockReturnValueOnce(new Promise(() => {}));
      show(look);
      shareNew();
      await act(() => vi.advanceTimersByTimeAsync(30_000));
      press('Try again');
      await act(() => vi.advanceTimersByTimeAsync(10));
      expect(ids()).toHaveLength(2);
      expect(new Set(ids()).size).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends one change and one deletion, whatever the look does', async () => {
    db.loadFactions.mockResolvedValue([CLANS]);
    await useFactionStore.getState().initializeFactions();
    const change = pending();
    db.updateFactionInDb.mockReturnValueOnce(change.answer.then(() => true));
    show(look);
    openFactions(look);
    press('Edit Clans');
    type(nameField(), 'New Clans');
    press('Update faction');
    press('Share it');
    await swap(other);
    fireEvent.click(screen.getByRole('button', { name: 'Sharing…' }));
    change.yes();
    await settle();
    expect(db.updateFactionInDb).toHaveBeenCalledOnce();
    expect(toast()).toBe('New Clans updated for everyone');

    const removal = pending();
    db.deleteFactionFromDb.mockReturnValueOnce(
      removal.answer.then(() => ({ systems: [], fleets: [] })),
    );
    press('Edit New Clans');
    press('Delete');
    press('Delete for everyone');
    await swap(look);
    fireEvent.click(screen.getByRole('button', { name: 'Sharing…' }));
    removal.yes();
    await settle();
    expect(db.deleteFactionFromDb).toHaveBeenCalledOnce();
    expect(toast()).toBe('New Clans deleted for everyone');
  });

  it('tells nobody else about it when its author has left', async () => {
    const request = pending();
    db.upsertFaction.mockReturnValueOnce(request.answer);
    show(look);
    shareNew();
    act(() => forgetWork());
    request.yes();
    await settle();
    expect(ui().toast).toBeNull();
    expect(ui().factionForms).toEqual(pristine.factionForms);
  });
});

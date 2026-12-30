import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import * as THREE from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FactionConfig, Fleet, Planet, StarSystem } from '../src/types';

/*
 * Nothing on the shared map may change unless this person changed it. Every case here uses the
 * real interface, with an edit by someone else arriving in between.
 */

const db = vi.hoisted(() => ({
  loadFactions: vi.fn<() => Promise<unknown[]>>(async () => []),
  loadCustomSystems: vi.fn(async () => []),
  loadCustomFleets: vi.fn(async () => []),
  loadSetting: vi.fn(async () => 180),
  getAuthenticatedUserId: vi.fn(async () => 'me'),
  updateFactionInDb: vi.fn(async () => true),
  upsertFaction: vi.fn(async () => {}),
  logAction: vi.fn(async () => {}),
}));
vi.mock('@/lib/supabase', () => ({ supabase: null, supabaseConfigured: false }));
vi.mock('@/data/supabaseStorage', async (original) => ({ ...(await original<object>()), ...db }));
vi.mock('@/hooks/useRole', () => ({ useRole: () => ({ isAdmin: true }) }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ session: null, profile: null, signOut: vi.fn() }),
}));
// The live 3D pictures need a graphics card. Every control around them is the real one.
vi.mock('../src/components/map/builders/Stage', () => ({
  FleetStage: () => null,
  PlanetStage: () => null,
}));
vi.mock('@/components/three/ShipPreview', () => ({ ShipPreview: () => null }));

import Builder from '../src/components/map/builders/Builder';
import Console from '../src/components/map/console/Console';
import {
  cancelMarkerMove,
  commitMarkerMove,
  designPlanet,
  outfitFleet,
  previewMarkerMove,
  setDown,
  startMoving,
} from '../src/components/map/core/actions';
import { FactionManager } from '../src/components/map/core/FactionManager';
import { FleetShipsFields, NotablePlacesField } from '../src/components/map/core/editors';
import { QuestionHost, ToastHost } from '../src/components/map/core/overlays';
import { choose, resolveSelection } from '../src/components/map/core/selection';
import Modern from '../src/components/map/modern/Modern';
import { landing } from '../src/components/map/scene/mapView';
import { useFactionStore } from '../src/store/factionStore';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';
import { useGalaxySelectionStore } from '../src/store/galaxySelectionStore';
import { useGalaxyUIStore } from '../src/store/galaxyUIStore';
import { normalizeFactionControl } from '../src/utils/factionControl';

const data = () => useGalaxyDataStore.getState();
const ui = () => useGalaxyUIStore.getState();

const looks = { Modern, Console };
type Look = typeof Modern;
let version = 0;
const stored = () => ({
  createdBy: 'someone',
  updatedAt: `2026-12-30T10:00:00.${String(++version).padStart(6, '0')}`,
});

const FLEET: Fleet = {
  id: 'fleet-1',
  name: 'Dawn',
  faction: 'neutral',
  position: new THREE.Vector3(5, 0, 5),
  shipCount: 12,
  modelType: 'valor',
  commander: 'Old Commander',
  isCustom: true,
  composition: [
    {
      catalogId: 'republic-valor',
      name: 'Valor-class Cruiser',
      shipClass: 'Cruiser',
      modelType: 'valor',
      quantity: 12,
    },
  ],
};
const planet = (id: string, name: string, extra: Partial<Planet> = {}): Planet => ({
  id,
  systemId: 'sys-1',
  name,
  type: 'terrestrial',
  position: new THREE.Vector3(),
  radius: 1,
  faction: 'neutral',
  description: 'First record',
  ...extra,
});
const SYSTEM: StarSystem = {
  id: 'sys-1',
  name: 'Vhal',
  position: new THREE.Vector3(10, 3, 10),
  faction: 'neutral',
  starType: 'white',
  importance: 'minor',
  description: '',
  region: 'unknown_regions',
  isCustom: true,
  planets: [planet('p1', 'Vhal')],
};
const several = (): Partial<StarSystem> => ({
  planets: [planet('p1', 'Vhal'), planet('p2', 'Ord Vaxal'), planet('p3', 'Teth Minor')],
});

/** The shared version of a fleet or system, as it arrives when somebody saves. */
const theirFleet = (extra: Partial<Fleet> = {}) =>
  act(() => data().applyRemoteFleetUpsert({ ...FLEET, ...extra, stored: stored() }));
const theirSystem = (extra: Partial<StarSystem> = {}) =>
  act(() =>
    data().applyRemoteSystemUpsert({ ...SYSTEM, ...extra, stored: { ...stored(), planets: [] } }),
  );

const fleet = () => data().fleets.find((f) => f.id === 'fleet-1')!;
const system = () => data().systems.find((s) => s.id === 'sys-1')!;

function show(Look: Look) {
  render(
    <MemoryRouter>
      <Look load="ready" onRetry={vi.fn()} tour={false} onTour={vi.fn()} />
      <QuestionHost />
      <ToastHost />
    </MemoryRouter>,
  );
  if (Look === (Console as Look)) fireEvent.click(screen.getByRole('switch', { name: 'Edit' }));
}

/** Opens a text field the way each look does it. */
function openField(Look: Look, name: string) {
  if (Look === (Modern as Look)) {
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}: .*Edit$`) }));
  }
  const field = screen.getByRole('textbox', { name });
  fireEvent.focus(field);
  return field;
}
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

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
  useGalaxyUIStore.setState({ builder: null, placement: null, question: null, toast: null });
  await useFactionStore.getState().initializeFactions();
  theirFleet();
  theirSystem();
});
afterEach(cleanup);

describe.each(Object.entries(looks))('%s: text fields', (_, Look) => {
  beforeEach(() => choose({ kind: 'fleet', id: 'fleet-1' }, true));

  it("leaves someone else's edit alone when nothing was typed", () => {
    show(Look);
    const field = openField(Look, 'Commander');
    theirFleet({ commander: 'New Commander' });
    fireEvent.blur(field);
    expect(fleet().commander).toBe('New Commander');
    expect(data().pendingChanges).toEqual([]);
  });

  it('asks when the same text changed on both sides', () => {
    show(Look);
    const field = openField(Look, 'Commander');
    type(field, 'My Commander');
    theirFleet({ commander: 'New Commander' });
    fireEvent.blur(field);
    expect(data().conflicts).toMatchObject([{ kind: 'fleet', id: 'fleet-1', deleted: false }]);
    expect(screen.getByText(/Someone else also changed Dawn/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Use theirs' }));
    expect(fleet().commander).toBe('New Commander');
    expect(data().pendingChanges).toEqual([]);
  });

  it('keeps both edits when they are about different things', () => {
    show(Look);
    const field = openField(Look, 'Commander');
    type(field, 'My Commander');
    theirFleet({ name: 'Dusk' });
    fireEvent.blur(field);
    expect(fleet()).toMatchObject({ name: 'Dusk', commander: 'My Commander' });
    expect(data().conflicts).toEqual([]);
    expect(data().pendingChanges[0].fields).toEqual(['commander']);
  });

  it('writes nothing when the old words were typed back', () => {
    show(Look);
    const field = openField(Look, 'Commander');
    type(field, 'Something');
    type(field, 'Old Commander');
    theirFleet({ commander: 'New Commander' });
    fireEvent.blur(field);
    expect(fleet().commander).toBe('New Commander');
    expect(data().pendingChanges).toEqual([]);
  });

  it('asks before saving when typed text is finished by pressing Save', () => {
    show(Look);
    act(() => data().setCurrentYear(300));
    const field = openField(Look, 'Commander');
    field.focus();
    type(field, 'My Commander');
    theirFleet({ commander: 'New Commander' });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(data().isWriting).toBe(false);
    expect(data().conflicts).toHaveLength(1);
  });
});

describe('numbers and lists', () => {
  const Ships = () => <FleetShipsFields fleet={useGalaxyDataStore((s) => s.fleets).at(-1)!} />;
  const Places = () => (
    <NotablePlacesField
      planet={useGalaxyDataStore((s) => s.systems.find((x) => x.id === 'sys-1')!).planets[0]}
    />
  );

  it('does not write back a number that was only typed over with itself', () => {
    theirFleet({ composition: undefined, shipCount: 42 });
    render(<Ships />);
    const field = screen.getByRole('textbox', { name: 'Ships in total' });
    type(field, '4');
    type(field, '42');
    theirFleet({ composition: undefined, shipCount: 60 });
    fireEvent.blur(field);
    expect(fleet().shipCount).toBe(60);
    type(field, '70');
    theirFleet({ composition: undefined, shipCount: 80 });
    fireEvent.blur(field);
    expect(data().conflicts).toHaveLength(1);
  });

  it('adds a tag to the newest list, not to the one that was there before', () => {
    theirSystem({ planets: [planet('p1', 'Vhal', { notable: ['Forge'] })] });
    render(<Places />);
    const field = screen.getByRole('textbox', { name: 'Points of interest' });
    type(field, 'Hall');
    theirSystem({ planets: [planet('p1', 'Vhal', { notable: ['Forge', 'Deeps'] })] });
    fireEvent.blur(field);
    expect(system().planets[0].notable).toEqual(['Forge', 'Deeps', 'Hall']);
  });

  it('removes one of two equal tags, not both', () => {
    theirSystem({ planets: [planet('p1', 'Vhal', { notable: ['Forge', 'Forge', 'Hall'] })] });
    render(<Places />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove Forge' })[0]);
    expect(system().planets[0].notable).toEqual(['Forge', 'Hall']);
  });

  it('says that a ship list replaces a total nobody listed', () => {
    theirFleet({ composition: undefined, shipCount: 42 });
    render(<Ships />);
    expect(screen.getByText(/42 ships .*no list/)).toBeTruthy();
  });
});

describe('moving a marker', () => {
  it('asks when someone else moved it in the meantime', () => {
    previewMarkerMove('system', 'sys-1', { x: 20, z: 20 });
    theirSystem({ position: new THREE.Vector3(50, 3, 50) });
    commitMarkerMove('system', 'sys-1', { x: 30, z: 30 }, { x: 10, z: 10 });
    expect(data().conflicts).toMatchObject([{ id: 'sys-1' }]);
  });

  it('keeps their other edits, and the height it had', () => {
    previewMarkerMove('system', 'sys-1', { x: 20, z: 20 });
    theirSystem({ markerSize: 3 });
    commitMarkerMove('system', 'sys-1', { x: 30, z: 30 }, { x: 10, z: 10 });
    expect(data().conflicts).toEqual([]);
    expect(system()).toMatchObject({ markerSize: 3, position: { x: 30, y: 3, z: 30 } });
  });

  it('goes back to where it now is when the move is called off', () => {
    previewMarkerMove('system', 'sys-1', { x: 20, z: 20 });
    theirSystem({ position: new THREE.Vector3(50, 3, 50) });
    previewMarkerMove('system', 'sys-1', { x: 25, z: 25 });
    cancelMarkerMove('system', 'sys-1');
    expect(system().position).toMatchObject({ x: 50, z: 50 });
    expect(data().pendingChanges).toEqual([]);
  });

  it('asks when it was moved while its new place was being chosen', async () => {
    startMoving(resolveSelection({ kind: 'fleet', id: 'fleet-1' })!);
    theirFleet({ position: new THREE.Vector3(70, 0, 70) });
    landing.point = { x: 1, z: 1 };
    await setDown();
    expect(data().conflicts).toMatchObject([{ id: 'fleet-1' }]);
  });
});

describe('the builders', () => {
  const Open = () => {
    const builder = useGalaxyUIStore((s) => s.builder);
    return builder && <Builder builder={builder} />;
  };

  it('writes back only what was changed in the fleet builder', () => {
    outfitFleet(fleet());
    render(<Open />);
    theirFleet({ commander: 'New Commander', name: 'Dusk' });
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Commander' }).value).toBe(
      'New Commander',
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'Faction' }), {
      target: { value: 'sith_empire' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Use this fleet' }));
    expect(fleet()).toMatchObject({
      commander: 'New Commander',
      name: 'Dusk',
      faction: 'sith_empire',
    });
    expect(data().pendingChanges[0].fields).toEqual(['faction']);
    expect(data().conflicts).toEqual([]);
  });

  it('asks when both changed the same part of a fleet', () => {
    outfitFleet(fleet());
    render(<Open />);
    type(screen.getByRole('textbox', { name: 'Commander' }), 'My Commander');
    theirFleet({ commander: 'New Commander' });
    fireEvent.click(screen.getByRole('button', { name: 'Use this fleet' }));
    expect(data().conflicts).toMatchObject([{ id: 'fleet-1' }]);
  });

  it('keeps their choice of lead ship when only the name is changed', () => {
    outfitFleet(fleet());
    render(<Open />);
    theirFleet({ modelType: 'sith' });
    type(screen.getByRole('textbox', { name: 'Name' }), 'Dusk');
    fireEvent.click(screen.getByRole('button', { name: 'Use this fleet' }));
    expect(fleet()).toMatchObject({ name: 'Dusk', modelType: 'sith' });
  });

  it('changes nothing when a planet is only looked at', () => {
    designPlanet(system().planets[0]);
    render(<Open />);
    fireEvent.click(screen.getByRole('button', { name: 'Use this design' }));
    expect(system().planets[0].appearance).toBeUndefined();
    expect(data().pendingChanges).toEqual([]);
  });

  it('asks when both restyled the same planet', () => {
    const look = (picked: string) => {
      designPlanet(system().planets[0]);
      return { ...ui().builder!.draft, picked };
    };
    look('');
    render(<Open />);
    const { appearance } = ui().builder!.draft as { appearance: Planet['appearance'] };
    fireEvent.click(screen.getByRole('button', { name: 'Ice' }));
    theirSystem({
      planets: [planet('p1', 'Vhal', { appearance: { ...appearance!, colorLow: '#123456' } })],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Use this design' }));
    expect(data().conflicts).toMatchObject([{ id: 'sys-1' }]);
  });

  it('keeps the design open and says why when the fleet is gone', () => {
    outfitFleet(fleet());
    render(<Open />);
    type(screen.getByRole('textbox', { name: 'Name' }), 'Dusk');
    act(() => data().applyRemoteFleetDelete('fleet-1'));
    expect(screen.getByText(/Someone else deleted/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Use this fleet' }).disabled).toBe(
      true,
    );
  });

  it('shows the total of a fleet that has no ship list', () => {
    theirFleet({ composition: undefined, shipCount: 42 });
    outfitFleet(fleet());
    render(<Open />);
    expect(screen.getByText('42 ships')).toBeTruthy();
  });

  it('does not double your own ships when two old entries share an ID', () => {
    const own = {
      catalogId: 'custom-a',
      shipClass: 'Frigate',
      modelType: null,
      isCustomEntry: true,
    };
    theirFleet({
      composition: [
        { ...own, name: 'Lancer', quantity: 2 },
        { ...own, name: 'Wasp', quantity: 3 },
      ],
    });
    outfitFleet(fleet());
    render(<Open />);
    fireEvent.click(screen.getByRole('button', { name: 'Lancer count: more' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use this fleet' }));
    expect(fleet().composition?.map((e) => [e.name, e.quantity])).toEqual([
      ['Lancer', 3],
      ['Wasp', 3],
    ]);
  });
});

describe.each(Object.entries(looks))('%s: deleting', (_, Look) => {
  it('names the whole system and every planet that goes with it', () => {
    theirSystem(several());
    choose({ kind: 'system', id: 'sys-1', planetId: 'p2' }, true);
    show(Look);
    expect(screen.queryByRole('button', { name: /delete.*planet/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /delete the vhal system/i }));
    expect(data().systems.some((s) => s.id === 'sys-1')).toBe(true);
    const dialog = within(screen.getByRole('dialog', { hidden: true }));
    expect(dialog.getByText(/Vhal, Ord Vaxal and Teth Minor/)).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Delete the system', hidden: true }));
    expect(data().systems.some((s) => s.id === 'sys-1')).toBe(false);
    expect(ui().toast?.message).toContain('system');
  });

  it('asks again when a planet was added while the question was open', () => {
    theirSystem(several());
    choose({ kind: 'system', id: 'sys-1' }, true);
    show(Look);
    fireEvent.click(screen.getByRole('button', { name: /delete the vhal system/i }));
    theirSystem({ planets: [...several().planets!, planet('p4', 'Late Arrival')] });
    fireEvent.click(screen.getByRole('button', { name: 'Delete the system', hidden: true }));
    expect(data().systems.some((s) => s.id === 'sys-1')).toBe(true);
    expect(ui().question?.body).toContain('Late Arrival');
  });

  it('stays one step for a planet that is a place of its own', () => {
    choose({ kind: 'system', id: 'sys-1' }, true);
    show(Look);
    fireEvent.click(screen.getByRole('button', { name: /delete.*planet/i }));
    expect(data().systems.some((s) => s.id === 'sys-1')).toBe(false);
    expect(ui().question).toBeNull();
  });
});

describe.each(Object.entries(looks))('%s: control shares', (_, Look) => {
  const shares = { galactic_republic: 60, old_clans: 30, sith_empire: 10 };
  const open = () => {
    theirSystem({
      planets: [planet('p1', 'Vhal', { faction: 'galactic_republic', factionControl: shares })],
    });
    choose({ kind: 'system', id: 'sys-1' }, true);
    show(Look);
    if (Look === (Modern as Look)) {
      fireEvent.click(screen.getByRole('button', { name: 'Edit Who controls it' }));
    }
  };
  const slider = (name: RegExp | string) => screen.getByRole<HTMLInputElement>('slider', { name });

  it('keeps and shows a faction it does not know', () => {
    open();
    expect(slider(/Unknown faction.*old_clans/).value).toBe('30');
    fireEvent.change(slider('Galactic Republic'), { target: { value: '20' } });
    expect(system().planets[0].factionControl).toEqual({
      galactic_republic: 20,
      old_clans: 60,
      sith_empire: 20,
    });
  });

  it('never slides a faction off the planet, and removes one only when asked', () => {
    open();
    fireEvent.change(slider('Galactic Republic'), { target: { value: '100' } });
    expect(Object.keys(system().planets[0].factionControl!).sort()).toEqual([
      'galactic_republic',
      'old_clans',
      'sith_empire',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Sith Empire from this planet' }));
    expect(system().planets[0].factionControl).not.toHaveProperty('sith_empire');
    expect(system().planets[0].factionControl).toHaveProperty('old_clans');
  });
});

describe('control shares', () => {
  it('rounds a small share to at least one percent', () => {
    const next = normalizeFactionControl({
      current: { a: 50, b: 49, c: 1 },
      editedFaction: 'a',
      editedValue: 90,
      factionOrder: ['a', 'b'],
    });
    expect(next.c).toBe(1);
    expect(Object.values(next).reduce((sum, n) => sum! + n!, 0)).toBe(100);
  });

  it('leaves the marker to the first planet of a system with several', () => {
    theirSystem(several());
    data().updatePlanetStats('sys-1', 'p2', { faction: 'sith_empire' });
    expect(system().faction).toBe('neutral');
  });
});

describe('loading', () => {
  it('fails as a whole when the factions do not arrive, and a retry fetches them', async () => {
    db.loadFactions.mockRejectedValueOnce(new Error('offline'));
    await data().initializeData();
    expect(data().loadError).toBeTruthy();
    const clans: FactionConfig = {
      id: 'clans',
      label: 'Clans',
      markerColor: '#112233',
      barColor: '#112233',
      sortOrder: 9,
      isBuiltin: false,
    };
    db.loadFactions.mockResolvedValue([clans]);
    await data().initializeData();
    expect(data().loadError).toBeNull();
    expect(useFactionStore.getState().getFactionById('clans')).toMatchObject({ label: 'Clans' });
  });
});

describe('factions', () => {
  const clans = {
    id: 'clans',
    label: 'Clans',
    markerColor: '#112233',
    barColor: '#445566',
    sortOrder: 9,
    isBuiltin: false,
  };
  const arrive = async (extra: Partial<FactionConfig> = {}) => {
    db.loadFactions.mockResolvedValue([{ ...clans, ...extra }]);
    await act(() => useFactionStore.getState().initializeFactions());
  };
  const share = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Update faction' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /^(Share it|Replace theirs)$/ })));
  };

  it('shares only what was changed in the form', async () => {
    await arrive();
    render(<FactionManager />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Clans' }));
    type(screen.getByRole('textbox', { name: 'Name' }), 'War Clans');
    await arrive({ barColor: '#abcdef' });
    expect(screen.getByLabelText<HTMLInputElement>('Bars and text').value).toBe('#abcdef');
    await share();
    expect(db.updateFactionInDb).toHaveBeenCalledWith(
      'clans',
      { label: 'War Clans' },
      { label: 'Clans' },
    );
    expect(db.upsertFaction).not.toHaveBeenCalled();
  });

  it('says so when someone else changed the same thing', async () => {
    await arrive();
    render(<FactionManager />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Clans' }));
    type(screen.getByRole('textbox', { name: 'Name' }), 'War Clans');
    await arrive({ label: 'Old Clans' });
    expect(screen.getByText(/Someone else changed the name to Old Clans/)).toBeTruthy();
  });

  it('does not bring back a faction someone else deleted', async () => {
    await arrive();
    db.loadFactions.mockResolvedValue([]);
    db.updateFactionInDb.mockResolvedValueOnce(false);
    const done = await useFactionStore.getState().updateFaction('clans', { label: 'War Clans' });
    expect(done).toBe(false);
    expect(db.upsertFaction).not.toHaveBeenCalled();
    expect(useFactionStore.getState().getFactionById('clans')).toBeUndefined();
  });
});

describe('older data', () => {
  it('names a faction and a lead ship it does not know instead of showing another', () => {
    theirFleet({ faction: 'old_clans', modelType: 'interdictor' as Fleet['modelType'] });
    choose({ kind: 'fleet', id: 'fleet-1' }, true);
    show(Console);
    const faction = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Faction' });
    const lead = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Lead ship' });
    expect(faction.selectedOptions[0].text).toContain('Unknown faction');
    expect(lead.selectedOptions[0].text).toContain('Unknown ship');
    expect(data().pendingChanges).toEqual([]);
  });
});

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
vi.mock('../src/components/map/builders/ShipPreview', () => ({
  ShipPreview: () => null,
  LivePreviews: ({ children }: { children: unknown }) => children,
}));

import Builder from '../src/components/map/builders/Builder';
import Console from '../src/components/map/console/Console';
import {
  cancelMarkerMove,
  commitMarkerMove,
  designPlanet,
  outfitFleet,
  previewMarkerMove,
  remove,
  setControl,
  setDown,
  startMoving,
} from '../src/components/map/core/actions';
import { editFleet as edit, editPlanet as editOn } from '../src/components/map/core/edits';
import { FactionManager } from '../src/components/map/core/FactionManager';
import { FleetShipsFields, NotablePlacesField } from '../src/components/map/core/editors';
import { QuestionHost, ToastHost } from '../src/components/map/core/overlays';
import { dbToFleet, dbToSystem, type DbFleet, type DbSystem } from '../src/data/supabaseStorage';
import { choose, resolveSelection } from '../src/components/map/core/selection';
import Modern from '../src/components/map/modern/Modern';
import { landing } from '../src/components/map/scene/mapView';
import { useFactionStore } from '../src/store/factionStore';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';
import { useGalaxySelectionStore } from '../src/store/galaxySelectionStore';
import { useGalaxyUIStore } from '../src/store/galaxyUIStore';
import { escortModels, leadModel } from '../src/utils/fleetComposition';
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
const editFleet: typeof edit = (...args) => act(() => edit(...args));
const editPlanet: typeof editOn = (...args) => act(() => editOn(...args));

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
  useGalaxyUIStore.setState(useGalaxyUIStore.getInitialState(), true);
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

describe.each(Object.entries(looks))('%s: planets and the year', (_, Look) => {
  it('asks when the record changed on both sides', () => {
    choose({ kind: 'system', id: 'sys-1' }, true);
    show(Look);
    const field = openField(Look, 'Planetary record');
    type(field, 'My record');
    theirSystem({ planets: [planet('p1', 'Vhal', { description: 'Their record' })] });
    fireEvent.blur(field);
    expect(system().planets[0].description).toBe('My record');
    expect(data().conflicts).toMatchObject([{ id: 'sys-1' }]);
  });

  it('asks when the year changed on both sides', () => {
    choose({ kind: 'fleet', id: 'fleet-1' }, true);
    show(Look);
    if (Look === (Modern as Look)) {
      fireEvent.click(screen.getByRole('button', { name: /^Year .* ATC$/ }));
    }
    const field = screen.getByRole('textbox', { name: 'Year' });
    type(field, '250');
    act(() => data().applyRemoteYear(data().currentYear + 1));
    fireEvent.blur(field);
    expect(data().conflicts).toMatchObject([{ kind: 'timeline' }]);
  });
});

describe('numbers and lists', () => {
  const Ships = () => (
    <FleetShipsFields
      fleet={useGalaxyDataStore((s) => s.fleets.find((f) => f.id === 'fleet-1')!)}
    />
  );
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

  it('keeps a typed number with its own ship when another one is removed', () => {
    const ship = (name: string, quantity: number) => ({
      catalogId: `custom-${name}`,
      name,
      shipClass: 'Frigate',
      modelType: null,
      quantity,
      isCustomEntry: true,
    });
    theirFleet({ composition: [ship('Lancer', 2), ship('Wasp', 3)] });
    render(<Ships />);
    const field = screen.getByRole('textbox', { name: 'Wasp count' });
    type(field, '9');
    theirFleet({ composition: [ship('Wasp', 3), ship('Hornet', 5)] });
    fireEvent.blur(field);
    expect(fleet().composition?.map((e) => [e.name, e.quantity])).toEqual([
      ['Wasp', 9],
      ['Hornet', 5],
    ]);
  });

  it('does not hand a typed number to a ship of another class', () => {
    const wasp = (shipClass: string) => ({
      ...{ catalogId: 'old-wasp', name: 'Wasp', modelType: null, quantity: 2, isCustomEntry: true },
      shipClass,
    });
    theirFleet({ composition: [wasp('Frigate'), wasp('Destroyer')] });
    render(<Ships />);
    const [frigate] = screen.getAllByRole('textbox', { name: 'Wasp count' });
    type(frigate, '10');
    theirFleet({ composition: [wasp('Destroyer')] });
    fireEvent.blur(frigate);
    expect(fleet().composition).toEqual([wasp('Destroyer')]);
  });

  it('takes one ship away from a number beyond the usual limit, not thousands', () => {
    theirFleet({ composition: undefined, shipCount: 110_000 });
    render(<Ships />);
    fireEvent.click(screen.getByRole('button', { name: 'Ships in total: less' }));
    expect(fleet().shipCount).toBe(109_999);
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Ships in total: more' }).disabled,
    ).toBe(true);
    const field = screen.getByRole('textbox', { name: 'Ships in total' });
    type(field, '105000');
    fireEvent.blur(field);
    expect(fleet().shipCount).toBe(105_000);
    type(field, '99999999');
    fireEvent.blur(field);
    expect(fleet().shipCount).toBe(105_000);
  });

  it('counts at least the ships it knows of, and the uncounted ones as before', () => {
    const [ship] = FLEET.composition!;
    const uncounted = { ...ship, catalogId: 'old', name: 'Old', quantity: undefined as never };
    theirFleet({ composition: [ship, uncounted], shipCount: 20 });
    render(<Ships />);
    const field = screen.getByRole('textbox', { name: 'Valor-class Cruiser count' });
    const set = (value: string) => {
      type(field, value);
      fireEvent.blur(field);
      return fleet().shipCount;
    };
    expect(set('800')).toBe(808);
    expect(set('80')).toBe(88);
    // Those eight are part of the total already.
    const other = screen.getByRole('textbox', { name: 'Old count' });
    type(other, '5');
    fireEvent.blur(other);
    expect(fleet().shipCount).toBe(85);
    theirFleet({ composition: [{ ...ship, quantity: 80 }, uncounted], shipCount: 20 });
    act(() => data().revertChange('fleet', 'fleet-1'));
    expect(fleet().shipCount).toBe(80);
  });

  it('takes back one tag at a time', () => {
    theirSystem({ planets: [planet('p1', 'Vhal', { notable: ['A', 'B', 'C'] })] });
    render(<Places />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove B' }));
    act(() => data().undo());
    expect(system().planets[0].notable).toEqual(['B', 'C']);
  });

  it('says that a ship list replaces a total nobody listed', () => {
    theirFleet({ composition: undefined, shipCount: 42 });
    render(<Ships />);
    expect(screen.getByText(/42 ships .*no list/)).toBeTruthy();
  });
});

describe('keeping your own work after someone else saved', () => {
  const ship = (name: string, quantity: number, catalogId = name) => ({
    ...{ catalogId, name, shipClass: 'Frigate', modelType: null, isCustomEntry: true },
    quantity,
  });
  const list = () => fleet().composition?.map((e) => [e.name, e.quantity]);
  const keep = () => act(() => data().resolveConflict(data().conflicts[0], 'local'));

  it('adds up what both did to the ships', () => {
    theirFleet({ composition: [ship('Valor', 12), ship('B', 5), ship('D', 1)] });
    editFleet(fleet(), { composition: [ship('Valor', 13), ship('B', 5), ship('E', 2)] });
    theirFleet({ composition: [ship('Valor', 12), ship('D', 4), ship('C', 20)] });
    show(Modern);
    expect(screen.getByText(/puts your changes on top/)).toBeTruthy();
    expect(screen.queryByText(/whole ship list/)).toBeNull();
    keep();
    expect(list()).toEqual([['Valor', 13], ['C', 20], ['E', 2]]); // prettier-ignore
    expect(fleet().shipCount).toBe(35);
    act(() => data().undo());
    expect(list()).toEqual([['Valor', 12], ['D', 4], ['C', 20]]); // prettier-ignore
    expect(data().pendingChanges).toEqual([]);
  });

  it.each(Object.entries(looks))(
    '%s says so when it can only replace the whole ship list',
    (_, Look) => {
      const twice = [ship('Wasp', 2, 'old'), ship('Wasp', 3, 'old')];
      theirFleet({ composition: twice });
      editFleet(fleet(), { composition: [ship('Wasp', 9, 'old'), twice[1]] });
      choose({ kind: 'fleet', id: 'fleet-1' }, true);
      show(Look);
      theirFleet({ composition: [...twice, ship('C', 20)] });
      expect(screen.getByText(/your whole ship list replaces theirs/)).toBeTruthy();
      keep();
      expect(list()).toEqual([['Wasp', 9], ['Wasp', 3]]); // prettier-ignore
    },
  );

  it('asks nothing extra about such a list when only one of them changed it', () => {
    const twice = [ship('Wasp', 2, 'old'), ship('Wasp', 3, 'old')];
    theirFleet({ composition: twice });
    editFleet(fleet(), { commander: 'Mine' });
    theirFleet({ composition: [...twice, ship('C', 20)] });
    show(Modern);
    expect(screen.queryByText(/whole ship list/)).toBeNull();
    keep();
    expect(list()).toHaveLength(3);
  });

  it('puts tags of both together', () => {
    const tags = (...notable: string[]) => ({ planets: [planet('p1', 'Vhal', { notable })] });
    theirSystem(tags('A', 'B', 'B'));
    editPlanet(system().planets[0], { notable: ['A', 'B', 'Mine'] });
    theirSystem(tags('A', 'B', 'B', 'Theirs'));
    keep();
    expect(system().planets[0].notable).toEqual(['A', 'B', 'Theirs', 'Mine']);
  });

  it('leaves the choice of who controls a planet to whoever made it', () => {
    const held = (faction: string, sith: number) => ({
      planets: [
        planet('p1', 'Vhal', {
          faction,
          factionControl: { sith_empire: sith, neutral: 100 - sith },
        }),
      ],
    });
    theirSystem(held('sith_empire', 65));
    act(() => setControl(system().planets[0], 'neutral', 30));
    theirSystem(held('contested', 65));
    keep();
    expect(system().planets[0]).toMatchObject({
      faction: 'contested',
      factionControl: { sith_empire: 70, neutral: 30 },
    });
    // Without such a choice the planet goes to whoever holds the most by now.
    act(() => data().revertChange('system', 'sys-1'));
    theirSystem(held('sith_empire', 65));
    act(() => setControl(system().planets[0], 'hutt_cartel', 45));
    expect(system().planets[0].faction).toBe('hutt_cartel');
    theirSystem(held('sith_empire', 95));
    keep();
    expect(system().planets[0]).toMatchObject({
      faction: 'sith_empire',
      factionControl: { sith_empire: 52, neutral: 3, hutt_cartel: 45 },
    });
  });

  it('keeps a controller that was picked after the shares had moved the planet', () => {
    const held = (faction: string, sith: number) => ({
      planets: [
        planet('p1', 'Vhal', {
          faction,
          factionControl: { sith_empire: sith, neutral: 100 - sith },
        }),
      ],
    });
    theirSystem(held('sith_empire', 65));
    act(() => setControl(system().planets[0], 'neutral', 70));
    expect(system().planets[0].faction).toBe('neutral');
    editPlanet(system().planets[0], { faction: 'sith_empire' });
    theirSystem(held('sith_empire', 60));
    keep();
    expect(system().planets[0]).toMatchObject({
      faction: 'sith_empire',
      factionControl: { sith_empire: 30, neutral: 70 },
    });
  });

  it('does not put back a value that was changed and changed back', () => {
    editFleet(fleet(), { name: 'X' });
    editFleet(fleet(), { name: 'Dawn' });
    editFleet(fleet(), { commander: 'Mine' });
    theirFleet({ name: 'Dusk' });
    keep();
    expect(fleet()).toMatchObject({ name: 'Dusk', commander: 'Mine' });
    act(() => data().undo());
    expect(fleet()).toMatchObject({ name: 'Dusk', commander: 'Old Commander' });
  });

  it('keeps the height someone gave it', () => {
    commitMarkerMove('fleet', 'fleet-1', { x: 8, z: 7 }, { x: 5, z: 5 });
    theirFleet({ position: new THREE.Vector3(1, 9, 1) });
    keep();
    expect(fleet().position).toMatchObject({ x: 8, y: 9, z: 7 });
  });

  it('says that a planet is gone for as long as work on it waits, and no longer', () => {
    const two = [planet('p1', 'Vhal'), planet('p2', 'Ord')];
    theirSystem({ planets: two });
    editPlanet(two[0], { climate: 'Cold' });
    theirSystem({ planets: [two[0]] });
    expect(data().conflicts[0].deleted).toBe(false);
    editPlanet(two[1], { description: 'Work' });
    expect(data().conflicts[0].deleted).toBe(true);
    keep();
    expect(system().planets[1].description).toBe('Work');
    act(() => data().undo());
    expect(data().conflicts[0].deleted).toBe(false);
    keep();
    expect(system().planets).toMatchObject([{ id: 'p1', climate: 'Cold' }]);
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

  it('goes back to where it was when it is let go right there', () => {
    previewMarkerMove('fleet', 'fleet-1', { x: 20, z: 20 });
    commitMarkerMove('fleet', 'fleet-1', { x: 5, z: 5 }, { x: 5, z: 5 });
    expect(fleet().position).toMatchObject({ x: 5, z: 5 });
    expect(data().pendingChanges).toEqual([]);
  });

  it('goes back to where it now is when the move is called off', () => {
    previewMarkerMove('system', 'sys-1', { x: 20, z: 20 });
    theirSystem({ position: new THREE.Vector3(50, 3, 50) });
    previewMarkerMove('system', 'sys-1', { x: 25, z: 25 });
    cancelMarkerMove('system', 'sys-1');
    expect(system().position).toMatchObject({ x: 50, z: 50 });
    expect(data().pendingChanges).toEqual([]);
  });

  it('starts from where it is now, not from where an open menu saw it', async () => {
    const seen = resolveSelection({ kind: 'fleet', id: 'fleet-1' })!;
    theirFleet({ position: new THREE.Vector3(70, 0, 70) });
    startMoving(seen);
    landing.point = { x: 1, z: 1 };
    await setDown();
    expect(fleet().position).toMatchObject({ x: 1, z: 1 });
    expect(data().conflicts).toEqual([]);
  });

  it('says so when it is no longer there', () => {
    act(() => data().applyRemoteSystemDelete('sys-1'));
    expect(commitMarkerMove('system', 'sys-1', { x: 1, z: 1 }, { x: 10, z: 10 })).toBe(false);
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
  // Pressing the button does nothing here: this page simulation rejects a slider's rounded value,
  // which browsers accept.
  const applyDesign = () => {
    fireEvent.submit(screen.getByRole('button', { name: 'Use this design' }).closest('form')!);
    expect(ui().builder).toBeNull();
  };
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

  it('asks when a number was typed over one that someone else was changing', () => {
    outfitFleet(fleet());
    render(<Open />);
    const field = screen.getByRole('textbox', { name: 'Valor-class Cruiser count' });
    type(field, '20');
    theirFleet({ composition: [{ ...FLEET.composition![0], quantity: 14 }] });
    fireEvent.blur(field);
    fireEvent.click(screen.getByRole('button', { name: 'Use this fleet' }));
    expect(fleet().shipCount).toBe(20);
    expect(data().conflicts).toMatchObject([{ id: 'fleet-1' }]);
  });

  it('does not ask when both made the same change', () => {
    outfitFleet(fleet());
    render(<Open />);
    type(screen.getByRole('textbox', { name: 'Commander' }), 'New Commander');
    theirFleet({ commander: 'New Commander' });
    fireEvent.click(screen.getByRole('button', { name: 'Use this fleet' }));
    expect(data().pendingChanges).toEqual([]);
    expect(data().conflicts).toEqual([]);
  });

  it('keeps a total that has no ship list when something else is changed', () => {
    theirFleet({ composition: undefined, shipCount: 42 });
    outfitFleet(fleet());
    render(<Open />);
    type(screen.getByRole('textbox', { name: 'Commander' }), 'My Commander');
    fireEvent.click(screen.getByRole('button', { name: 'Use this fleet' }));
    expect(fleet()).toMatchObject({ commander: 'My Commander', shipCount: 42 });
    expect(data().pendingChanges[0].fields).toEqual(['commander']);
  });

  it('follows a new look for a planet nobody has restyled here', () => {
    designPlanet(system().planets[0]);
    render(<Open />);
    const { appearance } = ui().builder!.draft as { appearance: Planet['appearance'] };
    const theirs = { ...appearance!, colorLow: '#123456' };
    theirSystem({ planets: [planet('p1', 'Vhal', { appearance: theirs })] });
    expect(screen.getByLabelText<HTMLInputElement>('Lowland').value).toBe('#123456');
    applyDesign();
    expect(system().planets[0].appearance).toEqual(theirs);
    expect(data().pendingChanges).toEqual([]);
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
    applyDesign();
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
    applyDesign();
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

  it('shows the stored total when nobody counted one of its ships', () => {
    const [ship] = FLEET.composition!;
    const uncounted = { ...ship, catalogId: 'republic-frigate', quantity: undefined as never };
    theirFleet({ composition: [ship, uncounted], shipCount: 20 });
    outfitFleet(fleet());
    render(<Open />);
    expect(screen.getByText('20 ships')).toBeTruthy();
    // The others stay part of it for as long as that ship has no number.
    fireEvent.click(screen.getByRole('button', { name: 'Valor-class Cruiser count: more' }));
    expect(screen.getByText('21 ships')).toBeTruthy();
    fireEvent.submit(screen.getByRole('button', { name: 'Use this fleet' }).closest('form')!);
    expect(fleet().shipCount).toBe(21);
  });

  it('keeps the keyboard where a ship was added or taken away', async () => {
    const own = { catalogId: 'custom-a', shipClass: 'Frigate', modelType: null, quantity: 1 };
    theirFleet({
      composition: [
        { ...own, name: 'First', isCustomEntry: true },
        { ...own, catalogId: 'custom-b', name: 'Second', isCustomEntry: true },
      ],
    });
    outfitFleet(fleet());
    render(<Open />);
    const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 5))));
    const press = async (name: string) => {
      const button = screen.getByRole('button', { name });
      button.focus();
      fireEvent.click(button);
      await settle();
      return document.activeElement?.getAttribute('aria-label');
    };
    expect(await press('Add Valor-class Cruiser')).toBe('Valor-class Cruiser count: more');
    expect(await press('Valor-class Cruiser count: less')).toBe('Add Valor-class Cruiser');
    expect(await press('Remove First')).toBe('Remove Second');
    await press('Remove Second');
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Ship name' }));

    // Typing a zero and going on to something else does not pull anyone back.
    await press('Add Valor-class Cruiser');
    const counter = screen.getByRole('textbox', { name: 'Valor-class Cruiser count' });
    counter.focus();
    fireEvent.change(counter, { target: { value: '0' } });
    screen.getByRole('textbox', { name: 'Name' }).focus();
    await settle();
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' }));
    expect(screen.getByRole('button', { name: 'Add Valor-class Cruiser' })).toBeTruthy();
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
  /** Modern has these on pages of their own. */
  const turnTo = (page: string) => {
    if (Look === (Modern as Look)) fireEvent.click(screen.getByRole('tab', { name: page }));
  };

  it('names the whole system and every planet that goes with it', () => {
    theirSystem(several());
    choose({ kind: 'system', id: 'sys-1', planetId: 'p2' }, true);
    show(Look);
    turnTo('On the map');
    expect(screen.queryByRole('button', { name: /delete.*planet/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /delete the vhal system/i }));
    expect(data().systems.some((s) => s.id === 'sys-1')).toBe(true);
    const dialog = within(screen.getByRole('dialog', { hidden: true }));
    expect(dialog.getByText(/Vhal, Ord Vaxal and Teth Minor/)).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Delete the system', hidden: true }));
    expect(data().systems.some((s) => s.id === 'sys-1')).toBe(false);
    expect(ui().toast?.message).toContain('system');
  });

  it('says that moving one of several planets moves them all', () => {
    theirSystem(several());
    choose({ kind: 'system', id: 'sys-1', planetId: 'p2' }, true);
    show(Look);
    turnTo('On the map');
    fireEvent.click(screen.getByRole('button', { name: 'Move the system' }));
    expect(ui().placement).toMatchObject({ kind: 'move', id: 'sys-1', name: 'Vhal system' });
  });

  it('offers the marker colour only on the planet it belongs to', () => {
    theirSystem(several());
    choose({ kind: 'system', id: 'sys-1', planetId: 'p2' }, true);
    show(Look);
    turnTo('The world');
    expect(screen.queryByLabelText('Marker colour')).toBeNull();
    act(() => choose({ kind: 'system', id: 'sys-1', planetId: 'p1' }, true));
    turnTo('The world');
    expect(screen.getByLabelText('Marker colour')).toBeTruthy();
  });

  it('asks again when a planet was added while the question was open', () => {
    theirSystem(several());
    choose({ kind: 'system', id: 'sys-1' }, true);
    show(Look);
    turnTo('On the map');
    fireEvent.click(screen.getByRole('button', { name: /delete the vhal system/i }));
    theirSystem({ planets: [...several().planets!, planet('p4', 'Late Arrival')] });
    fireEvent.click(screen.getByRole('button', { name: 'Delete the system', hidden: true }));
    expect(data().systems.some((s) => s.id === 'sys-1')).toBe(true);
    expect(ui().question?.body).toContain('Late Arrival');
  });

  it('stays one step for a planet that is a place of its own', () => {
    choose({ kind: 'system', id: 'sys-1' }, true);
    show(Look);
    turnTo('On the map');
    fireEvent.click(screen.getByRole('button', { name: /delete.*planet/i }));
    expect(data().systems.some((s) => s.id === 'sys-1')).toBe(false);
    expect(ui().question).toBeNull();
  });
});

it('asks about planets that were added while a menu was open', () => {
  const seen = resolveSelection({ kind: 'system', id: 'sys-1' })!;
  theirSystem(several());
  act(() => remove(seen));
  expect(data().systems.some((s) => s.id === 'sys-1')).toBe(true);
  expect(ui().question?.body).toContain('Ord Vaxal');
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

  it('leaves a tied planet with whoever has it, and the last holder in place', () => {
    theirSystem({
      planets: [
        planet('p1', 'Vhal', {
          faction: 'sith_empire',
          factionControl: { galactic_republic: 40, sith_empire: 60 },
        }),
      ],
    });
    choose({ kind: 'system', id: 'sys-1' }, true);
    show(Look);
    if (Look === (Modern as Look)) {
      fireEvent.click(screen.getByRole('button', { name: 'Edit Who controls it' }));
    }
    fireEvent.change(slider('Galactic Republic'), { target: { value: '50' } });
    expect(system().planets[0].faction).toBe('sith_empire');
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove Galactic Republic from this planet' }),
    );
    expect(system().planets[0].factionControl).toEqual({ sith_empire: 100 });
    expect(screen.queryByRole('button', { name: /^Remove .* from this planet$/ })).toBeNull();
  });
});

describe.each(Object.entries(looks))('%s: who controls a shared planet', (_, Look) => {
  const open = (faction: string, factionControl: Record<string, number>) => {
    theirSystem({ faction, planets: [planet('p1', 'Vhal', { faction, factionControl })] });
    choose({ kind: 'system', id: 'sys-1' }, true);
    show(Look);
    if (Look === (Modern as Look)) {
      fireEvent.click(screen.getByRole('button', { name: 'Edit Who controls it' }));
    }
  };
  const halves = { galactic_republic: 50, sith_empire: 50 };
  const held = () => system().planets[0];
  const slide = (name: string, value: string) =>
    fireEvent.change(screen.getByRole('slider', { name }), { target: { value } });
  const add = (value: string) =>
    fireEvent.change(screen.getByRole('combobox', { name: 'Add a faction to this planet' }), {
      target: { value },
    });
  const takeOff = (name: string) =>
    fireEvent.click(screen.getByRole('button', { name: `Remove ${name} from this planet` }));
  const owner = () => screen.getByRole<HTMLSelectElement>('combobox', { name: 'Controlled by' });
  const pick = (value: string) => fireEvent.change(owner(), { target: { value } });

  it('stays contested through every change to the shares', () => {
    open('contested', halves);
    slide('Sith Empire', '70');
    expect(held()).toMatchObject({
      faction: 'contested',
      factionControl: { galactic_republic: 30, sith_empire: 70 },
    });
    add('hutt_cartel');
    expect(held().factionControl).toHaveProperty('hutt_cartel', 10);
    expect(held().faction).toBe('contested');
    takeOff('Hutt Cartel');
    takeOff('Galactic Republic');
    expect(held()).toMatchObject({ faction: 'contested', factionControl: { sith_empire: 100 } });
    // The marker on the map follows its planet.
    expect(system().faction).toBe('contested');
  });

  it('goes to the owner an admin picks, and can be contested again', () => {
    open('contested', halves);
    expect(owner().value).toBe('contested');
    pick('sith_empire');
    expect(held()).toMatchObject({ faction: 'sith_empire', factionControl: halves });
    // From here on the largest holder controls it.
    slide('Galactic Republic', '60');
    expect(held().faction).toBe('galactic_republic');
    pick('contested');
    expect(held()).toMatchObject({
      faction: 'contested',
      factionControl: { galactic_republic: 60, sith_empire: 40 },
    });
    slide('Sith Empire', '80');
    expect(held().faction).toBe('contested');
    expect(system().faction).toBe('contested');
  });

  it('says who controls the planet and why', () => {
    open('contested', halves);
    expect(screen.getByText(/Contested holds no share.*keeps the planet/)).toBeTruthy();
    expect(screen.queryByText(/Whoever holds the most/)).toBeNull();
    pick('sith_empire');
    expect(screen.getByText(/Whoever holds the most controls the planet/)).toBeTruthy();
    expect(screen.queryByText(/holds no share/)).toBeNull();
  });

  it('does not offer the planet to someone the next change would take it from', () => {
    open('contested', { galactic_republic: 60, sith_empire: 40 });
    const choice = (name: RegExp) =>
      within(owner()).getByRole<HTMLOptionElement>('option', { name });
    expect(choice(/Sith Empire/).disabled).toBe(true);
    expect(choice(/Galactic Republic/).disabled).toBe(false);
    expect(choice(/Hutt Cartel/).disabled).toBe(false);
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
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: /^(Share it|Replace theirs)$/ })),
    );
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

  it('takes back a yes that was given before someone else changed the same thing', async () => {
    await arrive();
    render(<FactionManager />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Clans' }));
    type(screen.getByRole('textbox', { name: 'Name' }), 'War Clans');
    fireEvent.click(screen.getByRole('button', { name: 'Update faction' }));
    expect(screen.getByRole('button', { name: 'Share it' })).toBeTruthy();
    await arrive({ label: 'Old Clans' });
    expect(screen.queryByRole('button', { name: 'Share it' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Update faction' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Replace theirs' })));
    expect(db.updateFactionInDb).toHaveBeenCalledWith(
      'clans',
      { label: 'War Clans' },
      { label: 'Old Clans' },
    );
  });

  it('counts typing an old name back over a newer one as a change', async () => {
    await arrive();
    render(<FactionManager />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Clans' }));
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' });
    type(field, 'Clansmen');
    type(field, 'Clans');
    await arrive({ label: 'Old Clans' });
    expect(field.value).toBe('Old Clans');
    type(field, 'Clans');
    expect(field.value).toBe('Clans');
    await share();
    expect(db.updateFactionInDb).toHaveBeenCalledWith(
      'clans',
      { label: 'Clans' },
      { label: 'Old Clans' },
    );
  });

  it('names the clash, not the connection, when sharing finds a newer name', async () => {
    await arrive();
    render(<FactionManager />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Clans' }));
    type(screen.getByRole('textbox', { name: 'Name' }), 'War Clans');
    // Their change is in the database, but the news of it has not arrived here yet.
    db.loadFactions.mockResolvedValue([{ ...clans, label: 'Old Clans' }]);
    db.updateFactionInDb.mockResolvedValueOnce(false);
    await share();
    expect(screen.getByText(/Someone else changed the name to Old Clans/)).toBeTruthy();
    expect(screen.queryByText(/Check your connection/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Update faction' }));
    expect(screen.getByRole('button', { name: 'Replace theirs' })).toBeTruthy();
    expect(screen.queryByText(/Check your connection/)).toBeNull();
  });

  it('says why the form went when someone else deleted the faction', async () => {
    await arrive();
    render(<FactionManager />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Clans' }));
    db.loadFactions.mockResolvedValue([]);
    await act(() => useFactionStore.getState().initializeFactions());
    expect(ui().toast?.message).toBe('Someone else deleted Clans');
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
    theirFleet({ faction: 'old_clans', modelType: 'star_forge' as Fleet['modelType'] });
    choose({ kind: 'fleet', id: 'fleet-1' }, true);
    show(Console);
    const faction = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Faction' });
    const lead = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Lead ship' });
    expect(faction.selectedOptions[0].text).toContain('Unknown faction');
    expect(lead.selectedOptions[0].text).toContain('Unknown ship');
    expect(data().pendingChanges).toEqual([]);
  });

  it('shows ships without a number, and counts from there', () => {
    const unknown = { ...FLEET.composition![0], quantity: undefined as unknown as number };
    theirFleet({ composition: [unknown], shipCount: 7 });
    choose({ kind: 'fleet', id: 'fleet-1' }, true);
    show(Console);
    fireEvent.click(screen.getByRole('switch', { name: 'Edit' }));
    expect(screen.getByText('Unknown')).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: 'Edit' }));
    const field = screen.getByRole<HTMLInputElement>('textbox', {
      name: 'Valor-class Cruiser count',
    });
    expect(field.value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Valor-class Cruiser count: more' }));
    expect(fleet().composition?.[0].quantity).toBe(1);
    expect(escortModels([unknown, unknown], 'valor')).toEqual(['valor']);
    expect(leadModel([unknown, { ...unknown, modelType: 'sith', quantity: 2 }], '')).toBe('sith');
  });

  it('loads rows with empty places in their lists', () => {
    const row = { position_x: 1, position_y: 0, position_z: 1, updated_at: 'x', created_by: null };
    const loaded = dbToSystem({
      ...row,
      id: 'old',
      name: 'Old',
      planets: [null, { name: 'Two', climate: ['hot', 'dry'] }],
    } as unknown as DbSystem);
    expect(loaded.planets).toMatchObject([
      { id: 'old-planet-2', name: 'Two', climate: 'hot, dry' },
    ]);
    const ships = { ...row, id: 'f', name: 'F', faction: 'neutral', ship_count: 9 };
    const old = dbToFleet({ ...ships, composition: [null] } as unknown as DbFleet);
    expect(old).toMatchObject({ shipCount: 9, composition: undefined });
  });

  it('shows a system without planets as a system, and gives it none', () => {
    theirSystem({ planets: [] });
    choose({ kind: 'system', id: 'sys-1' }, true);
    for (const Look of [Modern, Console]) {
      show(Look as Look);
      expect(screen.getAllByText(/0 planets/).length).toBeGreaterThan(0);
      cleanup();
    }
    act(() => data().renameCustomSystem('sys-1', 'Ord'));
    act(() => data().updateCustomSystemMarkerSize('sys-1', 3));
    expect(system()).toMatchObject({ name: 'Ord', markerSize: 3, planets: [] });
  });

  it('shows who controls a planet whose list of shares is empty', () => {
    theirSystem({ planets: [planet('p1', 'Vhal', { factionControl: {} })] });
    choose({ kind: 'system', id: 'sys-1' }, true);
    show(Console);
    expect(screen.getByRole<HTMLInputElement>('slider', { name: 'Neutral' }).value).toBe('100');
  });
});

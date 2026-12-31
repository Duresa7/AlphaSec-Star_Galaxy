import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Fleet, FleetShipEntry, Planet, StarSystem } from '../src/types';

/*
 * What "Keep mine" comes to when two people changed the same thing, case by case. The rules are at
 * the top of src/store/mapMerge.ts, and tests/severalPeople.test.ts plays them at random.
 */

vi.mock('@/lib/supabase', () => ({ supabase: null, supabaseConfigured: false }));
vi.mock('../src/components/map/builders/Stage', () => ({
  FleetStage: () => null,
  PlanetStage: () => null,
}));
vi.mock('../src/components/map/builders/ShipPreview', () => ({
  ShipPreview: () => null,
  LivePreviews: ({ children }: { children: unknown }) => children,
}));

import Builder from '../src/components/map/builders/Builder';
import {
  designPlanet,
  finishBuilder,
  outfitFleet,
  removeControl,
  setControl,
} from '../src/components/map/core/actions';
import { FleetShipsFields, ControlEditor } from '../src/components/map/core/editors';
import { useSaving } from '../src/components/map/core/saving';
import { DEFAULT_PLANET_APPEARANCE } from '../src/config/planetPresets';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';
import { useGalaxyUIStore } from '../src/store/galaxyUIStore';
import { addOrIncrementCustomShipEntry } from '../src/utils/fleetComposition';

const data = () => useGalaxyDataStore.getState();
const ui = () => useGalaxyUIStore.getState();
let version = 0;
const stored = () => ({
  createdBy: 'someone',
  updatedAt: `2026-12-30T10:00:00.${String(++version).padStart(6, '0')}`,
});

const ship = (name: string, quantity: number | null, more = {}): FleetShipEntry => ({
  ...{ catalogId: `custom-${name}`, name, shipClass: 'Frigate', modelType: null },
  isCustomEntry: true,
  quantity: quantity as number,
  ...more,
});
const VALOR: FleetShipEntry = {
  catalogId: 'republic-valor',
  name: 'Valor-class Cruiser',
  shipClass: 'Cruiser',
  modelType: 'valor',
  quantity: 12,
};
const FLEET: Fleet = {
  ...{ id: 'fleet-1', name: 'Dawn', faction: 'neutral', commander: 'Old', isCustom: true },
  position: new THREE.Vector3(5, 0, 5),
  shipCount: 12,
  modelType: 'valor',
  composition: [VALOR],
};
const PLANET: Planet = {
  ...{ id: 'p1', systemId: 'sys-1', name: 'Vhal', type: 'terrestrial', radius: 1 },
  position: new THREE.Vector3(),
  faction: 'sith_empire',
  description: 'Record',
};
const SYSTEM: StarSystem = {
  ...{ id: 'sys-1', name: 'Vhal', faction: 'sith_empire', starType: 'white', importance: 'minor' },
  ...{ description: '', region: 'unknown_regions', isCustom: true, planets: [PLANET] },
  position: new THREE.Vector3(10, 3, 10),
};

/** The shared version, as it arrives when somebody saves. */
const theirFleet = (extra: Partial<Fleet>) =>
  act(() => data().applyRemoteFleetUpsert({ ...FLEET, ...extra, stored: stored() }));
const theirPlanet = (extra: Partial<Planet>) =>
  act(() =>
    data().applyRemoteSystemUpsert({
      ...SYSTEM,
      planets: [{ ...PLANET, ...extra }],
      stored: { ...stored(), planets: [] },
    }),
  );
const held = (faction: string, factionControl: Record<string, number>) => ({
  faction,
  factionControl,
});
const split = (sith: number) => ({ sith_empire: sith, neutral: 100 - sith });

const fleet = () => data().fleets.find((f) => f.id === 'fleet-1')!;
const planet = () => data().systems.find((s) => s.id === 'sys-1')!.planets[0];
const list = () => fleet().composition?.map((e) => [e.name, e.quantity]) ?? [];
const refit = (composition: FleetShipEntry[]) =>
  act(() => data().updateFleetStats('fleet-1', { composition }));
const addWasps = (quantityToAdd: number, name = 'Wasp') =>
  refit(
    addOrIncrementCustomShipEntry(fleet().composition ?? [], {
      name,
      shipClass: 'Frigate',
      quantityToAdd,
    }),
  );
const slide = (faction: string, share: number) => act(() => setControl(planet(), faction, share));
const pick = (faction: string) => act(() => data().updatePlanetStats('sys-1', 'p1', { faction }));
const keep = () => act(() => data().resolveConflict(data().conflicts[0], 'local'));
const question = () => renderHook(() => useSaving()).result.current?.detail ?? '';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
});

beforeEach(async () => {
  await data().discardAllChanges();
  useGalaxyDataStore.setState({ isLoading: false, loadError: null, conflicts: [] });
  useGalaxyUIStore.setState(useGalaxyUIStore.getInitialState(), true);
  theirFleet({});
  theirPlanet({});
});
afterEach(cleanup);

describe('a fleet that was open in the builder', () => {
  const Open = () => {
    const builder = useGalaxyUIStore((s) => s.builder);
    return builder && <Builder builder={builder} />;
  };
  const more = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Valor-class Cruiser count: more' }));
  const use = () => fireEvent.click(screen.getByRole('button', { name: 'Use this fleet' }));

  it('keeps the ships someone else brought in meanwhile, and leaves out what they took', () => {
    theirFleet({ composition: [VALOR, ship('Wasp', 5)], shipCount: 17 });
    outfitFleet(fleet());
    render(<Open />);
    more();
    theirFleet({ composition: [VALOR, ship('Nova', 20)], shipCount: 32 });
    use();
    expect(data().conflicts).toHaveLength(1);
    keep();
    expect(list()).toEqual([['Valor-class Cruiser', 13], ['Nova', 20]]); // prettier-ignore
    expect(fleet().shipCount).toBe(33);
    act(() => data().undo());
    expect(list()).toEqual([['Valor-class Cruiser', 12], ['Nova', 20]]); // prettier-ignore
  });

  it('says so when its ships cannot be matched one by one', () => {
    const twice = [ship('Wasp', 2, { registry: 'red' }), ship('Wasp', 3, { registry: 'blue' })];
    theirFleet({ composition: [VALOR, ...twice], shipCount: 17 });
    outfitFleet(fleet());
    render(<Open />);
    more();
    theirFleet({ composition: [VALOR, ...twice, ship('Nova', 20)], shipCount: 37 });
    use();
    expect(question()).toMatch(
      /their ships: 13 Valor-class Cruiser instead of 12, no Nova instead of 20, 18 ships in all instead of 37 ships\./,
    );
    keep();
    expect(fleet().shipCount).toBe(18);
  });

  it('takes a ship out once when both of them did', () => {
    theirFleet({ composition: [VALOR, ship('Wasp', 5), ship('Nova', 2)], shipCount: 19 });
    outfitFleet(fleet());
    render(<Open />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Wasp' }));
    theirFleet({ composition: [{ ...VALOR, quantity: 20 }, ship('Nova', 2)], shipCount: 22 });
    use();
    expect(data().conflicts).toHaveLength(1);
    keep();
    expect(list()).toEqual([['Valor-class Cruiser', 20], ['Nova', 2]]); // prettier-ignore
    expect(data().pendingChanges).toEqual([]);
  });

  it('asks when someone else changed a total without a list meanwhile', () => {
    theirFleet({ composition: undefined, shipCount: 90 });
    outfitFleet(fleet());
    render(<Open />);
    fireEvent.click(screen.getByRole('button', { name: 'Add Valor-class Cruiser' }));
    theirFleet({ composition: undefined, shipCount: 200 });
    use();
    expect(question()).toBe(
      'Keeping yours replaces their ships: 1 Valor-class Cruiser instead of none, 1 ship in all instead of 200 ships without a list. Any other changes of yours go on top of theirs. Saving waits for your choice.',
    );
    keep();
    expect(fleet().shipCount).toBe(1);
    act(() => data().undo());
    expect(fleet().shipCount).toBe(200);
  });

  it('takes over a newer total for as long as the ships are left alone', () => {
    theirFleet({ composition: undefined, shipCount: 90 });
    outfitFleet(fleet());
    render(<Open />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Mine' } });
    theirFleet({ composition: undefined, shipCount: 200 });
    expect(screen.getByText('200 ships')).toBeTruthy();
    use();
    expect(data().conflicts).toEqual([]);
    expect(fleet()).toMatchObject({ name: 'Mine', shipCount: 200 });
  });

  it('gives a number being typed to no other ship from the same line of the catalogue', () => {
    const [red, blue] = ['red', 'blue'].map((registry) => ({ ...VALOR, registry }));
    theirFleet({ composition: [red, blue], shipCount: 24 });
    outfitFleet(fleet());
    render(<Open />);
    const [field] = screen.getAllByRole('textbox', { name: 'Valor-class Cruiser count' });
    fireEvent.change(field, { target: { value: '99' } });
    theirFleet({ composition: [blue], shipCount: 12 });
    fireEvent.blur(field);
    use();
    expect(fleet().composition).toMatchObject([{ registry: 'blue', quantity: 12 }]);
  });

  it('goes on from a newer version it has followed', () => {
    outfitFleet(fleet());
    render(<Open />);
    theirFleet({ composition: [VALOR, ship('Nova', 20)], shipCount: 32 });
    more();
    use();
    expect(data().conflicts).toEqual([]);
    expect(list()).toEqual([['Valor-class Cruiser', 13], ['Nova', 20]]); // prettier-ignore
  });
});

describe('undoing after keeping one’s own', () => {
  it('leads back to exactly what is shared, whatever was tried before', () => {
    refit([]);
    addWasps(3, 'Nova');
    theirFleet({ composition: [VALOR, ship('Wasp', 20)], shipCount: 32 });
    keep();
    expect(list()).toEqual([['Wasp', 20], ['Nova', 3]]); // prettier-ignore
    act(() => data().undo());
    expect(list()).toEqual([['Valor-class Cruiser', 12], ['Wasp', 20]]); // prettier-ignore
    expect(data().pendingChanges).toEqual([]);
    expect(data().canUndo).toBe(false);
  });

  it('never brings back a split that was only tried', () => {
    theirPlanet(held('sith_empire', split(65)));
    act(() => data().updatePlanetStats('sys-1', 'p1', { description: 'Mine' }));
    slide('neutral', 40);
    slide('sith_empire', 65);
    theirPlanet(held('neutral', split(20)));
    keep();
    expect(planet()).toMatchObject({ ...held('neutral', split(20)), description: 'Mine' });
    act(() => data().undo());
    expect(planet()).toMatchObject({ ...held('neutral', split(20)), description: 'Record' });
    expect(data().canUndo).toBe(false);
  });

  it('takes back what was done since one step at a time', () => {
    act(() => data().updateFleetStats('fleet-1', { commander: 'Mine' }));
    theirFleet({ name: 'Dusk' });
    keep();
    addWasps(3);
    refit([]);
    act(() => data().undo());
    expect(list()).toEqual([['Valor-class Cruiser', 12], ['Wasp', 3]]); // prettier-ignore
    act(() => data().undo());
    expect(fleet()).toMatchObject({ commander: 'Mine', name: 'Dusk', shipCount: 12 });
    act(() => data().undo());
    expect(fleet()).toMatchObject({ commander: 'Old', name: 'Dusk' });
  });
});

it('asks nothing when someone else did all of it already', () => {
  act(() => data().updateFleetStats('fleet-1', { name: 'Dusk' }));
  theirFleet({ name: 'Dusk', commander: 'New' });
  expect(data().conflicts).toEqual([]);
  expect(data().pendingChanges).toEqual([]);
  expect(fleet()).toMatchObject({ name: 'Dusk', commander: 'New' });
});

it('still asks when the planet someone worked on is gone', () => {
  const other = { ...PLANET, id: 'p2', name: 'Ord' };
  const upsert = (planets: Planet[]) =>
    act(() =>
      data().applyRemoteSystemUpsert({
        ...SYSTEM,
        planets,
        stored: { ...stored(), planets: [] },
      }),
    );
  upsert([PLANET, other]);
  act(() => data().updatePlanetStats('sys-1', 'p2', { description: 'Mine' }));
  upsert([PLANET]);
  expect(data().conflicts).toMatchObject([{ deleted: true }]);
  expect(data().pendingChanges).toHaveLength(1);
});

describe('the question', () => {
  it('names every share that differs, and no other', () => {
    const shares = (hutt: number) => ({
      ...{ sith_empire: 50, neutral: 30 },
      ...{ hutt_cartel: hutt, galactic_republic: 20 - hutt },
    });
    theirPlanet(held('sith_empire', shares(10)));
    act(() => data().updatePlanetStats('sys-1', 'p1', { factionControl: shares(12) }));
    theirPlanet(held('sith_empire', shares(8)));
    expect(question()).toMatch(
      /^Keeping yours replaces the shares they gave Vhal: 12% Hutt Cartel instead of 8%, 8% Galactic Republic instead of 12%\. Any/,
    );
  });

  it('names every ship that differs, and tells ships of one name apart', () => {
    const fits = (a: number, b: number) => [
      ...Array.from({ length: 6 }, (_, i) => ship(`Same ${i}`, 1)),
      ...[ship('Wasp', a), ship('Wasp', b, { shipClass: 'Corvette' })],
      ...[ship('Twin', 1), ship('Twin', 1)],
    ];
    theirFleet({ composition: fits(5, 5), shipCount: 18 });
    refit(fits(6, 4));
    theirFleet({ composition: fits(4, 6), shipCount: 18 });
    expect(question()).toMatch(
      /^Keeping yours replaces their ships: 6 Wasp \(Frigate\) instead of 4, 4 Wasp \(Corvette\) instead of 6\. Any/,
    );
  });
});

it('replaces the look of a planet as a whole, and says so', () => {
  const look = (waterLevel: number, clouds: number) => ({
    appearance: { ...DEFAULT_PLANET_APPEARANCE, waterLevel, clouds },
  });
  theirPlanet(look(0.1, 0.1));
  designPlanet(planet());
  const { builder, setBuilder } = ui();
  if (builder?.kind !== 'planet') throw new Error('no builder');
  setBuilder({ ...builder, draft: { ...builder.draft, ...look(0.5, 0.1) } });
  theirPlanet({ ...look(0.1, 0.9), climate: 'Cold' });
  act(() => finishBuilder());
  expect(question()).toMatch(/^Keeping yours replaces the new look they gave Vhal\./);
  keep();
  expect(planet()).toMatchObject({ ...look(0.5, 0.1), climate: 'Cold' });
});

describe('the ships of a fleet and their total', () => {
  it('stay theirs, with or without a list, when only the name was changed', () => {
    act(() => data().updateFleetStats('fleet-1', { name: 'New Dawn' }));
    theirFleet({ composition: undefined, shipCount: 90 });
    keep();
    expect(fleet()).toMatchObject({ name: 'New Dawn', shipCount: 90 });
    expect(list()).toEqual([]);
  });

  it.each([
    ['a list against a total', () => refit([{ ...VALOR, quantity: 13 }]), undefined, 90, 13],
    ['no ships against more ships', () => refit([]), [{ ...VALOR, quantity: 20 }], 20, 0],
  ])(
    'are asked about as one when they do not go together: %s',
    (_, work, composition, shipCount, total) => {
      work();
      theirFleet({ composition, shipCount });
      expect(question()).toMatch(
        /^Keeping yours replaces their ships: .* instead of .*\. Any other/,
      );
      keep();
      expect(fleet().shipCount).toBe(total);
    },
  );

  it('are asked about when each took out what the other left', () => {
    theirFleet({ composition: [VALOR, ship('Wasp', 5)], shipCount: 17 });
    refit([VALOR]);
    theirFleet({ composition: [ship('Wasp', 5)], shipCount: 5 });
    expect(question()).toContain(
      'their ships: 12 Valor-class Cruiser instead of none, no Wasp instead of 5, 12 ships in all instead of 5 ships.',
    );
    keep();
    expect(fleet().shipCount).toBe(12);
  });

  it('count a ship of their own once when two people add the same one', () => {
    addWasps(5);
    theirFleet({
      composition: [VALOR, ship('  wasp ', 5, { catalogId: 'custom-theirs' })],
      shipCount: 17,
    });
    // Everything this person did is on the shared map, so there is nothing to ask.
    expect(data().conflicts).toEqual([]);
    expect(fleet()).toMatchObject({ shipCount: 17 });
    expect(fleet().composition).toMatchObject([{}, { catalogId: 'custom-theirs', quantity: 5 }]);
    expect(data().pendingChanges).toEqual([]);
  });

  it('keep the ships nobody counted when more of the same are added', () => {
    theirFleet({ composition: [VALOR, ship('Wasp', null)], shipCount: 20 });
    addWasps(1);
    expect(fleet().shipCount).toBe(21);
    expect(list()).toEqual([['Valor-class Cruiser', 12], ['Wasp', null], ['Wasp', 1]]); // prettier-ignore
    addWasps(2);
    expect(fleet().shipCount).toBe(23);
    // Someone who types a number says how many there are.
    refit([VALOR, ship('Wasp', 8)]);
    expect(fleet().shipCount).toBe(20);
  });

  it('count every other change when one unknown number becomes known', () => {
    const [wasp, nova] = [ship('Wasp', null), ship('Nova', null)];
    theirFleet({ composition: [VALOR, wasp, nova], shipCount: 30 });
    refit([VALOR, { ...wasp, quantity: 5 }, nova]);
    refit([{ ...VALOR, quantity: 20 }, { ...wasp, quantity: 5 }, nova]);
    theirFleet({ composition: [VALOR, wasp, nova], shipCount: 30, name: 'Dusk' });
    keep();
    expect(fleet()).toMatchObject({ shipCount: 38, name: 'Dusk' });
  });

  it('are unchanged when a ship is taken out and added again', () => {
    theirFleet({ composition: [VALOR, ship('Wasp', 5, { registry: 'red' })], shipCount: 17 });
    refit([VALOR]);
    addWasps(5);
    expect(data().pendingChanges).toEqual([]);
    expect(fleet().composition?.[1]).toMatchObject({ registry: 'red' });
  });
});

describe('who holds a planet', () => {
  const both = /^Keeping yours puts (.*) in control of Vhal instead of (.*), with (.*)\. Any/;

  it('stays theirs when a share was tried and put back', () => {
    theirPlanet(held('sith_empire', split(65)));
    slide('neutral', 40);
    slide('neutral', 35);
    expect(data().pendingChanges).toEqual([]);
    theirPlanet(held('neutral', split(20)));
    expect(data().conflicts).toEqual([]);
    expect(planet()).toMatchObject(held('neutral', split(20)));
  });

  it.each([
    ['one question', []],
    ['another one before it', [75]],
    ['two before it', [75, 40]],
  ])('comes to the same after %s, whatever was tried on the way', (_, before) => {
    theirPlanet(held('sith_empire', split(65)));
    slide('neutral', 40);
    slide('neutral', 35);
    slide('hutt_cartel', 10);
    const mine = held('sith_empire', { sith_empire: 59, neutral: 31, hutt_cartel: 10 });
    expect(planet()).toMatchObject(mine);
    for (const sith of before) {
      theirPlanet(held(sith > 50 ? 'sith_empire' : 'neutral', split(sith)));
      keep();
    }
    slide('neutral', 50);
    act(() => data().undo());
    theirPlanet(held('neutral', split(20)));
    expect(question().match(both)?.slice(1)).toEqual([
      ...['Sith Empire', 'Neutral'],
      '59% Sith Empire instead of 20%, 31% Neutral instead of 80%, 10% Hutt Cartel instead of none',
    ]);
    keep();
    expect(planet()).toMatchObject(mine);
  });

  it('never goes to someone who holds less than another', () => {
    theirPlanet(held('contested', split(65)));
    pick('sith_empire');
    theirPlanet(held('contested', split(30)));
    expect(question()).toMatch(both);
    keep();
    expect(planet()).toMatchObject(held('sith_empire', split(65)));
  });

  it('is left alone by whoever changed something else about the planet', () => {
    theirPlanet(held('sith_empire', split(65)));
    act(() => data().updatePlanetStats('sys-1', 'p1', { description: 'Mine' }));
    theirPlanet(held('contested', split(30)));
    expect(question()).not.toMatch(both);
    keep();
    expect(planet()).toMatchObject({ ...held('contested', split(30)), description: 'Mine' });
  });

  it.each([
    ['a tie between two others', { sith_empire: 60, neutral: 20, hutt_cartel: 20 }, 'sith_empire'],
    ['one who holds the most', { sith_empire: 60, neutral: 21, hutt_cartel: 19 }, 'neutral'],
  ])('goes by the shares: %s', (_, shares, owner) => {
    theirPlanet(held('sith_empire', shares));
    slide('sith_empire', 10);
    expect(planet().faction).toBe(owner);
  });

  it('can be put right when there are more holders than there is room for', () => {
    const many = Object.fromEntries(Array.from({ length: 102 }, (_, i) => [`f${i}`, 1]));
    theirPlanet(held('f0', many));
    act(() => removeControl(planet(), 'f1'));
    expect(Object.keys(planet().factionControl ?? {})).toHaveLength(101);
    expect(planet().factionControl).not.toHaveProperty('f1');
    slide('neutral', 10);
    expect(planet().factionControl).not.toHaveProperty('neutral');
    render(<ControlEditor planet={planet()} />);
    expect(screen.queryByRole('combobox', { name: /Add a faction/ })).toBeNull();
  });
});

it('merges climate, terrain and inhabitants one entry at a time', () => {
  theirPlanet({ climate: 'Cold, Wet' });
  act(() => data().updatePlanetStats('sys-1', 'p1', { climate: 'Cold, Wet, Windy' }));
  theirPlanet({ climate: 'Wet, Dark' });
  keep();
  expect(planet().climate).toBe('Wet, Dark, Windy');
});

it('gives a number being typed to no other ship of the same name', () => {
  const [red, blue] = ['red', 'blue'].map((registry) => ship('Wasp', 2, { registry }));
  theirFleet({ composition: [red, blue], shipCount: 4 });
  const Ships = () => (
    <FleetShipsFields
      fleet={useGalaxyDataStore((s) => s.fleets.find((f) => f.id === 'fleet-1')!)}
    />
  );
  render(<Ships />);
  const [field] = screen.getAllByRole('textbox', { name: 'Wasp count' });
  fireEvent.change(field, { target: { value: '10' } });
  theirFleet({ composition: [blue], shipCount: 2 });
  fireEvent.blur(field);
  expect(fleet().composition).toMatchObject([{ registry: 'blue', quantity: 2 }]);
});

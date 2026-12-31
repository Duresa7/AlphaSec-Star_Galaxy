import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import * as THREE from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Fleet, FleetShipEntry, ShipModelType } from '../src/types';

const role = vi.hoisted(() => ({ isAdmin: true }));
vi.mock('@/lib/supabase', () => ({ supabase: null, supabaseConfigured: false }));
vi.mock('@/hooks/useRole', () => ({ useRole: () => role }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ session: null, profile: null, signOut: vi.fn() }),
}));

import Console from '../src/components/map/console/Console';
import { choose, clearSelection, isCloseUp } from '../src/components/map/core/selection';
import Modern from '../src/components/map/modern/Modern';
import { lightOf, strongOf } from '../src/components/map/upclose/light';
import { rosterOf, shipLabel } from '../src/components/map/upclose/roster';
import { overlap, routeTo } from '../src/components/map/upclose/routes';
import { closeUpTargets, Targets, type Spot } from '../src/components/map/upclose/targets';
import { shipCatalog } from '../src/data/shipCatalog';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';
import { useGalaxySelectionStore } from '../src/store/galaxySelectionStore';
import { useGalaxyUIStore } from '../src/store/galaxyUIStore';

const of = (model: ShipModelType, quantity: number): FleetShipEntry => {
  const { id, name, shipClass, modelType } = shipCatalog.find((s) => s.modelType === model)!;
  return { catalogId: id, name, shipClass, modelType, quantity };
};
const own = (name: string, shipClass: string, quantity: number): FleetShipEntry => ({
  catalogId: `custom-${name}`,
  name,
  shipClass,
  modelType: null,
  quantity,
  isCustomEntry: true,
});
const FLEET: Fleet = {
  id: 'f',
  name: 'Dread Armada',
  faction: 'sith_empire',
  position: new THREE.Vector3(),
  shipCount: 218,
  modelType: 'sith',
  commander: 'Darth Malgus',
  isCustom: true,
  composition: [of('sith', 18), of('terminus', 140), own('Fury Interceptors', 'Fighter Wing', 60)],
};

const spot = (key: string, left: number, top: number, right: number, bottom: number): Spot => ({
  key,
  left,
  top,
  right,
  bottom,
});
const SCREEN = { width: 1000, height: 800 };

describe('the list of ships', () => {
  it('knows which of them fly in the picture', () => {
    const [lead, terminus, fury] = rosterOf(FLEET);
    expect(lead).toMatchObject({ type: 'sith', leads: true });
    expect(terminus).toMatchObject({ type: 'terminus', leads: false });
    expect(fury).toMatchObject({ type: null, still: null });
    const crowd = rosterOf({ ...FLEET, composition: shipCatalog.map((s) => of(s.modelType, 9)) });
    expect(crowd.some((e) => e.type)).toBe(true);
    expect(crowd.some((e) => !e.type)).toBe(true);
  });

  it('has one lead ship, also when a ship is listed twice, is unknown or was never counted', () => {
    const twice = rosterOf({ ...FLEET, composition: [of('sith', 1), of('sith', 2)] });
    expect(twice.map((e) => e.leads)).toEqual([true, false]);
    const old = 'old' as ShipModelType;
    const entry = { ...of('sith', NaN), catalogId: 'x', name: 'Bulk Cruiser', modelType: old };
    const gone = { modelType: old, composition: [entry] };
    expect(rosterOf(gone)[0]).toMatchObject({ type: 'old', leads: true });
    expect(shipLabel(gone, 'old')).toBe('Bulk Cruiser');
    expect(shipLabel({ modelType: old, composition: [] }, 'old')).toBe('Unknown ship (old)');
    expect(shipLabel(FLEET, 'terminus')).toBe('140 × Terminus-class Destroyer');
    expect(rosterOf({ modelType: 'sith', composition: undefined })).toEqual([]);
  });
});

describe('the way of a line', () => {
  const exit = { x: 700, y: 300, up: false };
  const crossed = (points: { x: number; y: number }[], box: Spot) =>
    points.slice(1).reduce((sum, p, i) => sum + overlap(points[i], p, box), 0);

  it('is straight to a ship with nothing in between', () => {
    const route = routeTo('a', [spot('a', 200, 250, 400, 350)], exit, SCREEN, null)!;
    expect(route.points).toHaveLength(3);
    expect(route.points[0]).toMatchObject({ x: 700, y: 300 });
    expect(route.points[2]).toEqual({ x: 408, y: 300 });
  });

  it('goes round a ship in between, from a panel beside and from a desk below', () => {
    const [ship, other] = [spot('a', 200, 250, 400, 350), spot('b', 480, 180, 620, 420)];
    const beside = routeTo('a', [ship, other], exit, SCREEN, null)!;
    expect(crossed(beside.points, other)).toBe(0);
    const low = spot('b', 180, 420, 480, 600);
    const below = routeTo('a', [ship, low], { x: 330, y: 760, up: true }, SCREEN, null)!;
    expect(crossed(below.points, low)).toBe(0);
  });

  it('leads to the lead ship and not to another of its kind', () => {
    const lead = { ...spot('a', 100, 100, 300, 200), first: true };
    const route = routeTo('a', [lead, spot('a', 500, 280, 560, 320)], exit, SCREEN, null)!;
    expect(route.points[route.points.length - 1].x).toBeLessThan(320);
  });

  it('is not drawn to what is not there or cannot be seen', () => {
    expect(routeTo('b', [spot('a', 0, 0, 9, 9)], exit, SCREEN, null)).toBeNull();
    expect(routeTo('a', [spot('a', -90, 0, -10, 9)], exit, SCREEN, null)).toBeNull();
    expect(routeTo('a', [spot('a', 20, 900, 90, 990)], exit, SCREEN, null)).toBeNull();
    expect(routeTo('a', [], exit, SCREEN, null)).toBeNull();
  });

  it('does not jump to another way while the view turns a little', () => {
    const ship = spot('a', 200, 250, 400, 350);
    const now = routeTo('a', [ship], exit, SCREEN, null)!;
    const next = routeTo('a', [{ ...ship, top: 262, bottom: 362 }], exit, SCREEN, now.way)!;
    expect(next.way).toBe(now.way);
  });
});

describe('what is pointed at', () => {
  it('goes back to what was picked, and picking it again lets go', () => {
    const targets = new Targets();
    const tell = vi.fn();
    targets.watch(tell);
    targets.pick('sith');
    targets.point('hutt', 'view');
    expect(targets.mark).toEqual({ key: 'hutt', from: 'view' });
    targets.point(null);
    expect(targets.mark.key).toBe('sith');
    targets.pick('sith');
    expect(targets.mark.key).toBeNull();
    expect(tell).toHaveBeenCalledTimes(4);
    targets.point(null);
    expect(tell).toHaveBeenCalledTimes(4);
  });

  it('is the small ship in front, and never what only lies in the way', () => {
    const targets = new Targets();
    const flat = { ...spot('ring', 0, 0, 900, 900), flat: true };
    targets.spots = [spot('', 0, 0, 900, 900), flat, spot('a', 0, 0, 500, 500)];
    targets.spots.push(spot('b', 100, 100, 150, 150));
    expect(targets.at(120, 120)).toBe('b');
    expect(targets.at(300, 300)).toBe('a');
    expect(targets.at(700, 700)).toBeNull();
  });
});

it.each(['#000000', '#0000ff', '#1a0505', '#808080', '#ffffff', '#ffff00'])(
  'makes light of %s that can be seen on a dark table and does not glare',
  (color) => {
    const { r, g, b } = lightOf(color);
    const seen = r * 0.21 + g * 0.72 + b * 0.07;
    expect(seen).toBeGreaterThan(0.15);
    expect(seen).toBeLessThan(0.95);
  },
);

/* ── In both looks ───────────────────────────────────────── */

const data = () => useGalaxyDataStore.getState();
const looks = { Modern, Console };
/** In the corner in Modern, on the datapad in Console. Finding two of them would fail. */
const WAY_BACK = /^Galaxy( map)?$/;
type Look = typeof Modern;
const show = (Look: Look) =>
  render(
    <MemoryRouter>
      <Look load="ready" onRetry={vi.fn()} tour={false} onTour={vi.fn()} />
    </MemoryRouter>,
  );
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const tab = (name: string) => screen.getByRole('tab', { name });
const theirFleet = (patch: Partial<Fleet>) =>
  act(() => useGalaxyDataStore.setState({ fleets: [{ ...FLEET, ...patch }] }));

beforeAll(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('CSS', { escape: (text: string) => text });
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as never;
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn() as never;
});

beforeEach(async () => {
  role.isAdmin = true;
  useGalaxyUIStore.setState({ deskFolded: null, placement: null, builder: null });
  clearSelection();
  closeUpTargets.clear();
  await data().discardAllChanges();
  useGalaxyDataStore.setState({ isLoading: false, loadError: null, conflicts: [] });
  useGalaxyDataStore.setState({ fleets: [{ ...FLEET }] });
  choose({ kind: 'fleet', id: 'f' }, true);
});
afterEach(() => closeUpTargets.clear());

describe.each(Object.entries(looks))('a fleet up close in %s', (_, Look) => {
  const openList = () => fireEvent.click(tab('Ships'));

  it('points out the ships of an entry by pointer, by keyboard and by pressing', () => {
    show(Look);
    openList();
    const entry = button(/^140 Terminus-class Destroyer/);
    fireEvent.pointerEnter(entry);
    expect(closeUpTargets.mark.key).toBe('terminus');
    fireEvent.pointerLeave(entry);
    expect(closeUpTargets.mark.key).toBeNull();
    fireEvent.click(entry);
    expect(closeUpTargets.mark.key).toBe('terminus');
    expect(entry.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(entry);
    expect(closeUpTargets.mark.key).toBeNull();
    expect(isCloseUp()).toBe(true);
  });

  it('marks the lead ship while nothing is pointed at', () => {
    show(Look);
    openList();
    const lead = button(/^18 Sith Dreadnought.*leads the fleet/);
    expect(lead.hasAttribute('data-lit')).toBe(true);
    act(() => closeUpTargets.point('terminus', 'view'));
    expect(lead.hasAttribute('data-lit')).toBe(false);
    expect(button(/^140 Terminus/).hasAttribute('data-lit')).toBe(true);
  });

  it('does not offer to point out a ship that is not in the picture', () => {
    show(Look);
    openList();
    expect(screen.getByText('Fury Interceptors')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Fury Interceptors/ })).toBeNull();
    expect(document.querySelector('.up-class')).toBeTruthy();
  });

  it('forgets what was picked when another fleet is opened', () => {
    useGalaxyDataStore.setState({ fleets: [{ ...FLEET }, { ...FLEET, id: 'g', name: 'Other' }] });
    show(Look);
    openList();
    fireEvent.click(button(/^140 Terminus/));
    act(() => choose({ kind: 'fleet', id: 'g' }));
    expect(closeUpTargets.mark.key).toBeNull();
  });

  it('copes with no ships at all, and with a fleet nobody listed', () => {
    theirFleet({ composition: [], shipCount: 0, commander: undefined });
    show(Look);
    expect(screen.getAllByText('Light task force').length).toBeGreaterThan(0);
    theirFleet({ composition: undefined, shipCount: 42 });
    expect(screen.getAllByText('42').length).toBeGreaterThan(0);
  });

  it('shows a visitor everything, and nothing to edit it with', () => {
    role.isAdmin = false;
    show(Look);
    expect(screen.getAllByText('Darth Malgus').length).toBeGreaterThan(0);
    const pages = screen.queryAllByRole('tab').map((t) => t.textContent);
    expect(pages).toEqual(['Overview', 'Ships']);
    for (const page of pages) {
      fireEvent.click(tab(page!));
      expect(screen.queryByRole('button', { name: /Edit|Delete|Move|builder/ })).toBeNull();
      expect(screen.queryByRole('switch', { name: 'Edit' })).toBeNull();
      expect(screen.queryByRole('slider')).toBeNull();
      expect(screen.queryByText('Click text to edit it')).toBeNull();
    }
    expect(button(/^140 Terminus/)).toBeTruthy();
    fireEvent.click(tab('Overview'));
    expect(button('See it on the map')).toBeTruthy();
  });

  it('has one way back, and leaves it to be found on the map', () => {
    show(Look);
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    fireEvent.click(button(WAY_BACK));
    expect(isCloseUp()).toBe(false);
    expect(useGalaxySelectionStore.getState().selectedFleetId).toBe('f');
  });

  it('goes back on Escape as well', () => {
    show(Look);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(isCloseUp()).toBe(false);
  });
});

it.each(['#000197', '#560606', '#0000cf', '#cbcccc', '#0000ff'])(
  'fills an area with %s so strongly that nobody takes it for another side',
  (color) => {
    const [before, after] = [new THREE.Color(color), strongOf(color)];
    const { h, s } = before.getHSL({ h: 0, s: 0, l: 0 });
    const now = after.getHSL({ h: 0, s: 0, l: 0 });
    if (s > 0.1) expect(Math.abs(now.h - h)).toBeLessThan(0.02);
    expect(after.r * 0.21 + after.g * 0.72 + after.b * 0.07).toBeGreaterThan(0.1);
  },
);

describe('the datapad', () => {
  it('has its pages on tabs that the arrow keys go through', () => {
    show(Modern);
    expect(screen.getAllByRole('tab').map((t) => t.tabIndex)).toEqual([0, -1, -1]);
    fireEvent.keyDown(tab('Overview'), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(tab('On the map'));
    expect(screen.getByRole('tabpanel', { name: 'On the map' })).toBeTruthy();
    fireEvent.keyDown(tab('On the map'), { key: 'ArrowRight' });
    expect(tab('Overview').getAttribute('aria-selected')).toBe('true');
  });

  it('edits the name, faction, commander and lead ship where they stand', () => {
    show(Modern);
    fireEvent.click(button(/^Commander: Darth Malgus/));
    const field = screen.getByRole('textbox', { name: 'Commander' });
    fireEvent.change(field, { target: { value: 'Darth Jadus' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(data().fleets[0].commander).toBe('Darth Jadus');

    fireEvent.click(button(/^Faction: Sith Empire/));
    const side = screen.getByRole('combobox', { name: 'Faction' });
    expect(document.activeElement).toBe(side);
    fireEvent.change(side, { target: { value: 'hutt_cartel' } });
    expect(data().fleets[0].faction).toBe('hutt_cartel');
    fireEvent.keyDown(side, { key: 'Escape' });
    expect(document.activeElement).toBe(button(/^Faction: Hutt Cartel/));
    expect(isCloseUp()).toBe(true);

    fireEvent.click(button(/^Lead ship: Sith Dreadnought/));
    const lead = screen.getByRole('combobox', { name: 'Lead ship' });
    fireEvent.change(lead, { target: { value: 'terminus' } });
    expect(data().fleets[0].modelType).toBe('terminus');
  });

  it('turns to the ships when one is picked in the picture', () => {
    show(Modern);
    act(() => closeUpTargets.pick('terminus', 'view'));
    expect(tab('Ships').getAttribute('aria-selected')).toBe('true');
    expect(button(/^140 Terminus/).getAttribute('aria-pressed')).toBe('true');
  });

  it('has a page less at once when someone may no longer edit', () => {
    const { rerender } = show(Modern);
    fireEvent.click(tab('On the map'));
    role.isAdmin = false;
    rerender(
      <MemoryRouter>
        <Modern load="ready" onRetry={vi.fn()} tour={false} onTour={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.getByRole('tabpanel')).toBeTruthy();
  });

  it('leaves the map its own plain panel', () => {
    act(() => choose({ kind: 'fleet', id: 'f' }, false));
    show(Modern);
    fireEvent.click(button('Open'));
    expect(screen.queryByRole('tab')).toBeNull();
    expect(document.querySelector('.mod-side')).toBeTruthy();
    expect(button('Fly there')).toBeTruthy();
  });
});

describe('a planet up close', () => {
  const open = (Look: Look) => {
    const system = data().systems.find((s) => s.planets.length === 1)!;
    const [planet] = system.planets;
    act(() =>
      useGalaxyDataStore.setState({
        systems: [
          {
            ...system,
            planets: [{ ...planet, factionControl: { hutt_cartel: 70, sith_empire: 30 } }],
          },
        ],
      }),
    );
    choose({ kind: 'system', id: system.id }, true);
    show(Look);
  };

  it.each(Object.entries(looks))('ties each holder to its part of the ring in %s', (_, Look) => {
    open(Look);
    const row = button(/^Sith Empire, 30%/);
    fireEvent.pointerEnter(row);
    expect(closeUpTargets.mark.key).toBe('holder:sith_empire');
    expect(button(/^Hutt Cartel, 70%/).hasAttribute('data-lit')).toBe(false);
  });
});

describe('a planet among others', () => {
  it.each(Object.entries(looks))('leads back to its system and to the galaxy in %s', (_, Look) => {
    const [system] = data().systems;
    const planets = ['one', 'two'].map((id) => ({ ...system.planets[0], id, name: id }));
    useGalaxyDataStore.setState({ systems: [{ ...system, planets }] });
    choose({ kind: 'system', id: system.id, planetId: 'two' }, true);
    show(Look);
    expect(button(WAY_BACK)).toBeTruthy();
    fireEvent.click(button(`Back to the ${system.name} system`));
    expect(isCloseUp()).toBe(true);
    expect(useGalaxySelectionStore.getState().selectedPlanetId).toBeNull();
  });
});

describe.each([
  ['Modern', Modern],
  ['Console', Console],
])('%s when another place is opened while the last one is still leaving', (_, Look) => {
  it('shows it', async () => {
    const { systems } = data();
    const [system] = systems;
    useGalaxyDataStore.setState({ systems: [{ ...system, id: 'next', name: 'Next' }] });
    show(Look);
    act(() => clearSelection());
    act(() => choose({ kind: 'system', id: 'next' }, true));
    await act(() => new Promise((done) => setTimeout(done, 400)));
    expect(screen.getAllByRole('complementary', { name: 'Details' })).toHaveLength(1);
    expect(button(WAY_BACK)).toBeTruthy();
  });
});

describe("Console's desk while something is open", () => {
  const desk = () => screen.getByRole('region', { name: 'Control desk' });

  it('is gone, and comes back as it was', () => {
    for (const folded of [false, true]) {
      useGalaxyUIStore.setState({ deskFolded: folded });
      act(() => choose({ kind: 'fleet', id: 'f' }, true));
      const { unmount } = show(Console);
      expect(desk().hasAttribute('data-away')).toBe(true);
      for (const name of ['Navigate', 'Build', 'Menu']) {
        expect(button(name).closest('[inert]'), name).toBeTruthy();
      }
      fireEvent.click(button('Galaxy'));
      expect(desk().hasAttribute('data-away')).toBe(false);
      expect(desk().hasAttribute('data-folded')).toBe(folded);
      unmount();
    }
  });

  it('leaves saving, zooming and the whole galaxy within reach', () => {
    show(Console);
    act(() => void data().updateFleetStats('f', { commander: 'Darth Jadus' }));
    for (const name of ['Save', 'Undo', 'Discard']) {
      expect(button(name).closest('[inert]'), name).toBeNull();
    }
    for (const name of ['Zoom in', 'Zoom out', 'Whole galaxy']) {
      const usable = screen.getAllByRole('button', { name }).filter((b) => !b.closest('[inert]'));
      expect(usable, name).toHaveLength(1);
    }
  });

  it('comes back for a search', () => {
    show(Console);
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(isCloseUp()).toBe(false);
    expect(screen.getByRole('combobox').closest('[inert]')).toBeNull();
    // Before the next key, which would otherwise be a shortcut on the map.
    expect(document.activeElement).toBe(screen.getByRole('combobox'));
  });
});

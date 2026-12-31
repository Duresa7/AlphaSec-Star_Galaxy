import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import * as THREE from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Fleet, MapLook } from '../src/types';

const role = vi.hoisted(() => ({ isAdmin: true }));
vi.mock('@/lib/supabase', () => ({ supabase: null, supabaseConfigured: false }));
vi.mock('@/hooks/useRole', () => ({ useRole: () => role }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ session: null, profile: null, signOut: vi.fn() }),
}));
vi.mock('@/components/map/scene/MapScene', () => ({ MapScene: () => null }));
vi.mock('@/components/map/core/useSharedMap', () => ({ useSharedMap: () => {} }));

import Classic from '../src/components/map/classic/Classic';
import '../src/components/map/console/Console';
import '../src/components/map/modern/Modern';
import {
  newThing,
  startMoving,
  startPlacing,
  switchLook,
} from '../src/components/map/core/actions';
import type { LookProps } from '../src/components/map/core/look';
import { LookPicker } from '../src/components/map/core/overlays';
import { choose, isCloseUp, resolveSelection } from '../src/components/map/core/selection';
import { mapHandlers } from '../src/components/map/scene/handlers';
import { LoadingScreen } from '../src/components/map/arrival/LoadingScreen';
import { frameListeners, landing, mapView } from '../src/components/map/scene/mapView';
import { MapPage } from '../src/pages/MapPage';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';
import { useGalaxySelectionStore } from '../src/store/galaxySelectionStore';
import { useGalaxyUIStore } from '../src/store/galaxyUIStore';

const FLEET: Fleet = {
  id: 'custom-fleet-1',
  name: 'Dawn',
  faction: 'neutral',
  position: new THREE.Vector3(),
  shipCount: 42,
  modelType: 'valor',
  isCustom: true,
};
const DAWN = { kind: 'fleet', id: FLEET.id } as const;

const data = () => useGalaxyDataStore.getState();
const ui = () => useGalaxyUIStore.getState();
const stored = new Map<string, string>();

function screenOf(width: number) {
  window.matchMedia = ((query: string) => ({
    matches: width <= Number(/max-width: (\d+)px/.exec(query)?.[1]),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as never;
}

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
});

beforeEach(async () => {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  });
  stored.clear();
  screenOf(1440);
  role.isAdmin = true;
  useGalaxySelectionStore.setState(useGalaxySelectionStore.getInitialState(), true);
  useGalaxyUIStore.setState({ ...useGalaxyUIStore.getInitialState(), look: 'classic' }, true);
  await data().discardAllChanges();
  useGalaxyDataStore.setState({ isLoading: false, loadError: null, conflicts: [], fleets: [] });
  useGalaxyDataStore.setState({ fleets: [{ ...FLEET }] });
});
afterEach(() => {
  landing.point = null;
  vi.useRealTimers();
});

const page = (props: Partial<LookProps> = {}) => (
  <MemoryRouter>
    <Classic load="ready" onRetry={vi.fn()} tour={false} onTour={vi.fn()} {...props} />
  </MemoryRouter>
);
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const note = () => screen.queryByRole('note');
const TRY = 'Try our new look';

describe('the look someone starts with', () => {
  it.each([
    [null, 'classic'],
    ['modern', 'modern'],
    ['console', 'console'],
    ['something else', 'classic'],
  ])('with %s remembered is %s', async (remembered, look) => {
    if (remembered) stored.set('map_look', remembered);
    vi.resetModules();
    const { useGalaxyUIStore: fresh } = await import('../src/store/galaxyUIStore');
    expect(fresh.getState().look).toBe(look);
  });

  it('is Classic when nothing can be remembered', async () => {
    const refuse = () => {
      throw new Error('denied');
    };
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });
    vi.resetModules();
    const { useGalaxyUIStore: fresh } = await import('../src/store/galaxyUIStore');
    expect(fresh.getState().look).toBe('classic');
    act(() => switchLook('modern', true));
    expect(ui().look).toBe('modern');
  });

  const styles = () => screen.getAllByRole('button').map((b) => b.textContent);

  it('is one of three to choose from, and of two on a phone', () => {
    render(<LookPicker />);
    expect(styles()).toEqual(['Classic', 'Modern', 'Console']);
    expect(button('Classic').getAttribute('aria-pressed')).toBe('true');
    cleanup();
    screenOf(390);
    render(<LookPicker />);
    expect(styles()).toEqual(['Modern', 'Console']);
    expect(button('Modern').getAttribute('aria-pressed')).toBe('true');
  });
});

describe('the map page', () => {
  const open = async () => {
    render(
      <MemoryRouter>
        <MapPage />
        <LoadingScreen />
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.querySelector('.map-look > *')).not.toBeNull());
    // Nothing is drawn here, so the frames that show the map come from the test.
    act(() => {
      mapView.startOver = false;
      for (let frame = 0; frame < 2; frame++) for (const heard of frameListeners) heard();
    });
    return document.querySelector('.map-root')!;
  };

  it('shows Classic, and Modern in its place on a phone', async () => {
    expect((await open()).classList.contains('cls')).toBe(true);
    cleanup();
    screenOf(390);
    expect((await open()).classList.contains('mod')).toBe(true);
    // The choice itself is left alone.
    expect(ui().look).toBe('classic');
  });

  const tourOf = async (look: MapLook, seen?: string) => {
    if (seen) stored.set(seen, 'true');
    act(() => ui().setLook(look));
    await open();
    await act(() => new Promise((done) => setTimeout(done, 900)));
    return document.querySelector('.p-tour-card') !== null;
  };

  it('does not repeat the tour for who took it in the old map, except in a new look', async () => {
    expect(await tourOf('classic', 'onboarding_tour_completed')).toBe(false);
    cleanup();
    expect(await tourOf('modern', 'onboarding_tour_completed')).toBe(true);
  });

  it('gives the tour to someone new', async () => {
    expect(await tourOf('classic')).toBe(true);
  });
});

describe('the way to the new looks', () => {
  const later = () => act(() => vi.advanceTimersByTime(2000));
  beforeEach(() => void vi.useFakeTimers());

  it('has a note that points at it, which stays away once it is dismissed', () => {
    const { unmount } = render(page());
    expect(note()).toBeNull();
    later();
    expect(note()?.textContent).toBe('New! Try our new map designs');
    press('Dismiss');
    expect(note()).toBeNull();
    expect(button(TRY)).toBeTruthy();
    unmount();
    render(page());
    later();
    expect(note()).toBeNull();
    expect(button(TRY)).toBeTruthy();
  });

  it('keeps the note out of the way of the tour, open panels and placing', () => {
    const { rerender } = render(page({ tour: true }));
    later();
    expect(note()).toBeNull();
    rerender(page());
    expect(note()).not.toBeNull();
    press('Map Controls');
    expect(note()).toBeNull();
    press('Map Controls');
    expect(note()).not.toBeNull();
    act(() => startMoving(resolveSelection(DAWN)!));
    expect(note()).toBeNull();
  });

  it.each([
    ['Modern', 'modern', 'Menu'],
    ['Console', 'console', 'Display'],
  ])('leads to %s at once, and says where the way back is, once', (name, look, menu) => {
    const { unmount } = render(page());
    later();
    fireEvent.click(screen.getByText(/Try our new map designs/));
    expect(note()).toBeNull();
    expect(screen.getByText('You can always switch back.')).toBeTruthy();
    press(name);
    expect(ui().look).toBe(look);
    expect(stored.get('map_look')).toBe(look);
    expect(ui().toast?.message).toBe(`To go back to the old look, open ${menu} and pick Classic`);
    unmount();

    act(() => switchLook('classic', true));
    expect(ui().toast).toBeNull();
    render(page());
    later();
    expect(note()).toBeNull();
    press(TRY);
    press(name);
    expect(ui().toast).toBeNull();
  });

  it('stays quiet for someone who has seen a new look already', () => {
    act(() => switchLook('console', true));
    act(() => switchLook('classic', true));
    render(page());
    later();
    expect(note()).toBeNull();
  });
});

describe('Classic', () => {
  it('sets something new down where the map is clicked', async () => {
    render(page());
    act(() => startPlacing(newThing('planet')));
    landing.point = { x: 30, z: -20 };
    expect(mapHandlers.current.placing).toBe('drop');
    // Not before it has a name.
    act(() => mapHandlers.current.onDrop?.());
    expect(ui().placement).not.toBeNull();
    const { draft } = newThing('planet') as Extract<
      ReturnType<typeof newThing>,
      { kind: 'planet' }
    >;
    act(() => ui().setPlacement({ kind: 'planet', draft: { ...draft, name: 'Vhal' } }));
    await act(async () => mapHandlers.current.onDrop?.());
    expect(ui().placement).toBeNull();
    expect(data().systems.find((s) => s.name === 'Vhal')?.position).toMatchObject({
      x: 30,
      z: -20,
    });
  });

  it('goes to the map to move what is open up close', async () => {
    choose(DAWN, true);
    render(page());
    press('Move');
    expect(isCloseUp()).toBe(false);
    expect(screen.getByText('Click on the map to move Dawn')).toBeTruthy();
    landing.point = { x: 8, z: 9 };
    await act(async () => mapHandlers.current.onDrop?.());
    expect(data().fleets[0].position).toMatchObject({ x: 8, z: 9 });
  });

  it('stops placing when a search leads somewhere else', () => {
    render(page());
    act(() => startMoving(resolveSelection(DAWN)!));
    press('Search');
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), {
      target: { value: 'dawn' },
    });
    press(/Dawn/);
    expect(isCloseUp()).toBe(true);
    expect(ui().placement).toBeNull();
    expect(ui().searchQuery).toBe('');
  });

  it('puts the panel away and brings it back', () => {
    choose(DAWN, true);
    render(page());
    press('Hide panel');
    expect(screen.queryByRole('complementary', { name: 'Details' })).toBeNull();
    press('Dawn');
    expect(screen.getByRole('complementary', { name: 'Details' })).toBeTruthy();
    press('Close panel');
    expect(isCloseUp()).toBe(false);
  });

  it('hides everything but the button that brings it back', () => {
    render(page());
    press('Hide UI');
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Show UI']);
    press('Show UI');
    expect(button(TRY)).toBeTruthy();
  });

  it('shows a visitor nothing that makes or changes something', () => {
    role.isAdmin = false;
    choose(DAWN, true);
    render(page());
    expect(screen.queryByRole('button', { name: /create|move|delete|edit|save/i })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Admin' })).toBeNull();
    press('Map Controls');
    expect(screen.queryByRole('button', { name: 'Manage Factions' })).toBeNull();
  });
});

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import * as THREE from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Fleet } from '../src/types';

const role = vi.hoisted(() => ({ isAdmin: true }));
const auth = vi.hoisted(() => ({
  session: null as unknown,
  profile: null as unknown,
  signOut: vi.fn(),
}));
vi.mock('@/lib/supabase', () => ({ supabase: null, supabaseConfigured: false }));
vi.mock('@/hooks/useRole', () => ({ useRole: () => role }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => auth,
}));

import Console from '../src/components/map/console/Console';
import { startMoving } from '../src/components/map/core/actions';
import type { LookProps } from '../src/components/map/core/look';
import {
  choose,
  clearSelection,
  isCloseUp,
  resolveSelection,
} from '../src/components/map/core/selection';
import { Tooltips } from '../src/components/map/core/Tooltips';
import Modern from '../src/components/map/modern/Modern';
import { mapHandlers } from '../src/components/map/scene/handlers';
import { mapView } from '../src/components/map/scene/mapView';
import type { Marker } from '../src/components/map/scene/markers';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';
import { useGalaxyUIStore } from '../src/store/galaxyUIStore';

const fleet: Fleet = {
  id: 'custom-fleet-1',
  name: 'Dawn',
  faction: 'neutral',
  position: new THREE.Vector3(),
  shipCount: 42,
  modelType: 'valor',
};
const DAWN = { kind: 'fleet', id: fleet.id } as const;

const data = () => useGalaxyDataStore.getState();
const ui = () => useGalaxyUIStore.getState();

/** Answers media queries as a screen of this size would. */
function screenOf(width: number, height: number) {
  vi.stubGlobal('innerWidth', width);
  vi.stubGlobal('innerHeight', height);
  window.matchMedia = ((query: string) => {
    const limit = (side: string) => Number(new RegExp(`max-${side}: (\\d+)px`).exec(query)?.[1]);
    const matches = width <= limit('width') || height <= limit('height');
    return { matches, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  }) as never;
}

const stored = new Map<string, string>();

beforeAll(() => {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  });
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
  screenOf(1440, 900);
  role.isAdmin = true;
  stored.clear();
  useGalaxyUIStore.setState({ deskFolded: null, placement: null, searchQuery: '' });
  clearSelection();
  await data().discardAllChanges();
  useGalaxyDataStore.setState({ isLoading: false, loadError: null, conflicts: [], fleets: [] });
  useGalaxyDataStore.setState({ fleets: [{ ...fleet }] });
});

const page = (Look: typeof Console, props: Partial<LookProps> = {}) => (
  <MemoryRouter>
    <Look load="ready" onRetry={vi.fn()} tour={false} onTour={vi.fn()} {...props} />
  </MemoryRouter>
);

const desk = () => screen.getByRole('region', { name: 'Control desk' });
const isFolded = () => desk().hasAttribute('data-folded');
const button = (name: string | RegExp) => screen.getByRole('button', { name });
/** On screen and usable: not inside the part that is put away. */
const usable = (element: HTMLElement) => !element.closest('[inert]');

describe("Console's desk", () => {
  it('folds away and comes back by the same key, and this device remembers it', () => {
    render(page(Console));
    const key = button('Fold away');
    expect(key.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(key);
    expect(isFolded()).toBe(true);
    expect(key.textContent).toBe('Open desk');
    expect(key.getAttribute('aria-expanded')).toBe('false');
    expect(stored.get('map_desk')).toBe('folded');
    fireEvent.click(key);
    expect(isFolded()).toBe(false);
    expect(stored.get('map_desk')).toBe('open');
  });

  it('starts the way it was left', async () => {
    stored.set('map_desk', 'folded');
    vi.resetModules();
    const { useGalaxyUIStore: fresh } = await import('../src/store/galaxyUIStore');
    expect(fresh.getState().deskFolded).toBe(true);
  });

  it('starts folded on a low screen, unless someone chose otherwise', () => {
    screenOf(568, 320);
    const { unmount } = render(page(Console));
    expect(isFolded()).toBe(true);
    expect(stored.has('map_desk')).toBe(false);
    fireEvent.click(button('Open desk'));
    unmount();
    render(page(Console));
    expect(isFolded()).toBe(false);
  });

  it('leaves nothing usable in what is put away', () => {
    useGalaxyUIStore.setState({ deskFolded: true });
    render(page(Console));
    for (const name of ['Stations', 'Helm']) {
      const part = desk().querySelector<HTMLElement>(`[aria-label="${name}"]`);
      expect(part?.closest('[inert]')).toBeTruthy();
    }
    expect(usable(button('Open desk'))).toBe(true);
  });

  it('takes the keyboard out of what is folded away', () => {
    useGalaxyUIStore.setState({ deskFolded: false });
    render(page(Console));
    screen.getByRole('combobox').focus();
    act(() => useGalaxyUIStore.setState({ deskFolded: true }));
    expect(document.activeElement).toBe(button('Open desk'));
  });

  it('opens for a search and folds again once a place is picked', async () => {
    useGalaxyUIStore.setState({ deskFolded: true });
    render(page(Console));
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(isFolded()).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('combobox')));
    fireEvent.click(screen.getByRole('option', { name: /Dawn/ }));
    expect(isFolded()).toBe(true);
    // It is opened, and the keyboard goes along.
    expect(isCloseUp()).toBe(true);
    expect(document.activeElement).toBe(button('Galaxy'));
  });

  it('keeps unsaved changes and what is wrong with them in sight', () => {
    useGalaxyUIStore.setState({ deskFolded: true });
    render(page(Console));
    act(() => data().setCurrentYear(data().currentYear + 1));
    expect(usable(button('Save'))).toBe(true);
    act(() =>
      useGalaxyDataStore.setState({
        conflicts: [{ kind: 'fleet', id: fleet.id, name: 'Dawn', deleted: false }],
      }),
    );
    expect(isFolded()).toBe(true);
    expect(usable(screen.getByRole('alert'))).toBe(true);
    expect(usable(button('Keep mine'))).toBe(true);
    act(() => useGalaxyDataStore.setState({ conflicts: [], loadError: 'gone' }));
    expect(screen.getByRole('alert').textContent).toContain('Lost the shared map');
    expect(usable(button('Try again'))).toBe(true);
  });

  it('opens when the map did not load, and cannot be folded over that', () => {
    useGalaxyUIStore.setState({ deskFolded: true });
    render(page(Console, { load: 'failed' }));
    expect(usable(button('Try again'))).toBe(true);
    expect(screen.queryByRole('button', { name: /desk|fold/i })).toBeNull();
  });

  it('can set something down while folded', () => {
    useGalaxyUIStore.setState({ deskFolded: true });
    render(page(Console));
    act(() => startMoving(resolveSelection(DAWN)!));
    const plate = desk().querySelector<HTMLElement>('.con-plate')!;
    expect(document.activeElement).toBe(
      within(plate).getByRole('button', { name: 'Set it down here' }),
    );
    expect(within(plate).getByText('Position Dawn')).toBeTruthy();
    fireEvent.click(within(plate).getByRole('button', { name: 'Cancel' }));
    expect(ui().placement).toBeNull();
  });

  it('opens what is pressed on the map at once, without anything to approach first', () => {
    render(page(Console));
    expect(screen.queryByRole('button', { name: /Approach|Target/ })).toBeNull();
    act(() => mapHandlers.current.onPick({ kind: 'fleet', id: fleet.id } as Marker, false));
    expect(isCloseUp()).toBe(true);
    expect(screen.getByRole('complementary', { name: 'Details' })).toBeTruthy();
  });

  it('is open during the tour of it', () => {
    useGalaxyUIStore.setState({ deskFolded: true });
    const { rerender } = render(page(Console));
    rerender(page(Console, { tour: true }));
    expect(isFolded()).toBe(false);
    rerender(page(Console));
    expect(isFolded()).toBe(true);
  });

  it('is taller only while something is being made or changed', () => {
    render(page(Console));
    const low = mapView.insets.bottom;
    expect(low).toBeLessThan(900 * 0.25);
    fireEvent.click(button('Build'));
    expect(desk().hasAttribute('data-tall')).toBe(true);
    expect(mapView.insets.bottom).toBeGreaterThan(low);
    fireEvent.click(button('Navigate'));
    expect(desk().hasAttribute('data-tall')).toBe(false);
    expect(mapView.insets.bottom).toBe(low);
  });

  it('gives its room to the map, without moving the galaxy', () => {
    render(page(Console));
    const { framed } = mapView;
    const open = mapView.insets.bottom;
    fireEvent.click(button('Fold away'));
    expect(mapView.insets.bottom).toBeLessThan(open);
    expect(mapView.framed).toBe(framed);
    // Up close there is no desk, and the datapad needs its room at the side.
    act(() => choose(DAWN, true));
    expect(mapView.insets.right).toBeGreaterThan(300);
  });
});

describe('Modern', () => {
  const bar = () => document.querySelector<HTMLElement>('.mod-bar')!;

  it('says what this is and which year it shows, and leads back to the site', () => {
    render(page(Modern));
    expect(screen.getByText('TNIO x AlphaSec')).toBeTruthy();
    expect(screen.getByText(`Galaxy Map, ${data().currentYear} ATC`)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Main site' }).getAttribute('href')).toBe('/');
  });

  it('steps back when a place is open up close', () => {
    render(page(Modern));
    const title = screen.getByText('TNIO x AlphaSec').parentElement!;
    expect(title.hasAttribute('data-open')).toBe(true);
    act(() => choose(DAWN, true));
    expect(title.hasAttribute('data-open')).toBe(false);
  });

  it('leads back to the galaxy from up close, and only from there to the site', () => {
    const [world] = data().systems;
    render(page(Modern));
    for (const place of [DAWN, { kind: 'system', id: world.id } as const]) {
      act(() => choose(place, true));
      expect(screen.queryByRole('link', { name: 'Main site' })).toBeNull();
      fireEvent.click(button('Galaxy map'));
      expect(isCloseUp()).toBe(false);
      expect(screen.queryByRole('button', { name: 'Galaxy map' })).toBeNull();
      // The second click of a double click lands on the link that took its place.
      const link = screen.getByRole('link', { name: 'Main site' });
      expect(fireEvent.click(link, { detail: 2 })).toBe(false);
    }
  });

  it('keeps adding and zooming apart', () => {
    render(page(Modern));
    const zoom = within(screen.getByRole('group', { name: 'Zoom' }));
    for (const name of ['Zoom in', 'Zoom out', 'Whole galaxy']) {
      expect(zoom.getByRole('button', { name })).toBeTruthy();
      expect(within(bar()).queryByRole('button', { name })).toBeNull();
    }
  });

  it('has words on every button of the bar', () => {
    render(page(Modern));
    const words = within(bar())
      .getAllByRole('button')
      .map((b) => b.querySelector('.p-profile-name')?.textContent ?? b.textContent?.trim());
    expect(words.slice(1)).toEqual(['Filters', 'Factions', 'Year', 'Add', 'Menu', 'Signed in']);
  });

  it('offers a visitor only what they can use, and still tells them the year', () => {
    role.isAdmin = false;
    render(page(Modern));
    const words = within(bar())
      .getAllByRole('button')
      .map((b) => b.querySelector('.p-profile-name')?.textContent ?? b.textContent?.trim());
    expect(words.slice(1)).toEqual(['Filters', 'Menu', 'Signed in']);
    expect(screen.getByText(`Galaxy Map, ${data().currentYear} ATC`)).toBeTruthy();
  });

  it.each(['whole galaxy', 'zoom out', 'fit'])('finds the whole galaxy by "%s"', (words) => {
    render(page(Modern));
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: words } });
    expect(screen.getByRole('option', { name: 'Show the whole galaxy' })).toBeTruthy();
  });
});

describe('the names of icons', () => {
  const show = () => {
    const { container } = render(
      <div>
        <button type="button" aria-label="Zoom in">
          <svg />
        </button>
        <button type="button" aria-label="Zoom out">
          <svg />
        </button>
        <button type="button" aria-label="Add a planet or fleet">
          Add
        </button>
        <Tooltips />
      </div>,
    );
    return container.querySelector<HTMLElement>('.p-tip')!;
  };
  const over = (name: string) => fireEvent.pointerOver(button(name), { pointerType: 'mouse' });

  it('appear shortly after pointing, and at once for the next one', () => {
    vi.useFakeTimers();
    const tip = show();
    over('Zoom in');
    expect(tip.dataset.open).toBeUndefined();
    act(() => vi.advanceTimersByTime(300));
    expect(tip.dataset.open).toBe('');
    expect(tip.textContent).toBe('Zoom in');
    over('Zoom out');
    expect(tip.textContent).toBe('Zoom out');
    expect(tip.dataset.open).toBe('');
  });

  it('go with a press, and leave buttons with words alone', () => {
    vi.useFakeTimers();
    const tip = show();
    over('Zoom in');
    act(() => vi.advanceTimersByTime(300));
    fireEvent.pointerDown(button('Zoom in'));
    expect(tip.dataset.open).toBeUndefined();
    over('Add a planet or fleet');
    act(() => vi.advanceTimersByTime(300));
    expect(tip.dataset.open).toBeUndefined();
  });

  it('appear for the keyboard too', () => {
    const tip = show();
    fireEvent.keyDown(document.body, { key: 'Tab' });
    act(() => button('Zoom out').focus());
    expect(tip.textContent).toBe('Zoom out');
  });
});

describe.each([
  ['Modern', Modern],
  ['Console', Console],
] as const)('who is signed in, in %s', (_, Look) => {
  const signIn = (metadata: Record<string, unknown>) => {
    auth.session = { user: { email: 'kira@example.test', user_metadata: metadata } };
    auth.profile = { display_name: 'Kira Vanto' };
    render(page(Look));
    return button('Signed in as Kira Vanto');
  };
  afterEach(() => Object.assign(auth, { session: null, profile: null }));

  it('is shown with the picture they signed in with', () => {
    const profile = signIn({ avatar_url: 'https://pictures.example.test/kira.png' });
    expect(profile.querySelector('img')?.src).toBe('https://pictures.example.test/kira.png');
    expect(profile.textContent).toBe('Kira Vanto');
    // One that cannot be loaded leaves their initials.
    fireEvent.error(profile.querySelector('img')!);
    expect(profile.querySelector('img')).toBeNull();
    expect(profile.textContent).toBe('KVKira Vanto');
  });

  it('is shown with their initials when there is no picture to trust', () => {
    expect(signIn({ avatar_url: 'javascript:alert(1)' }).textContent).toBe('KVKira Vanto');
  });

  it('is where to sign out', () => {
    fireEvent.click(signIn({}));
    fireEvent.click(button('Sign out'));
    expect(auth.signOut).toHaveBeenCalled();
  });
});

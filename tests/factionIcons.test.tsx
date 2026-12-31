import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as THREE from 'three';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapLook, StarSystem } from '../src/types';

/*
 * The icon of a faction, from the picker to the database and back. The database client is the real
 * one. Only the server is stood in for, also as it is before it has a place for icons.
 */

const server = await vi.hoisted(async () => {
  const { fakeSupabase, PUBLIC_KEY, URL_BASE } = await import('./support/fakeSupabase');
  vi.stubEnv('VITE_SUPABASE_URL', URL_BASE);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', PUBLIC_KEY);
  const server = fakeSupabase({});
  vi.stubGlobal('fetch', server.fetch);
  vi.stubGlobal('WebSocket', server.WebSocket);
  return server;
});
const role = vi.hoisted(() => ({ isAdmin: true }));
vi.mock('@/hooks/useRole', () => ({ useRole: () => role }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ session: null, profile: null, signOut: vi.fn() }),
}));

import Console from '../src/components/map/console/Console';
import { choose } from '../src/components/map/core/selection';
import Modern from '../src/components/map/modern/Modern';
import {
  FACTION_ICONS,
  findIcons,
  iconOf,
  suggestIcon,
  UNKNOWN_ICON,
} from '../src/data/factionIcons';
import { ICON_SOURCES } from '../src/data/iconSources';
import { supabase } from '../src/lib/supabase';
import { CreditsPage } from '../src/pages/CreditsPage';
import { useFactionStore } from '../src/store/factionStore';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';
import { useGalaxySelectionStore } from '../src/store/galaxySelectionStore';
import { useGalaxyUIStore } from '../src/store/galaxyUIStore';

const BUILT_IN = ['galactic_republic', 'sith_empire', 'hutt_cartel', 'neutral', 'contested'];
const store = () => useFactionStore.getState();
const row = (id: string) => server.tables.custom_factions.find((r) => r.id === id);
const writes = () => server.requests.filter((r) => r.method !== 'GET' && r.table !== 'audit_logs');

/** The server as it is without the update: it knows no icons and refuses to be told of them. */
function withoutIcons() {
  for (const faction of server.tables.custom_factions) delete faction.icon;
  server.intercept = (request, go) => {
    const sent = [request.body].flat()[0] as object | undefined;
    if (request.table !== 'custom_factions' || !sent || !('icon' in sent)) return go();
    const message = "Could not find the 'icon' column of 'custom_factions' in the schema cache";
    return { status: 400, body: { code: 'PGRST204', message } };
  };
}

function Page({ look }: { look: MapLook }) {
  const Look = look === 'modern' ? Modern : Console;
  return (
    <MemoryRouter>
      <div className="map-root">
        <Look load="ready" onRetry={vi.fn()} tour={false} onTour={vi.fn()} />
      </div>
    </MemoryRouter>
  );
}
const show = (look: MapLook) => {
  act(() => useGalaxyUIStore.getState().setLook(look));
  return render(<Page look={look} />);
};
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const manage = (look: MapLook) => {
  show(look);
  press(look === 'modern' ? 'Filters' : 'Factions');
  press(/^Manage( factions)?$/);
};
const nameField = () => screen.getByRole<HTMLInputElement>('textbox', { name: /^Name/ });
const search = () => screen.getByRole('searchbox', { name: 'Search icons' });
const pick = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
const share = async (button: string) => {
  press(button);
  press('Share it');
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Sharing…' })).toBeNull());
};
/** The icon drawn right before or inside something, by what it looks like. */
const drawn = (el: Element | null | undefined) => {
  const lines = [...(el?.querySelectorAll('.p-faction-icon path') ?? [])].map((p) =>
    p.getAttribute('d'),
  );
  return [...FACTION_ICONS, UNKNOWN_ICON].find(({ fill, small, line }) =>
    [fill, small ?? fill].some((solid) =>
      [line, solid].filter(Boolean).every((d, i) => lines[i] === d),
    ),
  )?.id;
};

beforeAll(async () => {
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
  await supabase.auth.signInWithPassword({ email: 'ada@example.test', password: 'x' });
});

beforeEach(async () => {
  role.isAdmin = true;
  server.intercept = null;
  Object.assign(server.tables, {
    profiles: [{ id: 'ada', email: 'ada@example.test', role: 'admin' }],
    audit_logs: [],
    custom_factions: [
      {
        id: 'clans',
        label: 'Clans',
        marker_color: '#111111',
        bar_color: '#222222',
        sort_order: 9,
        is_builtin: false,
        icon: null,
      },
      {
        id: 'hutt_cartel',
        label: 'Hutt Cartel',
        marker_color: '#8b9a46',
        bar_color: '#8b9a46',
        sort_order: 2,
        is_builtin: true,
        icon: null,
      },
    ],
  });
  useGalaxyDataStore.setState({
    isLoading: false,
    loadError: null,
    systems: [
      {
        id: 'sys',
        name: 'Vhal',
        position: new THREE.Vector3(),
        faction: 'hutt_cartel',
        starType: 'white',
        importance: 'capital',
        description: '',
        region: 'unknown_regions',
        isCustom: true,
        planets: [
          {
            id: 'p',
            systemId: 'sys',
            name: 'Vhal',
            type: 'terrestrial',
            position: new THREE.Vector3(),
            radius: 1,
            faction: 'hutt_cartel',
            factionControl: { hutt_cartel: 70, forgotten: 30 },
            description: '',
          },
        ],
      } satisfies StarSystem,
    ],
    fleets: [
      {
        id: 'f',
        name: 'Dawn',
        faction: 'sith_empire',
        position: new THREE.Vector3(),
        shipCount: 5,
        modelType: 'sith',
        isCustom: true,
      },
    ],
  });
  useGalaxySelectionStore.getState().setSelectedSystem(null);
  useGalaxySelectionStore.getState().setSelectedFleet(null);
  useGalaxyUIStore.setState(useGalaxyUIStore.getInitialState(), true);
  await store().initializeFactions();
  server.requests = [];
});
afterEach(cleanup);

describe('which icon a faction has', () => {
  it('knows every built-in faction by an icon of its own', () => {
    const icons = BUILT_IN.map((id) => iconOf({ id }).id);
    expect(new Set(icons).size).toBe(BUILT_IN.length);
    expect(iconOf({ id: 'hutt_cartel' }).id).toBe('hutt');
    expect(icons).not.toContain(iconOf({ id: 'clans' }).id);
  });

  it('shows something sensible for no icon, a newer one and odd values', () => {
    const plain = iconOf({ id: 'clans' }).id;
    for (const icon of [null, undefined, '', 'from_the_future', 'constructor']) {
      expect(iconOf({ id: 'clans', icon }).id).toBe(plain);
      expect(iconOf({ id: 'sith_empire', icon }).id).toBe('sith');
    }
    expect(iconOf({ id: 'constructor' }).id).toBe(plain);
    expect(iconOf({ id: 'sith_empire', icon: 'jedi' }).id).toBe('jedi');
  });

  it('has no two icons with one ID or one name, and draws each of them', () => {
    expect(new Set(FACTION_ICONS.map((i) => i.id)).size).toBe(FACTION_ICONS.length);
    expect(new Set(FACTION_ICONS.map((i) => i.name)).size).toBe(FACTION_ICONS.length);
    for (const { fill, line } of FACTION_ICONS) {
      expect(`${fill ?? ''}${line ?? ''}`).toMatch(/^M/);
      expect(`${fill ?? ''}${line ?? ''}`).not.toMatch(/NaN|undefined/);
    }
  });

  it('credits every icon that someone else drew, and nothing else', () => {
    for (const [source, { icons }] of Object.entries(ICON_SOURCES)) {
      const drawn = FACTION_ICONS.filter((i) => i.source === source).map((i) => i.name);
      expect([...icons].sort()).toEqual(drawn.sort());
    }
    render(
      <MemoryRouter>
        <CreditsPage />
      </MemoryRouter>,
    );
    for (const { url } of Object.values(ICON_SOURCES))
      expect(screen.getByRole('link', { name: url, hidden: true })).toBeTruthy();
    expect(screen.getByText(/unofficial fan project/)).toBeTruthy();
  });

  it('holds plain shapes only, small enough to load with the map', () => {
    for (const { fill, small, line } of FACTION_ICONS)
      for (const d of [fill, small, line])
        expect(d ?? 'M').toMatch(/^M[MmLlHhVvCcSsAaZz\d\s.,-]*$/);
  });

  it.each([
    ['Mandalorian Clans', 'mandalorian'],
    ['The Void Pirates', 'pirates'],
    ['Jedi Order', 'jedi'],
    ['House Thul', 'noble_house'],
    ['Chiss Ascendancy', 'chiss'],
    ['Free Traders', 'traders'],
    ['Smuggler Alliance', 'smugglers'],
    ['House Organa', 'house_organa'],
    ['Order of the Moon', 'witches'],
    ['Black Sun', 'black_sun'],
    ['Sun Traders', 'traders'],
    ['Hutt Remnant', 'hutt'],
    ['Imperial Remnant', 'sith'],
    ['Xyzzy', 'banner'],
    ['', 'banner'],
  ])('suggests one for %s', (name, icon) => expect(suggestIcon(name)).toBe(icon));

  it('finds icons by name and by what they stand for', () => {
    expect(findIcons('')).toHaveLength(FACTION_ICONS.length);
    expect(findIcons(' SKULL ').map((i) => i.id)).toEqual([
      'mandalorian',
      'special_forces',
      'pirates',
    ]);
    expect(findIcons('nothing like it')).toEqual([]);
  });
});

describe.each(['modern', 'console'] as const)('choosing an icon in %s', (look) => {
  it('changes a built-in faction and sends only the icon', async () => {
    manage(look);
    press('Edit Hutt Cartel');
    press('Change icon');
    expect(screen.getByRole('radio', { name: 'Hutt Cartel' }).ariaChecked).toBe('true');
    pick('Syndicate');
    await share('Update faction');
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({ method: 'PATCH', body: { icon: 'syndicate' } });
    // It is stored over nothing but the empty value that was seen.
    expect(writes()[0].params.get('icon')).toBe('is.null');
    expect(row('hutt_cartel')).toMatchObject({ icon: 'syndicate', label: 'Hutt Cartel' });
    expect(iconOf(store().getFactionById('hutt_cartel')!).id).toBe('syndicate');
  });

  it('has nothing to share when the icon it comes with is picked again', () => {
    manage(look);
    press('Edit Hutt Cartel');
    press('Change icon');
    pick('Jedi Order');
    pick('Hutt Cartel');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Update faction' }).disabled).toBe(
      true,
    );
  });

  it('gives a new faction what suits its name, unless someone chooses', async () => {
    manage(look);
    press('New faction');
    fireEvent.change(nameField(), { target: { value: 'Void Pirates' } });
    expect(screen.getByRole('group', { name: 'Icon' }).textContent).toContain(
      'Pirates, suggested for this name',
    );
    await share('Add faction');
    expect(writes()[0].body).toMatchObject({ label: 'Void Pirates', icon: 'pirates' });

    press('New faction');
    fireEvent.change(nameField(), { target: { value: 'Moon Pirates' } });
    press('Change icon');
    pick('Witches');
    fireEvent.change(nameField(), { target: { value: 'Sun Pirates' } });
    await share('Add faction');
    expect(writes()[1].body).toMatchObject({ label: 'Sun Pirates', icon: 'witches' });
  });

  it('works by keyboard alone', () => {
    manage(look);
    press('Edit Clans');
    press('Change icon');
    fireEvent.change(search(), { target: { value: 'skull' } });
    fireEvent.keyDown(search(), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Mandalorians' }));
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Pirates' }));
    expect(screen.getByRole('radio', { name: 'Pirates' }).ariaChecked).toBe('true');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    // Only the icons fold away. The form stays, with what was picked.
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Change icon' }));
    expect(nameField().value).toBe('Clans');
    expect(drawn(screen.getByRole('group', { name: 'Icon' }))).toBe('pirates');
  });

  it('asks before replacing an icon someone else picked meanwhile', async () => {
    manage(look);
    press('Edit Clans');
    press('Change icon');
    pick('Jedi Order');
    server.edit('custom_factions', 'clans', { icon: 'chiss' });
    await act(() => store().initializeFactions());
    expect(screen.getByRole('alert').textContent).toBe(
      'Someone else changed the icon to Chiss Ascendancy.',
    );
    press('Update faction');
    press('Replace theirs');
    await waitFor(() => expect(row('clans')?.icon).toBe('jedi'));
  });

  it('says why an icon cannot be saved yet, and keeps everything', async () => {
    withoutIcons();
    await store().initializeFactions();
    manage(look);
    expect(screen.getByText('Clans')).toBeTruthy();
    press('Edit Clans');
    fireEvent.change(nameField(), { target: { value: 'War Clans' } });
    press('Change icon');
    pick('Mandalorians');
    await share('Update faction');
    expect(screen.getByRole('alert').textContent).toMatch(/icon cannot be saved yet/);
    expect(nameField().value).toBe('War Clans');
    expect(drawn(screen.getByRole('group', { name: 'Icon' }))).toBe('mandalorian');
    expect(row('clans')?.label).toBe('Clans');

    // The rest can go ahead without it.
    press('Leave the icon out');
    await share('Update faction');
    expect(row('clans')).toMatchObject({ label: 'War Clans' });
    expect(row('clans')).not.toHaveProperty('icon');
  });

  it('still adds a faction for someone who picked no icon, before there is room for them', async () => {
    withoutIcons();
    // Nothing has been loaded since, so the refusal comes as a surprise.
    manage(look);
    press('New faction');
    fireEvent.change(nameField(), { target: { value: 'Void Pirates' } });
    await share('Add faction');
    const [added] = server.tables.custom_factions.filter((f) => f.label === 'Void Pirates');
    expect(added).toBeDefined();
    expect(added).not.toHaveProperty('icon');
    expect(store().factions.filter((f) => f.label === 'Void Pirates')).toHaveLength(1);
  });

  it('leaves an icon of a newer version alone', async () => {
    server.edit('custom_factions', 'clans', { icon: 'from_the_future' });
    await store().initializeFactions();
    manage(look);
    press('Edit Clans');
    expect(screen.getByRole('group', { name: 'Icon' }).textContent).toMatch(/newer icon/);
    fireEvent.change(nameField(), { target: { value: 'War Clans' } });
    await share('Update faction');
    expect(row('clans')).toMatchObject({ label: 'War Clans', icon: 'from_the_future' });
  });
});

describe('where icons are shown', () => {
  it.each(['modern', 'console'] as const)('stands beside every name in %s', async (look) => {
    const { container } = show(look);
    const near = (text: RegExp) => screen.getAllByText(text)[0].closest('p, li, button');
    act(() => choose({ kind: 'system', id: 'sys' }, true));
    await waitFor(() => expect(drawn(near(/^Hutt Cartel/))).toBe('hutt'));
    // A share of a faction that is gone says so, and does not pass for another.
    expect(drawn(screen.getByText('Unknown faction (forgotten)').closest('li'))).toBe('unknown');
    expect(container.querySelector('.p-dot')).toBeNull();
    act(() => choose({ kind: 'fleet', id: 'f' }, true));
    await waitFor(() => expect(drawn(near(/^Sith Empire/))).toBe('sith'));
  });

  it('is on the plate of a folded desk', async () => {
    useGalaxyUIStore.setState({ deskFolded: true });
    show('console');
    act(() => choose({ kind: 'fleet', id: 'f' }));
    const plate = await screen.findByRole('button', { name: 'Details' });
    expect(drawn(plate.parentElement)).toBe('sith');
  });

  it('stands in the list of factions to choose from, and follows the choice', () => {
    show('console');
    press('Build');
    const field = () => screen.getByRole('combobox', { name: 'Faction' });
    fireEvent.change(field(), { target: { value: 'galactic_republic' } });
    expect(drawn(field().parentElement)).toBe('republic');
    fireEvent.change(field(), { target: { value: 'hutt_cartel' } });
    expect(drawn(field().parentElement)).toBe('hutt');
  });

  it('is on the filters and the search results, without a way for visitors to change it', () => {
    role.isAdmin = false;
    show('modern');
    press('Filters');
    for (const [name, icon] of [
      ['Galactic Republic', 'republic'],
      ['Contested', 'contested'],
    ])
      expect(drawn(screen.getByRole('switch', { name: new RegExp(name) }))).toBe(icon);
    expect(screen.queryByRole('button', { name: 'Manage factions' })).toBeNull();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    press(/Search or do anything/);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Dawn' } });
    expect(drawn(within(screen.getByRole('listbox')).getByText('Dawn').parentElement)).toBe('sith');
  });
});

it('shares an icon that was changed after the answer to a new faction got lost', async () => {
  const faction = { id: 'moon', label: 'Moon', markerColor: '#111111', barColor: '#222222' };
  let arrive = () => {};
  server.intercept = (request, go) => {
    if (request.table !== 'custom_factions' || request.method === 'GET') return go();
    arrive = () => void go();
    throw new TypeError('Failed to fetch');
  };
  expect(await store().createFaction({ ...faction, icon: 'witches' })).toBe(false);
  // It was still on its way.
  arrive();
  expect(row('moon')).toMatchObject({ icon: 'witches' });
  server.intercept = null;
  expect(await store().createFaction({ ...faction, icon: 'jedi' })).toBe(true);
  expect(row('moon')).toMatchObject({ icon: 'jedi', label: 'Moon' });
  expect(server.tables.custom_factions.filter((f) => f.id === 'moon')).toHaveLength(1);
});

it('keeps an icon through an edit in the version of the map that knows none', async () => {
  server.edit('custom_factions', 'clans', { icon: 'mandalorian' });
  // Word for word what the released map sends when someone renames a faction.
  const { error } = await supabase.from('custom_factions').upsert(
    {
      id: 'clans',
      label: 'Renamed',
      marker_color: '#111111',
      bar_color: '#222222',
      sort_order: 9,
      is_builtin: false,
      created_by: 'ada',
    },
    { onConflict: 'id' },
  );
  expect(error).toBeNull();
  expect(row('clans')).toMatchObject({ label: 'Renamed', icon: 'mandalorian' });
});

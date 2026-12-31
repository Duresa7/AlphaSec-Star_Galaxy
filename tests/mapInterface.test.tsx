import { cleanup, render, renderHook, screen, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Fleet, MapConflict, PendingChange, StarSystem } from '../src/types';

const role = vi.hoisted(() => ({ isAdmin: true }));
vi.mock('@/lib/supabase', () => ({ supabase: null, supabaseConfigured: false }));
vi.mock('@/hooks/useRole', () => ({ useRole: () => role }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ session: null, profile: null, signOut: vi.fn() }),
}));

import Classic from '../src/components/map/classic/Classic';
import Console from '../src/components/map/console/Console';
import { finishBuilder, outfitFleet, remove, setControl } from '../src/components/map/core/actions';
import { choose, resolveSelection } from '../src/components/map/core/selection';
import { changeSummary, useSaving } from '../src/components/map/core/saving';
import Modern from '../src/components/map/modern/Modern';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';
import { useGalaxySelectionStore } from '../src/store/galaxySelectionStore';
import { useGalaxyUIStore } from '../src/store/galaxyUIStore';

const planet: StarSystem = {
  id: 'custom-1',
  name: 'Vhal',
  position: new THREE.Vector3(10, 0, 10),
  faction: 'neutral',
  starType: 'white',
  importance: 'minor',
  description: '',
  region: 'unknown_regions',
  planets: [
    {
      id: 'custom-1-prime',
      systemId: 'custom-1',
      name: 'Vhal',
      type: 'terrestrial',
      position: new THREE.Vector3(),
      radius: 1,
      faction: 'neutral',
      description: '',
    },
  ],
};
const fleet: Fleet = {
  id: 'custom-fleet-1',
  name: 'Dawn',
  faction: 'neutral',
  position: new THREE.Vector3(),
  shipCount: 42,
  modelType: 'valor',
};

const data = () => useGalaxyDataStore.getState();
const looks = { Classic, Modern, Console };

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
  role.isAdmin = true;
  await data().discardAllChanges();
  useGalaxyDataStore.setState({ isLoading: false, loadError: null, conflicts: [] });
  useGalaxySelectionStore.getState().setSelectedSystem(null);
  await data().addCustomSystem(planet);
  await data().addCustomFleet(fleet);
});

function show(Look: typeof Modern) {
  return render(
    <MemoryRouter>
      <Look load="ready" onRetry={vi.fn()} tour={false} onTour={vi.fn()} />
    </MemoryRouter>,
  );
}

describe.each(Object.entries(looks))('%s', (_, Look) => {
  it('shows the same place, selection and unsaved changes as the other looks', () => {
    choose({ kind: 'system', id: 'custom-1' }, true);
    show(Look);
    expect(screen.getAllByText('Vhal').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(data().pendingChanges).toHaveLength(2);
  });

  it('gives viewers nothing that edits', () => {
    role.isAdmin = false;
    choose({ kind: 'system', id: 'custom-1' }, true);
    show(Look);
    expect(screen.queryByRole('button', { name: /edit|move|delete|build|save/i })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Edit' })).toBeNull();
  });

  it('offers a retry when the map did not load', () => {
    cleanup();
    const onRetry = vi.fn();
    render(
      <MemoryRouter>
        <Look load="failed" onRetry={onRetry} tour={false} onTour={vi.fn()} />
      </MemoryRouter>,
    );
    screen.getByRole('button', { name: 'Try again' }).click();
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

describe('choosing a look', () => {
  it('is remembered on this device', () => {
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { getItem: () => null, setItem });
    useGalaxyUIStore.getState().setLook('console');
    expect(setItem).toHaveBeenCalledWith('map_look', 'console');
    expect(useGalaxyUIStore.getState().look).toBe('console');
    useGalaxyUIStore.getState().setLook('modern');
  });
});

describe('what the save bar says', () => {
  const conflict = (extra: Partial<MapConflict> = {}): MapConflict => ({
    kind: 'system',
    id: 'custom-1',
    name: 'Vhal',
    deleted: false,
    ...extra,
  });
  const change = (kind: PendingChange['change']): PendingChange => ({
    kind: 'system',
    id: 'custom-1',
    name: 'Vhal',
    change: kind,
    fields: ['climate'],
  });
  const saving = (conflicts: MapConflict[], pendingChanges = [change('edited')]) => {
    const { result } = renderHook(() => useSaving());
    act(() => useGalaxyDataStore.setState({ conflicts, pendingChanges }));
    const { title, detail, actions } = result.current!;
    return { title, detail, actions: actions.map((a) => a.label) };
  };

  it('tells the four kinds of conflict apart', () => {
    expect(saving([conflict()])).toMatchObject({
      title: 'Someone else also changed Vhal',
      actions: ['Use theirs', 'Keep mine'],
    });
    expect(saving([conflict()], [change('deleted')])).toMatchObject({
      title: 'Someone else changed Vhal, which you deleted',
      actions: ['Bring theirs back', 'Delete it anyway'],
    });
    expect(saving([conflict({ deleted: true })])).toMatchObject({
      title: 'Someone else deleted Vhal',
      actions: ['Download mine', 'Let it go'],
    });
    expect(saving([conflict({ collision: true })])).toMatchObject({
      actions: ['Download mine', 'Use the shared one'],
    });
  });

  it('says how many choices saving waits for', () => {
    const many = [conflict(), conflict({ id: 'b' }), conflict({ id: 'c' })];
    expect(saving(many).detail).toContain('this and 2 more choices');
  });

  it('sums up a change in words', () => {
    const fields = ['factionControl', 'composition', 'shipCount'];
    expect(changeSummary({ ...change('edited'), fields })).toBe('faction control, ships');
    expect(changeSummary(change('created'))).toBe('new');
  });
});

describe('actions', () => {
  it('hands a planet to whoever holds the most of it', () => {
    const [prime] = planet.planets;
    setControl(prime, 'sith_empire', 80);
    const saved = data().systems.find((s) => s.id === 'custom-1')!;
    expect(saved.planets[0].factionControl).toEqual({ sith_empire: 80, neutral: 20 });
    expect(saved.planets[0].faction).toBe('sith_empire');
    expect(saved.faction).toBe('sith_empire');
  });

  it('keeps the total of a fleet without a ship list when its builder is used', () => {
    outfitFleet(data().fleets.find((f) => f.id === fleet.id)!);
    const { builder, setBuilder } = useGalaxyUIStore.getState();
    if (builder?.kind !== 'fleet') throw new Error('Expected the fleet builder');
    setBuilder({ ...builder, draft: { ...builder.draft, commander: 'Moff Dracen' } });
    finishBuilder();
    expect(data().fleets.find((f) => f.id === fleet.id)).toMatchObject({
      commander: 'Moff Dracen',
      shipCount: 42,
    });
  });

  it('deletes at once and leaves an undo', () => {
    remove(resolveSelection({ kind: 'system', id: 'custom-1' })!);
    expect(data().systems.some((s) => s.id === 'custom-1')).toBe(false);
    expect(useGalaxyUIStore.getState().toast).toMatchObject({
      undo: { kind: 'system', id: 'custom-1' },
    });
    data().undo();
    expect(data().systems.some((s) => s.id === 'custom-1')).toBe(true);
  });
});

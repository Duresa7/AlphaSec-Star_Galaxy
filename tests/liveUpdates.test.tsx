import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/*
 * The database leaves large columns that did not change out of its live messages. Such a message
 * says that something happened, not what the row looks like now.
 */

type Row = Record<string, unknown>;
const db = vi.hoisted(() => {
  const state = {
    tables: {} as Record<string, Row[]>,
    listeners: {} as Record<string, (payload: unknown) => void>,
    /** Every read of one row, and every read of a whole table. */
    single: [] as string[],
    whole: [] as string[],
    writes: [] as Row[],
    /** Holds back or fails reads of one row. */
    answer: null as null | ((row: Row | null) => Promise<Row | null>),
  };
  const query = (table: string) => {
    const filters: Array<[string, unknown]> = [];
    let patch: Row | null = null;
    const found = () =>
      (state.tables[table] ?? []).filter((r) => filters.every(([k, v]) => r[k] === v));
    const q = {
      select: () => q,
      order: () => q,
      limit: () => q,
      gt: () => q,
      abortSignal: () => q,
      returns: () => q,
      eq: (key: string, value: unknown) => (filters.push([key, value]), q),
      update: (next: Row) => ((patch = next), q),
      maybeSingle: async () => {
        const row = found()[0] ?? null;
        if (patch) {
          if (!row) return { data: null, error: null };
          state.writes.push(patch);
          Object.assign(row, patch, { updated_at: stampOf(9) });
          return { data: structuredClone(row), error: null };
        }
        const read = structuredClone(row);
        if (table === 'app_settings' || table === 'profiles') return { data: read, error: null };
        state.single.push(`${table}/${String(filters[0]?.[1])}`);
        try {
          return { data: state.answer ? await state.answer(read) : read, error: null };
        } catch (error) {
          return { data: null, error };
        }
      },
      then: (done: (result: unknown) => unknown) => {
        state.whole.push(table);
        return Promise.resolve({
          data: structuredClone(found()),
          count: found().length,
          error: null,
        }).then(done);
      },
    };
    return q;
  };
  const stampOf = (n: number) => `2026-12-30T10:00:0${n}.000001+00:00`;
  const channel = {
    on: (_: unknown, { table }: { table: string }, listener: (payload: unknown) => void) => {
      state.listeners[table] = listener;
      return channel;
    },
    subscribe: () => channel,
  };
  const supabase = {
    from: query,
    channel: () => channel,
    removeChannel: async () => {},
    auth: {
      getUser: async () => ({ data: { user: { id: 'me' } }, error: null }),
      getSession: async () => ({ data: { session: { user: { id: 'me' } } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  };
  return { state, supabase, stampOf };
});
vi.mock('@/lib/supabase', () => ({ supabase: db.supabase, supabaseConfigured: true }));

import { useSharedMap } from '../src/components/map/core/useSharedMap';
import { ToastHost } from '../src/components/map/core/overlays';
import { choose } from '../src/components/map/core/selection';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';
import { useGalaxySelectionStore } from '../src/store/galaxySelectionStore';
import { useGalaxyUIStore } from '../src/store/galaxyUIStore';

const data = () => useGalaxyDataStore.getState();
const system = () => data().systems.find((s) => s.id === 'sys');
const fleet = () => data().fleets.find((f) => f.id === 'fleet');
const { state, stampOf } = db;

const planets = () => [
  { id: 'a', name: 'Vhal', type: 'ice', faction: 'sith_empire', description: 'Long record' },
  { id: 'b', name: 'Ord', type: 'desert', faction: 'hutt_cartel', description: 'Another' },
];
const at = { position_x: 1, position_y: 0, position_z: 1 };
const SYSTEM = () => ({
  id: 'sys',
  name: 'Vhal',
  ...at,
  custom_color: null,
  marker_size: 2,
  planets: planets(),
  created_by: 'someone',
  updated_at: stampOf(1),
});
const FLEET = () => ({
  id: 'fleet',
  name: 'Dawn',
  ...at,
  faction: 'neutral',
  ship_count: 12,
  model_type: 'valor',
  marker_size: 2,
  commander: 'Old',
  composition: [{ catalogId: 'republic-valor', name: 'Valor', shipClass: 'Cruiser', quantity: 12 }],
  created_by: 'someone',
  updated_at: stampOf(1),
});

const stored = (table: string): Row => state.tables[table][0];
const tell = (table: string, row: Row, eventType = 'UPDATE') =>
  act(async () => {
    state.listeners[table]({
      eventType,
      new: eventType === 'DELETE' ? {} : structuredClone(row),
      old: { id: row.id },
    });
    // Messages that come faster than this are handled together.
    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(110);
    else await new Promise((resolve) => setTimeout(resolve, 110));
  });
/** Someone else saves some columns. The large one is only sent when it is one of them. */
const theirs = (table: string, n: number, patch: Row, without = ['planets', 'composition']) => {
  Object.assign(stored(table), patch, { updated_at: stampOf(n) });
  const sent = Object.entries(stored(table)).filter(([k]) => k in patch || !without.includes(k));
  return tell(table, Object.fromEntries(sent));
};
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
/** Keeps reads of one row waiting until they are let through, each with the row it had read. */
const holdReads = () => {
  const waiting: Array<() => void> = [];
  state.answer = (row) => new Promise((resolve) => waiting.push(() => resolve(row)));
  return waiting;
};

beforeEach(async () => {
  vi.useRealTimers();
  Object.assign(state, { single: [], whole: [], writes: [], answer: null });
  state.tables = {
    custom_systems: [SYSTEM()],
    custom_fleets: [FLEET()],
    custom_factions: [],
    profiles: [{ id: 'me', role: 'admin' }],
    app_settings: [{ key: 'current_year', value: 180 }],
  };
  await data().discardAllChanges();
  useGalaxySelectionStore.getState().setSelectedSystem(null);
  useGalaxyUIStore.setState({ toast: null, placement: null, builder: null });
  renderHook(() => useSharedMap());
  await settle();
  expect(data().loadError).toBeNull();
  state.whole = [];
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('a live message without its large column', () => {
  it('fetches that one row and nothing else, and keeps every planet', async () => {
    await theirs('custom_systems', 2, { marker_size: 5 });
    await settle();
    expect(system()?.planets.map((p) => [p.name, p.faction])).toEqual([
      ['Vhal', 'sith_empire'],
      ['Ord', 'hutt_cartel'],
    ]);
    expect(system()?.markerSize).toBe(5);
    expect(state.single).toEqual(['custom_systems/sys']);
    expect(state.whole).toEqual([]);
  });

  it('cannot become the base for a save', async () => {
    const waiting = holdReads();
    await theirs('custom_systems', 2, { marker_size: 5 });
    expect(system()?.planets).toHaveLength(2);
    data().updatePlanetStats('sys', 'a', { climate: 'cold' });
    // The server refuses it, and then it takes a look at the row, which has to wait as well.
    void data().saveAllChanges();
    await settle();
    expect(state.writes).toEqual([]);
    expect(stored('custom_systems').planets).toEqual(planets());
    state.answer = null;
    await act(async () => waiting.forEach((go) => go()));
    await settle();
    data().resolveConflict(data().conflicts[0], 'local');
    await act(() => data().saveAllChanges());
    expect(stored('custom_systems').planets).toEqual([
      { ...planets()[0], climate: 'cold' },
      planets()[1],
    ]);
  });

  it('does the same for the ships of a fleet', async () => {
    await theirs('custom_fleets', 2, { commander: 'New' });
    await settle();
    expect(fleet()).toMatchObject({ commander: 'New', shipCount: 12 });
    expect(fleet()?.composition).toHaveLength(1);
    expect(state.single).toEqual(['custom_fleets/fleet']);
  });

  it.each(['name', 'custom_color', 'position_x', 'marker_size'])(
    'is not used when %s is missing either',
    async (column) => {
      await theirs('custom_systems', 2, {}, [column]);
      expect(state.single).toHaveLength(1);
      await settle();
      expect(system()).toMatchObject({ name: 'Vhal', markerSize: 2, position: { x: 1 } });
    },
  );

  it('is recognised when the column is there but empty', async () => {
    stored('custom_systems').updated_at = stampOf(2);
    await tell('custom_systems', { ...stored('custom_systems'), planets: null });
    await settle();
    expect(system()?.planets).toHaveLength(2);
  });

  it('is recognised when the server says the message was cut short', async () => {
    stored('custom_systems').updated_at = stampOf(2);
    await act(async () =>
      state.listeners.custom_systems({
        eventType: 'UPDATE',
        new: { ...stored('custom_systems'), planets: [] },
        old: { id: 'sys' },
        errors: ['Error 413: Payload Too Large'],
      }),
    );
    await settle();
    expect(system()?.planets).toHaveLength(2);
  });

  it('asks nothing when it only repeats what is already here', async () => {
    const { planets: _, ...rest } = stored('custom_systems');
    await tell('custom_systems', rest);
    expect(state.single).toEqual([]);
    expect(system()?.planets).toHaveLength(2);
  });
});

describe('while the row is being fetched', () => {
  it('keeps a newer complete message over the older row that was fetched', async () => {
    const waiting = holdReads();
    await theirs('custom_systems', 2, { marker_size: 3 });
    await theirs('custom_systems', 3, { planets: [planets()[0]] });
    expect(system()?.planets).toHaveLength(1);
    await act(async () => waiting.forEach((go) => go()));
    await settle();
    expect(system()).toMatchObject({ planets: [{ name: 'Vhal' }], markerSize: 3 });
  });

  it('fetches once more when another incomplete message arrives, not once for each', async () => {
    const waiting = holdReads();
    await theirs('custom_systems', 2, { marker_size: 3 });
    await theirs('custom_systems', 3, { marker_size: 4 });
    await theirs('custom_systems', 4, { marker_size: 5 });
    expect(state.single).toHaveLength(1);
    await act(async () => waiting.shift()!());
    await act(async () => waiting.shift()!());
    await settle();
    expect(state.single).toHaveLength(2);
    expect(system()?.markerSize).toBe(5);
  });

  it('ignores an older message that arrives late', async () => {
    await theirs('custom_systems', 3, { marker_size: 4 });
    await settle();
    const { planets: _, ...old } = { ...stored('custom_systems'), updated_at: stampOf(2) } as Row;
    await tell('custom_systems', { ...old, marker_size: 1 });
    await settle();
    expect(state.single).toHaveLength(1);
    expect(system()?.markerSize).toBe(4);
  });

  it('does not bring back a row that was deleted meanwhile', async () => {
    const waiting = holdReads();
    await theirs('custom_systems', 2, { marker_size: 3 });
    const [row] = state.tables.custom_systems.splice(0);
    await tell('custom_systems', row, 'DELETE');
    expect(system()).toBeUndefined();
    await act(async () => waiting.forEach((go) => go()));
    await settle();
    expect(system()).toBeUndefined();
  });

  it('treats a row that is no longer there as deleted, and says so', async () => {
    render(<ToastHost />);
    act(() => choose({ kind: 'system', id: 'sys' }, false));
    const row = stored('custom_systems');
    state.tables.custom_systems = [];
    const { planets: _, ...rest } = { ...row, updated_at: stampOf(2) } as Row;
    await tell('custom_systems', rest);
    await settle();
    expect(system()).toBeUndefined();
    expect(useGalaxyUIStore.getState().toast?.message).toBe('Someone else deleted Vhal');
  });

  it('asks about unsaved work on the same item, and keeps it', async () => {
    data().updatePlanetStats('sys', 'a', { climate: 'cold' });
    await theirs('custom_systems', 2, { marker_size: 5 });
    await settle();
    expect(data().conflicts).toMatchObject([{ id: 'sys', deleted: false }]);
    expect(system()?.planets.map((p) => p.climate)).toEqual(['cold', undefined]);
    act(() => data().resolveConflict(data().conflicts[0], 'local'));
    expect(system()).toMatchObject({ markerSize: 5 });
    expect(system()?.planets).toHaveLength(2);
  });

  it('tries again after a failure, then says the map may be out of date', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    state.answer = async () => {
      throw new Error('offline');
    };
    await theirs('custom_systems', 2, { marker_size: 5 });
    expect(system()).toMatchObject({ markerSize: 2 });
    expect(system()?.planets).toHaveLength(2);
    expect(data().loadError).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(state.single.length).toBeGreaterThan(1);
    expect(state.single.length).toBeLessThan(6);
    expect(data().loadError).toBeTruthy();
    expect(system()?.planets).toHaveLength(2);
  });

  it('recovers by itself when a later try works', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    let tries = 0;
    state.answer = async (row) => {
      if (!tries++) throw new Error('offline');
      return row;
    };
    await theirs('custom_systems', 2, { marker_size: 5 });
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(system()).toMatchObject({ markerSize: 5 });
    expect(data().loadError).toBeNull();
  });

  it('stops when the map is left', async () => {
    const waiting = holdReads();
    await theirs('custom_systems', 2, { marker_size: 5 });
    cleanup();
    await act(async () => waiting.forEach((go) => go()));
    expect(system()?.markerSize).toBe(2);
  });
});

describe('the year', () => {
  it('is read again when the message leaves it out', async () => {
    stored('app_settings').value = 250;
    await tell('app_settings', { key: 'current_year', updated_at: stampOf(2) });
    await settle();
    expect(data().currentYear).toBe(250);
  });
});

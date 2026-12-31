import { useGalaxySelectionStore } from '@/store/galaxySelectionStore';
import { MapConflictError } from '@/data/mapConflict';
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FactionConfig, Fleet, StarSystem } from '../src/types';
import {
  TOPDOWN_MARKER_MAX_SIZE,
  TOPDOWN_MARKER_MIN_SIZE,
} from '../src/config/topDownMarkerConfig';

const mocks = vi.hoisted(() => ({
  deleteFactionFromDb: vi.fn<() => Promise<{ systems: StarSystem[]; fleets: Fleet[] }>>(),
  loadFactions: vi.fn<() => Promise<FactionConfig[]>>(async () => []),
  loadCustomSystems: vi.fn<() => Promise<StarSystem[]>>(async () => []),
  loadCustomFleets: vi.fn<() => Promise<Fleet[]>>(async () => []),
  loadMapRow: vi.fn<() => Promise<StarSystem | Fleet | null>>(async () => null),
  insertCustomSystem: vi.fn(async (item: StarSystem) => item),
  saveSystem: vi.fn(async (item: StarSystem) => item),
  deleteCustomSystem: vi.fn(async () => {}),
  insertCustomFleet: vi.fn(async (item: Fleet) => item),
  saveFleet: vi.fn(async (item: Fleet) => item),
  deleteCustomFleet: vi.fn(async () => {}),
  logAction: vi.fn(async () => {}),
  loadSetting: vi.fn<() => Promise<number | null>>(async () => null),
  updateSetting: vi.fn(async () => {}),
  getAuthenticatedUserId: vi.fn<() => Promise<string | null>>(async () => 'user-1'),
}));

vi.mock('@/data/supabaseStorage', () => ({
  deleteFactionFromDb: mocks.deleteFactionFromDb,
  loadCustomSystems: mocks.loadCustomSystems,
  loadCustomFleets: mocks.loadCustomFleets,
  loadMapRow: mocks.loadMapRow,
  mayEditMap: async () => true,
  insertCustomSystem: mocks.insertCustomSystem,
  saveSystem: mocks.saveSystem,
  deleteCustomSystem: mocks.deleteCustomSystem,
  insertCustomFleet: mocks.insertCustomFleet,
  saveFleet: mocks.saveFleet,
  deleteCustomFleet: mocks.deleteCustomFleet,
  logAction: mocks.logAction,
  loadFactions: mocks.loadFactions,
  loadSetting: mocks.loadSetting,
  updateSetting: mocks.updateSetting,
  getAuthenticatedUserId: mocks.getAuthenticatedUserId,
}));

vi.mock('@/lib/supabase', () => ({
  supabaseConfigured: true,
  supabase: {
    auth: {
      getUser: vi.fn(async () => ({ data: { user: { id: 'user-1' } }, error: null })),
    },
  },
}));

import { useFactionStore } from '@/store/factionStore';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const buildSystem = (id: string): StarSystem => ({
  id,
  name: id,
  position: new THREE.Vector3(0, 0, 0),
  faction: 'neutral',
  starType: 'white',
  importance: 'minor',
  description: `${id} description`,
  region: 'unknown_regions',
  planets: [
    {
      id: `${id}-prime`,
      name: `${id} Prime`,
      type: 'terrestrial',
      position: new THREE.Vector3(0, 0, 0),
      radius: 1,
      faction: 'neutral',
      description: `${id} Prime description`,
      systemId: id,
    },
  ],
});

const buildFleet = (id: string): Fleet => ({
  id,
  name: id,
  faction: 'neutral',
  position: new THREE.Vector3(0, 0, 0),
  shipCount: 10,
  modelType: 'republic',
});

describe('useGalaxyDataStore.saveAllChanges', () => {
  beforeEach(() => {
    useGalaxyDataStore.getState().forgetChanges();
    vi.clearAllMocks();
    useFactionStore.setState(useFactionStore.getInitialState());
    mocks.loadMapRow.mockReset();
    mocks.loadCustomSystems.mockReset();
    mocks.loadCustomFleets.mockReset();
    mocks.loadSetting.mockReset();
    mocks.saveSystem.mockReset();
    mocks.saveFleet.mockReset();
    mocks.updateSetting.mockReset();
    mocks.logAction.mockReset();
    mocks.getAuthenticatedUserId.mockReset();

    mocks.loadCustomSystems.mockResolvedValue([]);
    mocks.loadCustomFleets.mockResolvedValue([]);
    mocks.loadSetting.mockResolvedValue(null);
    mocks.getAuthenticatedUserId.mockResolvedValue('user-1');
    mocks.saveSystem.mockImplementation(async (system) => {
      if (system.id === 'system-fail') throw new Error('failed write');
      return system;
    });
    mocks.saveFleet.mockImplementation(async (fleet) => fleet);
    mocks.updateSetting.mockResolvedValue(undefined);
    mocks.logAction.mockResolvedValue(undefined);

    useGalaxyDataStore.setState({
      systems: [buildSystem('system-ok'), buildSystem('system-fail')],
      fleets: [buildFleet('fleet-ok')],
      currentYear: 4100,
      isLoading: false,
    });
  });

  it('retains edits during a save and discards to only what was submitted', async () => {
    const get = useGalaxyDataStore.getState;
    useGalaxyDataStore.setState({
      dirtySystemIds: new Set(),
      dirtyFleetIds: new Set(),
      dirtyTimeline: false,
      hasPendingChanges: false,
    });
    mocks.loadCustomSystems.mockResolvedValue([buildSystem('one'), buildSystem('two')]);
    mocks.loadCustomFleets.mockResolvedValue([buildFleet('alpha'), buildFleet('beta')]);
    await get().initializeData();
    get().updatePlanetStats('one', 'one-prime', { description: 'submitted' });
    get().updateFleetMarkerSize('alpha', 2);
    get().setCurrentYear(200);
    const saving = get().saveAllChanges();
    get().updatePlanetStats('one', 'one-prime', { climate: 'Ice' });
    get().updateCustomSystemMarkerSize('two', 3);
    get().updateFleetMarkerSize('alpha', 4);
    get().updateFleetMarkerSize('beta', 3);
    get().setCurrentYear(201);
    await saving;
    expect(get().dirtySystemIds).toEqual(new Set(['one', 'two']));
    expect(get().dirtyFleetIds).toEqual(new Set(['alpha', 'beta']));
    expect(get().dirtyTimeline).toBe(true);
    expect(mocks.logAction).toHaveBeenCalledWith(
      'planet_stats_updated',
      'system',
      'one-prime',
      'one Prime',
      { fields: ['description'] },
    );
    await get().discardAllChanges();
    const planet = get().systems.find((s) => s.id === 'one')!.planets[0];
    expect(planet.description).toBe('submitted');
    expect(planet.climate).toBeUndefined();
    expect(get().fleets.find((f) => f.id === 'alpha')?.markerSize).toBe(2);
    expect(get().currentYear).toBe(200);
  });

  it('keeps drafts on return, ignores stale loads and preserves realtime changes during load', async () => {
    const get = useGalaxyDataStore.getState;
    mocks.loadCustomSystems.mockResolvedValue([buildSystem('one')]);
    mocks.loadCustomFleets.mockResolvedValue([buildFleet('alpha')]);
    await get().initializeData();
    get().updateCustomSystemMarkerSize('one', 2);
    get().updateFleetMarkerSize('alpha', 4);
    get().setCurrentYear(250);
    const slow = deferred<StarSystem[]>();
    mocks.loadCustomSystems
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue([buildSystem('one'), buildSystem('deleted')]);
    const older = get().initializeData();
    const newer = get().initializeData();
    const loading = get().isLoading;
    get().applyRemoteSystemDelete('deleted');
    get().applyRemoteFleetUpsert(buildFleet('added'));
    get().applyRemoteYear(300);
    await newer;
    slow.resolve([buildSystem('stale')]);
    await older;
    expect(get().systems.find((s) => s.id === 'one')?.markerSize).toBe(2);
    expect(get().fleets.find((f) => f.id === 'alpha')?.markerSize).toBe(4);
    expect(get().currentYear).toBe(250);
    expect(loading).toBe(true);
    await get().discardAllChanges();
    expect(get().systems.some((s) => ['deleted', 'stale'].includes(s.id))).toBe(false);
    expect(get().fleets.some((f) => f.id === 'added')).toBe(true);
    expect(get().currentYear).toBe(300);
  });

  it('blocks saving over an unseen map until retry succeeds', async () => {
    const get = useGalaxyDataStore.getState;
    mocks.loadCustomFleets.mockRejectedValueOnce(new Error('offline'));
    await get().initializeData();
    get().updateCustomSystemMarkerSize('system-ok', 4);
    await get().saveAllChanges();
    expect(mocks.saveSystem).not.toHaveBeenCalled();
    expect(get().loadError).toBeTruthy();
    expect(get().hasPendingChanges).toBe(true);
    mocks.loadCustomSystems.mockResolvedValue([buildSystem('system-ok')]);
    await get().initializeData();
    expect(get().loadError).toBeNull();
    expect(get().conflicts[0]?.id).toBe('system-ok');
    get().resolveConflict(get().conflicts[0], 'local');
    await get().saveAllChanges();
    expect(get().hasPendingChanges).toBe(false);
  });

  const get = useGalaxyDataStore.getState;
  const world = {
    ...buildSystem('world'),
    isCustom: true,
    stored: { updatedAt: 'v1', planets: [] },
  };
  const armada = { ...buildFleet('armada'), isCustom: true, stored: { updatedAt: 'v1' } };
  const newWorld = { ...buildSystem('new'), isCustom: true };
  const newFleet = { ...buildFleet('new-fleet'), isCustom: true };
  const system = (id = world.id) => get().systems.find((s) => s.id === id);
  const fleet = (id = armada.id) => get().fleets.find((f) => f.id === id);
  async function load() {
    mocks.loadCustomSystems.mockResolvedValue([world]);
    mocks.loadCustomFleets.mockResolvedValue([armada]);
    await get().initializeData();
  }

  it('stages placements and removals until Save and preserves hidden rows across reload', async () => {
    await load();
    await get().addCustomSystem(newWorld);
    await get().addCustomFleet(newFleet);
    get().updateFleetStats(newFleet.id, { commander: 'New' });
    get().updatePlanetStats(world.id, 'world-prime', { terrain: 'Dry' });
    useGalaxySelectionStore.getState().setSelectedSystem(world.id);
    await get().removeCustomSystem(world.id);
    await get().removeCustomFleet(armada.id);
    expect(useGalaxySelectionStore.getState().selectedSystemId).toBeNull();
    expect(mocks.getAuthenticatedUserId).not.toHaveBeenCalled();
    expect(mocks.logAction).not.toHaveBeenCalled();
    expect(mocks.insertCustomSystem).not.toHaveBeenCalled();
    expect(mocks.deleteCustomFleet).not.toHaveBeenCalled();
    await get().initializeData();
    expect(system()).toBeUndefined();
    expect(fleet()).toBeUndefined();
    expect(fleet(newFleet.id)?.commander).toBe('New');
    const changes = get().pendingChanges;
    expect(changes.map((c) => c.change).sort()).toEqual([
      'created',
      'created',
      'deleted',
      'deleted',
    ]);
    get().dismissWriteError();
    get().applyRemoteYear(193);
    expect(get().pendingChanges).toBe(changes);
    await get().saveAllChanges();
    expect(mocks.deleteCustomSystem).toHaveBeenCalledWith(world.id, 'v1');
    expect(mocks.deleteCustomFleet).toHaveBeenCalledWith(armada.id, 'v1');
    expect(mocks.insertCustomFleet).toHaveBeenCalledWith(
      expect.objectContaining({ commander: 'New' }),
      'user-1',
    );
    expect(mocks.insertCustomSystem).toHaveBeenCalledTimes(1);
    expect(mocks.saveSystem).not.toHaveBeenCalled();
    expect(mocks.saveFleet).not.toHaveBeenCalled();
    expect(mocks.logAction).toHaveBeenCalledTimes(4);
    expect(get().canUndo).toBe(false);
    await get().discardAllChanges();
    expect(system()).toBeUndefined();
    expect(fleet(newFleet.id)?.commander).toBe('New');
  });

  it('drops a new draft on removal, allows undo, and cannot replace or remove bundled data', async () => {
    await load();
    await get().addCustomSystem({ ...newWorld, id: 'tython' });
    await get().removeCustomSystem('tython');
    get().renameCustomSystem('tython', 'Renamed');
    expect(system('tython')?.name).toBe('Tython');
    await get().addCustomFleet({ ...newFleet, id: armada.id });
    expect(fleet()).toEqual(armada);
    await get().addCustomSystem(newWorld);
    await get().removeCustomSystem(newWorld.id);
    expect(system(newWorld.id)).toBeUndefined();
    expect(get().hasPendingChanges).toBe(false);
    get().undo();
    expect(system(newWorld.id)).toEqual(newWorld);
    get().undo();
    expect(system(newWorld.id)).toBeUndefined();
    expect(get().canUndo).toBe(false);
    await get().addCustomFleet(newFleet);
    await get().removeCustomFleet(newFleet.id);
    await get().saveAllChanges();
    expect(mocks.insertCustomFleet).not.toHaveBeenCalled();
    expect(mocks.deleteCustomFleet).not.toHaveBeenCalled();
    expect(get().canUndo).toBe(false);
  });

  it('groups typing and slider updates but keeps different actions and drag commits separate', async () => {
    await load();
    get().updateFleetStats(armada.id, { name: 'A' });
    get().updateFleetStats(armada.id, { name: 'AB' });
    get().updateFleetMarkerSize(armada.id, 2);
    get().updateFleetMarkerSize(armada.id, 3);
    const pos = new THREE.Vector3(3, 2, 1);
    get().previewCustomFleetPosition(armada.id, pos);
    get().updateCustomFleetPosition(armada.id, pos);
    get().updateCustomFleetPosition(armada.id, new THREE.Vector3(5, 4, 3));
    get().undo();
    expect(fleet()?.position).toEqual(pos);
    get().undo();
    expect(fleet()?.position).toEqual(armada.position);
    expect(get().pendingChanges[0].fields.sort()).toEqual(['markerSize', 'name']);
    get().undo();
    expect(fleet()).toMatchObject({ name: 'AB' });
    expect(fleet()?.markerSize).toBeUndefined();
    get().undo();
    expect(fleet()).toEqual(armada);
    expect(get().hasPendingChanges).toBe(false);
    expect(mocks.logAction).not.toHaveBeenCalled();
  });

  it('undoes a deletion to the edited draft, reverts one entity and discards to the latest remote values', async () => {
    await load();
    get().updatePlanetStats(world.id, 'world-prime', { description: 'draft' });
    get().setCurrentYear(250);
    await get().removeCustomSystem(world.id);
    get().undo();
    expect(system()?.planets[0].description).toBe('draft');
    get().applyRemoteSystemUpsert({
      ...world,
      name: 'remote',
      stored: { updatedAt: 'v2', planets: [] },
    });
    get().revertChange('system', world.id);
    expect(system()?.name).toBe('remote');
    expect(get().currentYear).toBe(250);
    get().applyRemoteYear(222);
    get().undo();
    expect(get().currentYear).toBe(222);
    expect(get().canUndo).toBe(false);
    expect(get().conflicts).toEqual([]);
    await get().addCustomSystem(newWorld);
    await get().removeCustomFleet(armada.id);
    await get().discardAllChanges();
    expect(fleet()).toEqual(armada);
    expect(system(newWorld.id)).toBeUndefined();
    expect(system()?.name).toBe('remote');
    expect(get().canUndo).toBe(false);
  });

  it('renames only the matching single planet, keeps ids and updates map ownership', async () => {
    await load();
    await get().addCustomSystem({
      ...newWorld,
      planets: [{ ...newWorld.planets[0], name: 'new' }],
    });
    get().renameCustomSystem('new', 'New name');
    expect(system('new')?.planets[0]).toMatchObject({
      id: 'new-prime',
      name: 'New name',
      systemId: 'new',
    });
    get().renameCustomSystem(world.id, 'Changed');
    expect(system()?.planets[0].name).toBe('world Prime');
    get().updatePlanetStats(world.id, 'world-prime', { faction: 'sith_empire' });
    expect(system()?.faction).toBe('sith_empire');
    get().undo();
    expect(system()?.faction).toBe('neutral');
    await get().saveAllChanges();
    expect(mocks.saveSystem).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Changed', id: world.id }),
      'user-1',
      world,
    );
  });

  it('totals composition, preserves legacy counts and leaves loaded data clean', async () => {
    const entry = { name: 'Ship', catalogId: 'ship', quantity: 2, shipClass: 'A', modelType: null };
    const composition = [entry, { ...entry, catalogId: 'two', quantity: 5 }];
    mocks.loadCustomFleets.mockResolvedValue([armada, { ...newFleet, composition }]);
    await get().initializeData();
    expect(fleet(newFleet.id)?.shipCount).toBe(7);
    expect(get().hasPendingChanges).toBe(false);
    get().updateFleetStats(armada.id, { commander: 'One' });
    expect(fleet()?.shipCount).toBe(10);
    get().updateFleetStats(armada.id, { composition, shipCount: 50 });
    expect(fleet()?.shipCount).toBe(7);
    get().updateFleetStats(armada.id, { shipCount: 20 });
    expect(fleet()?.shipCount).toBe(7);
    get().undo();
    expect(fleet()?.shipCount).toBe(10);
    expect(mocks.logAction).not.toHaveBeenCalled();
    await get().saveAllChanges();
    expect(mocks.logAction).toHaveBeenCalledWith('fleet_updated', 'fleet', armada.id, armada.name, {
      fields: ['commander'],
    });
  });

  it('retains only failed work and edits made during save, with undo stopping at saved values', async () => {
    await load();
    await get().addCustomFleet(newFleet);
    await get().removeCustomSystem(world.id);
    get().updateFleetStats(armada.id, { commander: 'A' });
    mocks.getAuthenticatedUserId.mockResolvedValueOnce(null);
    await get().saveAllChanges();
    expect(get().pendingChanges).toHaveLength(3);
    mocks.deleteCustomSystem.mockRejectedValueOnce(new Error('offline'));
    mocks.loadMapRow.mockResolvedValueOnce(world);
    const saving = get().saveAllChanges();
    get().updateFleetStats(newFleet.id, { name: 'Later' });
    get().updateFleetStats(armada.id, { commander: 'AB' });
    await saving;
    expect(
      get()
        .pendingChanges.map((c) => c.change)
        .sort(),
    ).toEqual(['deleted', 'edited', 'edited']);
    expect(get().writeError).toBeTruthy();
    expect(mocks.logAction).toHaveBeenCalledTimes(2);
    get().undo();
    expect(fleet()?.commander).toBe('A');
    get().undo();
    expect(fleet(newFleet.id)?.name).toBe(newFleet.name);
    await get().saveAllChanges();
    expect(mocks.insertCustomFleet).toHaveBeenCalledTimes(1);
    expect(mocks.deleteCustomSystem).toHaveBeenCalledTimes(2);
    expect(get().canUndo).toBe(false);
    expect(system()).toBeUndefined();
  });

  it('reports removed factions and rejected creates by name and keeps both pending', async () => {
    await load();
    await get().addCustomFleet({ ...newFleet, faction: 'gone' });
    await get().addCustomSystem(newWorld);
    mocks.insertCustomSystem.mockRejectedValueOnce({ code: '23514', message: 'check constraint' });
    await get().saveAllChanges();
    expect(get().writeError).toMatch(/new-fleet.*faction/i);
    expect(get().writeError).toMatch(/new.*reject/i);
    expect(get().pendingChanges).toHaveLength(2);
    expect(mocks.insertCustomFleet).not.toHaveBeenCalled();
    expect(mocks.logAction).not.toHaveBeenCalled();
    get().updateFleetStats(newFleet.id, { faction: 'neutral' });
    mocks.insertCustomFleet.mockRejectedValueOnce({
      message: 'Faction no longer exists: neutral',
      code: 'P0001',
    });
    await get().saveAllChanges();
    expect(get().writeError).toMatch(/new-fleet.*faction/i);
    expect(get().pendingChanges).toHaveLength(1);
  });

  it('says why a new ship cannot be saved yet, and keeps it with everything else', async () => {
    const store = useGalaxyDataStore.getState;
    mocks.loadCustomFleets.mockResolvedValueOnce([buildFleet('dawn'), buildFleet('dusk')]);
    await store().initializeData();
    store().updateFleetStats('dawn', { modelType: 'thranta' });
    store().updateFleetStats('dusk', { commander: 'Someone' });
    mocks.saveFleet.mockImplementation(async (item: Fleet) => {
      if (item.modelType === 'thranta')
        throw {
          code: '23514',
          message:
            'new row for relation "custom_fleets" violates check constraint "custom_fleets_model_type_check"',
        };
      return item;
    });
    await store().saveAllChanges();
    expect(store().writeError).toMatch(/dawn.*lead ship.*cannot be saved yet.*update/i);
    expect(store().writeError).not.toMatch(/23514|constraint/);
    expect(store().pendingChanges.map((c) => c.id)).toEqual(['dawn']);
    expect(store().fleets.find((f) => f.id === 'dawn')?.modelType).toBe('thranta');
    // Once the database knows the ship, the same work goes through.
    mocks.saveFleet.mockImplementation(async (item: Fleet) => item);
    await store().saveAllChanges();
    expect(store().pendingChanges).toEqual([]);
  });

  it('settles matching remote deletions, even when queued, but requires consent after a remote edit', async () => {
    await load();
    await get().removeCustomSystem(world.id);
    await get().removeCustomFleet(armada.id);
    const saving = get().saveAllChanges();
    get().applyRemoteSystemDelete(world.id);
    get().applyRemoteFleetUpsert({ ...armada, name: 'Latest', stored: { updatedAt: 'v2' } });
    await saving;
    expect(mocks.deleteCustomSystem).not.toHaveBeenCalled();
    expect(mocks.deleteCustomFleet).not.toHaveBeenCalled();
    expect(get().conflicts).toHaveLength(1);
    expect(get().pendingChanges).toHaveLength(1);
    expect(fleet()).toBeUndefined();
    get().resolveConflict(get().conflicts[0], 'local');
    await get().saveAllChanges();
    expect(mocks.deleteCustomFleet).toHaveBeenCalledWith(armada.id, 'v2');
    expect(get().canUndo).toBe(false);
  });

  it('settles a missed remote delete on refresh without an audit and never resurrects it', async () => {
    await load();
    await get().removeCustomFleet(armada.id);
    mocks.deleteCustomFleet.mockRejectedValueOnce(new MapConflictError());
    mocks.loadCustomFleets.mockResolvedValue([]);
    await get().saveAllChanges();
    expect(get().pendingChanges).toEqual([]);
    expect(get().writeError).toBeNull();
    expect(mocks.logAction).not.toHaveBeenCalled();
    get().undo();
    expect(fleet()).toBeUndefined();
  });

  it('keeps a later insert when the delete echo precedes the response', async () => {
    await load();
    await get().removeCustomFleet(armada.id);
    mocks.deleteCustomFleet.mockImplementationOnce(async () => {
      get().applyRemoteFleetDelete(armada.id);
      get().applyRemoteFleetUpsert({ ...armada, name: 'Replaced', stored: { updatedAt: 'v3' } });
    });
    await get().saveAllChanges();
    expect(fleet()?.name).toBe('Replaced');
    expect(get().canUndo).toBe(false);
  });

  it.each(['before', 'after', 'retry'])(
    'recognises its own insert %s a lost response and retains later edits',
    async (order) => {
      await load();
      await get().addCustomFleet(newFleet);
      const saved = { ...newFleet, stored: { updatedAt: 'v1', createdBy: 'user-1' } };
      mocks.insertCustomFleet.mockImplementationOnce(async () => {
        if (order === 'before') get().applyRemoteFleetUpsert(saved);
        throw new Error('response lost');
      });
      const saving = get().saveAllChanges();
      get().updateFleetStats(newFleet.id, { commander: 'Later' });
      await saving;
      if (order === 'after') get().applyRemoteFleetUpsert(saved);
      if (order === 'retry') mocks.loadMapRow.mockResolvedValueOnce(saved);
      await get().saveAllChanges();
      expect(mocks.insertCustomFleet).toHaveBeenCalledTimes(1);
      expect(mocks.saveFleet).toHaveBeenCalledWith(
        expect.objectContaining({ commander: 'Later' }),
        'user-1',
        saved,
      );
      expect(get().hasPendingChanges).toBe(false);
      expect(mocks.logAction).toHaveBeenCalledTimes(2);
      get().undo();
      expect(fleet(newFleet.id)?.commander).toBe('Later');
    },
  );

  it('does not adopt, overwrite or delete an unrelated row with the same id', async () => {
    await load();
    await get().addCustomSystem(newWorld);
    mocks.insertCustomSystem.mockRejectedValueOnce(new Error('response lost'));
    await get().saveAllChanges();
    const other = { ...newWorld, stored: { updatedAt: 'v1', planets: [], createdBy: 'other' } };
    get().applyRemoteSystemUpsert(other);
    expect(get().conflicts).toHaveLength(1);
    get().resolveConflict(get().conflicts[0], 'local');
    await get().saveAllChanges();
    expect(mocks.saveSystem).not.toHaveBeenCalled();
    expect(mocks.insertCustomSystem).toHaveBeenCalledTimes(1);
    await get().removeCustomSystem(newWorld.id);
    expect(system(newWorld.id)).toEqual(other);
    expect(get().hasPendingChanges).toBe(false);
  });

  it('keeps unrelated remote fields through conflict resolution, undo and save', async () => {
    await load();
    get().updateFleetStats(armada.id, { commander: 'Local' });
    get().updateFleetMarkerSize(armada.id, 3);
    get().applyRemoteFleetUpsert({ ...armada, name: 'Latest', stored: { updatedAt: 'v2' } });
    get().resolveConflict(get().conflicts[0], 'local');
    expect(fleet()).toMatchObject({ name: 'Latest', commander: 'Local', markerSize: 3 });
    // Merging ends the history: what is left is one step back to what is shared.
    get().undo();
    expect(fleet()).toEqual({ ...armada, name: 'Latest', stored: { updatedAt: 'v2' } });
    expect(get().canUndo).toBe(false);
    expect(get().pendingChanges).toEqual([]);
  });

  it('retains only later local actions if an insert receipt arrives after a newer shared edit', async () => {
    await load();
    await get().addCustomFleet(newFleet);
    const receipt = {
      ...newFleet,
      stored: { updatedAt: '2026-12-30T12:00:00.000001Z', createdBy: 'user-1' },
    };
    const newer = {
      ...receipt,
      name: 'Remote',
      stored: { ...receipt.stored, updatedAt: '2026-12-30T12:00:00.000002Z' },
    };
    mocks.insertCustomFleet.mockImplementationOnce(async () => {
      get().applyRemoteFleetUpsert(receipt);
      get().updateFleetStats(newFleet.id, { commander: 'Later' });
      get().applyRemoteFleetUpsert(newer);
      return receipt;
    });
    await get().saveAllChanges();
    get().applyRemoteFleetUpsert(receipt);
    expect(get().pendingChanges[0]).toMatchObject({ change: 'edited', fields: ['commander'] });
    expect(get().conflicts[0]?.collision).toBeFalsy();
    get().undo();
    expect(fleet(newFleet.id)).toEqual(newer);
    expect(get().canUndo).toBe(false);
    expect(mocks.logAction).toHaveBeenCalledTimes(1);
  });

  it('does not restore a row deleted between its insert echo and receipt', async () => {
    await load();
    await get().addCustomSystem(newWorld);
    const saved = { ...newWorld, stored: { updatedAt: 'v4', planets: [], createdBy: 'user-1' } };
    mocks.insertCustomSystem.mockImplementationOnce(async () => {
      get().applyRemoteSystemUpsert(saved);
      get().applyRemoteSystemDelete(newWorld.id);
      return saved;
    });
    await get().saveAllChanges();
    get().applyRemoteSystemUpsert(saved);
    expect(system(newWorld.id)).toBeUndefined();
    expect(get().hasPendingChanges).toBe(false);
    expect(get().canUndo).toBe(false);
    await get().discardAllChanges();
    expect(system(newWorld.id)).toBeUndefined();
  });

  it('does not retry a confirmed delete when a newer row was already delivered', async () => {
    await load();
    await get().removeCustomFleet(armada.id);
    mocks.deleteCustomFleet.mockImplementationOnce(async () => {
      get().applyRemoteFleetUpsert({ ...armada, name: 'Replaced', stored: { updatedAt: 'v5' } });
    });
    await get().saveAllChanges();
    expect(fleet()?.name).toBe('Replaced');
    expect(get().conflicts).toEqual([]);
    expect(get().canUndo).toBe(false);
  });

  it('honours a local removal made while the insert is being confirmed', async () => {
    await load();
    await get().addCustomFleet(newFleet);
    const saved = { ...newFleet, stored: { updatedAt: 'v6', createdBy: 'user-1' } };
    mocks.insertCustomFleet.mockImplementationOnce(async () => {
      await get().removeCustomFleet(newFleet.id);
      get().applyRemoteFleetUpsert(saved);
      return saved;
    });
    await get().saveAllChanges();
    expect(get().pendingChanges[0]?.change).toBe('deleted');
    get().undo();
    expect(fleet(newFleet.id)).toEqual(saved);
    expect(get().canUndo).toBe(false);
  });

  it('does not lose remote fields after undoing a deletion of a locally edited item', async () => {
    await load();
    get().updateFleetMarkerSize(armada.id, 4);
    await get().removeCustomFleet(armada.id);
    get().applyRemoteFleetUpsert({ ...armada, name: 'Remote', stored: { updatedAt: 'v6' } });
    get().undo();
    // The question is still open, so this is what it was before the deletion.
    expect(fleet()).toMatchObject({ name: 'armada', markerSize: 4 });
    expect(get().conflicts).toHaveLength(1);
    get().undo();
    expect(fleet()?.name).toBe('Remote');
    expect(get().canUndo).toBe(false);
  });

  it('clears an uncertain create error on a late matching echo, even when the database normalized a planet', async () => {
    await load();
    const item = {
      ...newWorld,
      planets: [{ ...newWorld.planets[0], description: '', hyperlanes: [] }],
    };
    await get().addCustomSystem(item);
    mocks.insertCustomSystem.mockRejectedValueOnce(new Error('offline'));
    await get().saveAllChanges();
    expect(get().writeError).toBeTruthy();
    get().applyRemoteSystemUpsert({
      ...item,
      planets: [{ ...item.planets[0], hyperlanes: undefined }],
      stored: {
        createdBy: 'user-1',
        updatedAt: 'v7',
        planets: [{ ...item.planets[0], hyperlanes: undefined }],
      },
    });
    expect(get().writeError).toBeNull();
    expect(get().pendingChanges).toEqual([]);
    expect(get().conflicts).toEqual([]);
  });

  it('does not write an uncommitted drag preview when another field is changed', async () => {
    await load();
    get().previewCustomSystemPosition(world.id, new THREE.Vector3(8, 8, 8));
    get().updateCustomSystemMarkerSize(world.id, 4);
    await get().saveAllChanges();
    expect(mocks.saveSystem).toHaveBeenCalledWith(
      expect.objectContaining({ position: world.position }),
      'user-1',
      world,
    );
  });

  it('preserves a full edit after a long pause and coalesces a rapid planet control change', async () => {
    await load();
    const time = vi.spyOn(Date, 'now').mockReturnValue(0);
    get().updatePlanetStats(world.id, 'world-prime', { description: 'First' });
    time.mockReturnValue(2500);
    get().updatePlanetStats(world.id, 'world-prime', { description: 'Second' });
    get().updatePlanetStats(world.id, 'world-prime', {
      faction: 'contested',
      factionControl: { neutral: 50, contested: 50 },
    });
    get().updatePlanetStats(world.id, 'world-prime', {
      faction: 'contested',
      factionControl: { neutral: 40, contested: 60 },
    });
    get().undo();
    expect(system()?.faction).toBe('neutral');
    get().undo();
    expect(system()?.planets[0].description).toBe('First');
    time.mockRestore();
  });

  it('keeps a saved planet edit out of undo after a later remote delete', async () => {
    await load();
    get().updatePlanetStats(world.id, 'world-prime', { description: 'Sent' });
    mocks.saveSystem.mockImplementationOnce(async (item) => {
      get().applyRemoteSystemDelete(world.id);
      return { ...item, stored: { updatedAt: 'v8', planets: [] } };
    });
    await get().saveAllChanges();
    expect(get().canUndo).toBe(false);
    expect(get().hasPendingChanges).toBe(false);
    expect(get().conflicts[0]?.deleted).toBe(true);
    get().resolveConflict(get().conflicts[0], 'remote');
    expect(system()).toBeUndefined();
  });

  it('allows independent custom planet names and never renames bundled planets', async () => {
    await load();
    get().updatePlanetStats('tython', 'tython-prime', { name: 'Forbidden' });
    expect(system('tython')?.planets[0].name).toBe('Tython');
    expect(get().hasPendingChanges).toBe(false);
    get().updatePlanetStats(world.id, 'world-prime', { name: 'New Prime' });
    expect(system()?.name).toBe(world.name);
    expect(system()?.planets[0]).toMatchObject({ name: 'New Prime', id: 'world-prime' });
    await get().addCustomSystem({
      ...newWorld,
      planets: [{ ...newWorld.planets[0], name: 'new' }],
    });
    get().updatePlanetStats('new', 'new-prime', { name: 'Together' });
    expect(system('new')?.name).toBe('Together');
    expect(system('new')?.planets[0].name).toBe('Together');
    get().undo();
    expect(system('new')?.name).toBe('new');
    expect(system('new')?.planets[0].name).toBe('new');
  });

  it('keeps fleet identity and version even if passed an entire object as a stats patch', async () => {
    await load();
    get().updateFleetStats(armada.id, { ...newFleet, name: 'Updated' });
    await get().saveAllChanges();
    expect(mocks.saveFleet).toHaveBeenCalledWith(
      expect.objectContaining({ id: armada.id, name: 'Updated', stored: armada.stored }),
      'user-1',
      armada,
    );
  });

  it('blocks a retry after a remote delete even if the insert echo was missed', async () => {
    await load();
    await get().addCustomFleet(newFleet);
    mocks.insertCustomFleet.mockRejectedValueOnce(new Error('lost'));
    await get().saveAllChanges();
    get().applyRemoteFleetDelete(newFleet.id);
    await get().saveAllChanges();
    expect(mocks.insertCustomFleet).toHaveBeenCalledTimes(1);
    expect(get().conflicts[0]?.deleted).toBe(true);
    get().resolveConflict(get().conflicts[0], 'remote');
    expect(fleet(newFleet.id)).toBeUndefined();
  });

  it('refuses a second insert after a failed verification read and recovers on reload', async () => {
    await load();
    await get().addCustomSystem(newWorld);
    mocks.insertCustomSystem.mockRejectedValueOnce(new Error('lost'));
    mocks.loadMapRow.mockRejectedValue(new Error('read failed'));
    await get().saveAllChanges();
    await get().saveAllChanges();
    expect(mocks.insertCustomSystem).toHaveBeenCalledTimes(1);
    expect(get().pendingChanges[0].change).toBe('created');
    expect(mocks.logAction).not.toHaveBeenCalled();
    mocks.loadCustomSystems.mockResolvedValueOnce([
      world,
      { ...newWorld, stored: { updatedAt: 'v31', planets: [], createdBy: 'user-1' } },
    ]);
    await get().initializeData();
    expect(get().pendingChanges).toEqual([]);
    expect(mocks.logAction).toHaveBeenCalledTimes(1);
  });

  it('does not undo a replacement row edited before the old delete receipt', async () => {
    await load();
    await get().removeCustomFleet(armada.id);
    const replacement = { ...armada, name: 'Replacement', stored: { updatedAt: 'v10' } };
    mocks.deleteCustomFleet.mockImplementationOnce(async () => {
      get().applyRemoteFleetDelete(armada.id);
      get().applyRemoteFleetUpsert(replacement);
      get().updateFleetStats(armada.id, { commander: 'New' });
    });
    await get().saveAllChanges();
    expect(get().pendingChanges[0]?.change).toBe('edited');
    expect(fleet()).toMatchObject({ name: 'Replacement', commander: 'New' });
    expect(get().conflicts).toEqual([]);
    get().undo();
    expect(fleet()).toEqual(replacement);
  });

  it('treats alternate UTC fractional precision as the same echo and ignores older updates', async () => {
    await load();
    const saved = { ...armada, stored: { updatedAt: '2026-12-30T12:00:00.120000+00:00' } };
    get().applyRemoteFleetUpsert(saved);
    get().updateFleetMarkerSize(armada.id, 4);
    get().applyRemoteFleetUpsert({ ...saved, stored: { updatedAt: '2026-12-30T12:00:00.12Z' } });
    get().applyRemoteFleetUpsert({
      ...saved,
      name: 'Stale',
      stored: { updatedAt: '2026-12-30T12:00:00.119999Z' },
    });
    expect(get().conflicts).toEqual([]);
    get().undo();
    expect(fleet()?.name).toBe(armada.name);
  });

  it('does not discard planet work if the other admin removed the edited planet from the system', async () => {
    await load();
    get().updatePlanetStats(world.id, 'world-prime', { description: 'My work' });
    get().applyRemoteSystemUpsert({
      ...world,
      planets: [{ ...world.planets[0], id: 'replacement' }],
      stored: { updatedAt: 'v2', planets: [] },
    });
    get().resolveConflict(get().conflicts[0], 'local');
    await get().saveAllChanges();
    expect(mocks.saveSystem).not.toHaveBeenCalled();
    expect(get().conflicts[0]?.deleted).toBe(true);
    expect(system()?.planets[0].description).toBe('My work');
  });

  it('holds conflicting drafts and discards to remote updates and deletions', async () => {
    const get = useGalaxyDataStore.getState;
    mocks.loadCustomSystems.mockResolvedValue([buildSystem('shared')]);
    mocks.loadCustomFleets.mockResolvedValue([buildFleet('removed')]);
    await get().initializeData();
    get().updateCustomSystemMarkerSize('shared', 2);
    get().updateFleetMarkerSize('removed', 2);
    get().setCurrentYear(203);
    get().applyRemoteSystemUpsert({ ...buildSystem('shared'), markerSize: 4 });
    get().applyRemoteFleetDelete('removed');
    get().applyRemoteYear(204);
    await get().saveAllChanges();
    expect(mocks.saveSystem).not.toHaveBeenCalled();
    expect(mocks.saveFleet).not.toHaveBeenCalled();
    expect(mocks.updateSetting).not.toHaveBeenCalled();
    expect(get().conflicts).toHaveLength(3);
    expect(get().systems.find((s) => s.id === 'shared')?.markerSize).toBe(2);
    await get().discardAllChanges();
    expect(get().systems.find((s) => s.id === 'shared')?.markerSize).toBe(4);
    expect(get().fleets.some((f) => f.id === 'removed')).toBe(false);
    expect(get().currentYear).toBe(204);
    expect(get().conflicts).toHaveLength(0);
  });

  it('refreshes a missed change, rejects stale choices and retries against the chosen version', async () => {
    const get = useGalaxyDataStore.getState;
    const original = { ...buildFleet('alpha'), stored: { updatedAt: 'v1' } };
    const changed = { ...original, stored: { updatedAt: 'v2' }, markerSize: 3 };
    mocks.loadCustomFleets.mockResolvedValueOnce([original]).mockResolvedValue([changed]);
    await get().initializeData();
    get().updateFleetMarkerSize('alpha', 4);
    mocks.saveFleet.mockRejectedValueOnce(new MapConflictError());
    await get().saveAllChanges();
    const first = get().conflicts[0];
    expect(first).toMatchObject({ kind: 'fleet', id: 'alpha' });
    const newer = { ...changed, stored: { updatedAt: 'v3' } };
    get().applyRemoteFleetUpsert(newer);
    get().resolveConflict(first, 'local');
    expect(get().conflicts).toHaveLength(1);
    get().resolveConflict(get().conflicts[0], 'local');
    await get().saveAllChanges();
    expect(mocks.saveFleet).toHaveBeenLastCalledWith(
      expect.objectContaining({ markerSize: 4 }),
      'user-1',
      newer,
    );
    expect(get().hasPendingChanges).toBe(false);
  });

  it('does not turn an echo into a conflict or discard a later remote edit during save', async () => {
    const get = useGalaxyDataStore.getState;
    const original = { ...buildFleet('alpha'), stored: { updatedAt: 'v1' } };
    mocks.loadCustomFleets.mockResolvedValue([original]);
    await get().initializeData();
    get().updateFleetMarkerSize('alpha', 2);
    mocks.saveFleet.mockImplementationOnce(async (fleet) => {
      const saved = { ...fleet, stored: { updatedAt: 'v2' } };
      get().applyRemoteFleetUpsert(saved);
      get().updateFleetMarkerSize('alpha', 3);
      return saved;
    });
    await get().saveAllChanges();
    expect(get().conflicts).toHaveLength(0);
    expect(get().hasPendingChanges).toBe(true);
    mocks.saveFleet.mockImplementationOnce(async (fleet) => {
      get().applyRemoteFleetDelete('alpha');
      return { ...fleet, stored: { updatedAt: 'v3' } };
    });
    await get().saveAllChanges();
    expect(get().conflicts[0]?.deleted).toBe(true);
    get().resolveConflict(get().conflicts[0], 'local');
    await get().saveAllChanges();
    expect(mocks.saveFleet).toHaveBeenCalledTimes(2);
    get().resolveConflict(get().conflicts[0], 'remote');
    expect(get().fleets.some((f) => f.id === 'alpha')).toBe(false);
    expect(get().hasPendingChanges).toBe(false);
  });

  it('publishes faction removal and neutral shares together, preserving unrelated drafts', async () => {
    const get = useGalaxyDataStore.getState;
    const faction = {
      id: 'custom',
      isBuiltin: false,
      sortOrder: 6,
      label: 'Custom',
      barColor: 'blue',
      markerColor: 'blue',
    };
    const system = buildSystem('owned');
    system.planets[0].faction = 'custom';
    system.planets[0].factionControl = { custom: 60, neutral: 40 };
    const fleet = { ...buildFleet('owned'), faction: 'custom' };
    mocks.loadFactions.mockResolvedValueOnce([faction]);
    mocks.loadCustomSystems.mockResolvedValue([system]);
    mocks.loadCustomFleets.mockResolvedValue([fleet]);
    await get().initializeData();
    get().setCurrentYear(411);
    const result = deferred<{ systems: StarSystem[]; fleets: Fleet[] }>();
    mocks.deleteFactionFromDb.mockReturnValueOnce(result.promise);
    const deleting = useFactionStore.getState().removeFaction('custom');
    expect(useFactionStore.getState().getFactionById('custom')).toBeDefined();
    result.resolve({
      systems: [buildSystem('owned')].map((s) => ({
        ...s,
        planets: [{ ...s.planets[0], factionControl: { neutral: 100 } }],
      })),
      fleets: [buildFleet('owned')],
    });
    expect(await deleting).toBe(true);
    expect(useFactionStore.getState().getFactionById('custom')).toBeUndefined();
    expect(get().currentYear).toBe(411);
    await get().discardAllChanges();
    expect(get().systems.find((s) => s.id === 'owned')?.planets[0].factionControl).toEqual({
      neutral: 100,
    });
    expect(get().fleets.find((f) => f.id === 'owned')?.faction).toBe('neutral');
  });

  it('skips queued writes when a conflict arrives during authentication', async () => {
    const get = useGalaxyDataStore.getState;
    mocks.loadCustomSystems.mockResolvedValue([buildSystem('queued')]);
    mocks.loadCustomFleets.mockResolvedValue([buildFleet('queued')]);
    await get().initializeData();
    get().updateCustomSystemMarkerSize('queued', 2);
    get().updateFleetMarkerSize('queued', 2);
    get().setCurrentYear(213);
    const saving = get().saveAllChanges();
    get().applyRemoteSystemDelete('queued');
    get().applyRemoteFleetDelete('queued');
    get().applyRemoteYear(233);
    await saving;
    expect(mocks.saveSystem).not.toHaveBeenCalled();
    expect(mocks.saveFleet).not.toHaveBeenCalled();
    expect(mocks.updateSetting).not.toHaveBeenCalled();
    expect(get().conflicts).toHaveLength(3);
  });

  it('keeps failed entities dirty and clears successful entities', async () => {
    get().updateCustomSystemMarkerSize('system-ok', 3);
    get().updateCustomSystemMarkerSize('system-fail', 3);
    get().updateFleetMarkerSize('fleet-ok', 3);
    get().setCurrentYear(300);
    await useGalaxyDataStore.getState().saveAllChanges();

    const state = useGalaxyDataStore.getState();

    expect(mocks.saveSystem).toHaveBeenCalledTimes(2);
    expect(mocks.saveFleet).toHaveBeenCalledTimes(1);
    expect(mocks.updateSetting).toHaveBeenCalledTimes(1);

    expect(state.dirtySystemIds.has('system-fail')).toBe(true);
    expect(state.dirtySystemIds.has('system-ok')).toBe(false);
    expect(state.dirtyFleetIds.size).toBe(0);
    expect(state.dirtyTimeline).toBe(false);
    expect(state.hasPendingChanges).toBe(true);
  });

  it('tracks hyperlane planet edits as dirty system saves and audit fields', async () => {
    useGalaxyDataStore.setState({
      systems: [buildSystem('system-ok')],
      fleets: [],
      dirtySystemIds: new Set<string>(),
      dirtyFleetIds: new Set<string>(),
      dirtyTimeline: false,
      hasPendingChanges: false,
    });

    useGalaxyDataStore.getState().updatePlanetStats('system-ok', 'system-ok-prime', {
      hyperlanes: ['Hydian Way', 'Perlemian Trade Route'],
    });

    let state = useGalaxyDataStore.getState();
    expect(state.dirtySystemIds.has('system-ok')).toBe(true);
    expect(state.hasPendingChanges).toBe(true);

    await state.saveAllChanges();

    state = useGalaxyDataStore.getState();
    expect(state.dirtySystemIds.size).toBe(0);
    expect(state.hasPendingChanges).toBe(false);
    expect(mocks.saveSystem).toHaveBeenCalledTimes(1);
    expect(mocks.logAction).toHaveBeenCalledWith(
      'planet_stats_updated',
      'system',
      'system-ok-prime',
      'system-ok Prime',
      { fields: ['hyperlanes'] },
    );
  });

  it('initializes custom data and restores snapshots on discard', async () => {
    const customSystem = {
      ...buildSystem('custom-system'),
      position: new THREE.Vector3(9, 1, 3),
      isCustom: true,
    };
    const customFleet = {
      ...buildFleet('custom-fleet'),
      position: new THREE.Vector3(4, 2, 8),
      isCustom: true,
    };

    mocks.loadCustomSystems.mockResolvedValue([customSystem]);
    mocks.loadCustomFleets.mockResolvedValue([customFleet]);
    mocks.loadSetting.mockResolvedValue(4123);

    await useGalaxyDataStore.getState().initializeData();

    let state = useGalaxyDataStore.getState();
    expect(state.currentYear).toBe(4123);
    expect(state.systems.find((system) => system.id === 'custom-system')?.position.x).toBe(9);
    expect(state.fleets.find((fleet) => fleet.id === 'custom-fleet')?.position.z).toBe(8);

    state.updateCustomSystemPosition('custom-system', new THREE.Vector3(20, 0, 20));
    state.updateCustomFleetPosition('custom-fleet', new THREE.Vector3(30, 0, 30));
    state.setCurrentYear(5000);

    await state.discardAllChanges();

    state = useGalaxyDataStore.getState();
    expect(state.systems.find((system) => system.id === 'custom-system')?.position.x).toBe(9);
    expect(state.fleets.find((fleet) => fleet.id === 'custom-fleet')?.position.x).toBe(4);
    expect(state.currentYear).toBe(4123);
    expect(state.hasPendingChanges).toBe(false);
  });

  it('clamps marker sizes through store updates instead of raw helper tests', () => {
    useGalaxyDataStore.setState({
      systems: [buildSystem('system-ok')],
      fleets: [buildFleet('fleet-ok')],
      dirtySystemIds: new Set<string>(),
      dirtyFleetIds: new Set<string>(),
      dirtyTimeline: false,
      hasPendingChanges: false,
    });

    useGalaxyDataStore.getState().updateCustomSystemMarkerSize('system-ok', 999);
    useGalaxyDataStore.getState().updateFleetMarkerSize('fleet-ok', -10);

    const state = useGalaxyDataStore.getState();
    expect(state.systems.find((system) => system.id === 'system-ok')?.markerSize).toBe(
      TOPDOWN_MARKER_MAX_SIZE,
    );
    expect(state.fleets.find((fleet) => fleet.id === 'fleet-ok')?.markerSize).toBe(
      TOPDOWN_MARKER_MIN_SIZE,
    );
  });

  it('keeps the timeline dirty when saving the year fails', async () => {
    mocks.updateSetting.mockRejectedValue(new Error('timeline failed'));

    get().setCurrentYear(4400);

    await useGalaxyDataStore.getState().saveAllChanges();

    const state = useGalaxyDataStore.getState();
    expect(state.dirtyTimeline).toBe(true);
    expect(state.hasPendingChanges).toBe(true);
  });

  it('preserves successful snapshots while failed entities still discard back to the previous saved state', async () => {
    const customSystem = {
      ...buildSystem('system-fail'),
      position: new THREE.Vector3(1, 0, 1),
      isCustom: true,
    };
    const customFleet = {
      ...buildFleet('fleet-ok'),
      position: new THREE.Vector3(2, 0, 2),
      isCustom: true,
    };

    mocks.loadCustomSystems.mockResolvedValue([customSystem]);
    mocks.loadCustomFleets.mockResolvedValue([customFleet]);
    mocks.loadMapRow.mockResolvedValue(customSystem);

    await useGalaxyDataStore.getState().initializeData();

    useGalaxyDataStore
      .getState()
      .updateCustomSystemPosition('system-fail', new THREE.Vector3(10, 0, 10));
    useGalaxyDataStore
      .getState()
      .updateCustomFleetPosition('fleet-ok', new THREE.Vector3(20, 0, 20));

    await useGalaxyDataStore.getState().saveAllChanges();

    useGalaxyDataStore
      .getState()
      .updateCustomSystemPosition('system-fail', new THREE.Vector3(30, 0, 30));
    useGalaxyDataStore
      .getState()
      .updateCustomFleetPosition('fleet-ok', new THREE.Vector3(40, 0, 40));

    // A failure without an answer can still have been stored, until a look at the map says no.
    await useGalaxyDataStore.getState().discardAllChanges();
    expect(
      useGalaxyDataStore.getState().systems.find((s) => s.id === 'system-fail')?.position.x,
    ).toBe(10);
    await useGalaxyDataStore.getState().settleSaves();
    await useGalaxyDataStore.getState().discardAllChanges();

    const state = useGalaxyDataStore.getState();
    expect(state.systems.find((system) => system.id === 'system-fail')?.position.x).toBe(1);
    expect(state.fleets.find((fleet) => fleet.id === 'fleet-ok')?.position.x).toBe(20);
  });
});

import { MapConflictError } from '@/data/mapConflict';
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Fleet, StarSystem } from '../src/types';
import {
  TOPDOWN_MARKER_MAX_SIZE,
  TOPDOWN_MARKER_MIN_SIZE,
} from '../src/config/topDownMarkerConfig';

const mocks = vi.hoisted(() => ({
  deleteFactionFromDb: vi.fn<() => Promise<{ systems: StarSystem[]; fleets: Fleet[] }>>(),
  loadCustomSystems: vi.fn<() => Promise<StarSystem[]>>(async () => []),
  loadCustomFleets: vi.fn<() => Promise<Fleet[]>>(async () => []),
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
  insertCustomSystem: mocks.insertCustomSystem,
  saveSystem: mocks.saveSystem,
  deleteCustomSystem: mocks.deleteCustomSystem,
  insertCustomFleet: mocks.insertCustomFleet,
  saveFleet: mocks.saveFleet,
  deleteCustomFleet: mocks.deleteCustomFleet,
  logAction: mocks.logAction,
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
  beforeEach(async () => {
    await useGalaxyDataStore.getState().discardAllChanges();
    vi.clearAllMocks();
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

  it('keeps failed placements retryable, and does not publish or audit unconfirmed changes', async () => {
    const get = useGalaxyDataStore.getState;
    await get().initializeData();
    const system = { ...buildSystem('new'), isCustom: true };
    const fleet = { ...buildFleet('new-fleet'), isCustom: true };
    mocks.getAuthenticatedUserId.mockResolvedValueOnce(null);
    await get().addCustomSystem(system);
    expect(get().systems.some((s) => s.id === system.id)).toBe(false);
    expect(get().writeError).toBeTruthy();
    mocks.insertCustomFleet.mockRejectedValueOnce(new Error('offline'));
    await get().addCustomFleet(fleet);
    expect(get().fleets.some((f) => f.id === fleet.id)).toBe(false);
    expect(mocks.logAction).not.toHaveBeenCalled();
    await get().addCustomSystem(system);
    await get().addCustomFleet(fleet);
    await get().discardAllChanges();
    mocks.deleteCustomSystem.mockRejectedValueOnce(new Error('offline'));
    mocks.getAuthenticatedUserId.mockResolvedValueOnce(null);
    await get().removeCustomFleet(fleet.id);
    await get().removeCustomSystem(system.id);
    expect(get().writeError).toBeTruthy();
    expect(get().fleets.some((f) => f.id === fleet.id)).toBe(true);
    expect(get().systems.some((s) => s.id === system.id)).toBe(true);
    expect(mocks.logAction).toHaveBeenCalledTimes(2);
  });

  it('forgets deleted dirty entities and their pending planet audits on success', async () => {
    const get = useGalaxyDataStore.getState;
    const system = { ...buildSystem('gone'), isCustom: true };
    mocks.loadCustomSystems.mockResolvedValue([system]);
    mocks.loadCustomFleets.mockResolvedValue([{ ...buildFleet('gone-fleet'), isCustom: true }]);
    await get().initializeData();
    get().updatePlanetStats('gone', 'gone-prime', { climate: 'Cold' });
    get().updateFleetMarkerSize('gone-fleet', 3);
    await get().removeCustomSystem('gone');
    await get().removeCustomFleet('gone-fleet');
    expect(get().hasPendingChanges).toBe(false);
    await get().discardAllChanges();
    expect(get().systems.some((s) => s.id === 'gone')).toBe(false);
    expect(get().fleets.some((f) => f.id === 'gone-fleet')).toBe(false);
    expect(mocks.logAction).toHaveBeenCalledTimes(2);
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
    useFactionStore.setState({ factions: [faction], _map: new Map([[faction.id, faction]]) });
    const system = buildSystem('owned');
    system.planets[0].faction = 'custom';
    system.planets[0].factionControl = { custom: 60, neutral: 40 };
    const fleet = { ...buildFleet('owned'), faction: 'custom' };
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
    useGalaxyDataStore.setState({
      dirtySystemIds: new Set(['system-ok', 'system-fail']),
      dirtyFleetIds: new Set(['fleet-ok']),
      dirtyTimeline: true,
      hasPendingChanges: true,
    });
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

    useGalaxyDataStore.setState({
      systems: [],
      fleets: [],
      currentYear: 4400,
      dirtySystemIds: new Set<string>(),
      dirtyFleetIds: new Set<string>(),
      dirtyTimeline: true,
      hasPendingChanges: true,
    });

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

    await useGalaxyDataStore.getState().discardAllChanges();

    const state = useGalaxyDataStore.getState();
    expect(state.systems.find((system) => system.id === 'system-fail')?.position.x).toBe(1);
    expect(state.fleets.find((fleet) => fleet.id === 'fleet-ok')?.position.x).toBe(20);
  });
});

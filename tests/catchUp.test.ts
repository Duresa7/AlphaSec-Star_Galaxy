import { Vector3 } from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import { catchUpWith } from '@/components/map/core/catchUp';
import { loadCustomSystems, loadMapRows, loadVersions } from '@/data/supabaseStorage';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import type { Fleet, StarSystem } from '@/types';

vi.mock('@/data/galaxyData', () => ({ starSystems: [], fleets: [] }));
vi.mock('@/data/supabaseStorage', () => ({
  IDS_AT_ONCE: 50,
  loadCustomSystems: vi.fn(async () => []),
  loadCustomFleets: async () => [],
  loadFactions: async () => [],
  loadSetting: async () => null,
  loadVersions: vi.fn(),
  loadMapRows: vi.fn(),
}));

const data = useGalaxyDataStore.getState;
const first = '2026-01-01T00:00:00.123400Z';
const next = '2026-01-01T00:00:00.123401+00:00';
const latest = '2026-01-01T00:00:00.123402Z';
const system: StarSystem = {
  id: 's',
  name: 's',
  position: new Vector3(),
  faction: 'neutral',
  planets: [],
  starType: 'white',
  importance: 'minor',
  description: '',
  region: 'unknown_regions',
  stored: { updatedAt: first, planets: [] },
};
const fleet = (id: string, updatedAt = first): Fleet => ({
  id,
  name: id,
  position: new Vector3(),
  faction: 'neutral',
  shipCount: 1,
  modelType: 'republic',
  stored: { updatedAt },
});
const options = {
  signal: new AbortController().signal,
  deleted: () => false,
  onDelete: vi.fn(),
};

/** The kind and IDs of each read, whatever else it is told. */
const rowsAskedFor = () => vi.mocked(loadMapRows).mock.calls.map(([kind, ids]) => [kind, ids]);

beforeEach(async () => {
  vi.clearAllMocks();
  data().forgetChanges();
  await data().initializeData();
});

it('reads shared IDs a bounded number of times per system when nothing changed', async () => {
  // Count visits instead of timing the test. Searching the array for each ID takes n² visits.
  let visits = 0;
  const systems = Array.from({ length: 100 }, (_, i) => ({
    ...system,
    get id() {
      visits++;
      return `s-${i}`;
    },
  }));
  vi.mocked(loadCustomSystems).mockResolvedValueOnce(systems);
  await data().initializeData();
  vi.mocked(loadVersions).mockResolvedValue(new Map(systems.map(({ id }) => [id, first])));
  visits = 0;
  await catchUpWith('system', options);
  expect(loadMapRows).not.toHaveBeenCalled();
  expect(visits).toBeLessThan(10 * systems.length);
});

it('ignores equivalent timestamps and deleted versions but fetches a newer microsecond', async () => {
  data().applyRemoteSystemUpsert(system);
  data().applyRemoteSystemUpsert({ ...system, id: 'gone' });
  data().applyRemoteSystemDelete('gone');
  const versions = new Map([
    ['s', '2026-01-01T00:00:00.1234+00'],
    ['gone', first],
  ]);
  vi.mocked(loadVersions).mockResolvedValue(versions);
  await catchUpWith('system', options);
  expect(loadMapRows).not.toHaveBeenCalled();

  versions.set('gone', next);
  vi.mocked(loadMapRows).mockResolvedValue([
    { ...system, id: 'gone', stored: { updatedAt: next, planets: [] } },
  ]);
  await catchUpWith('system', options);
  expect(rowsAskedFor()).toEqual([['system', ['gone']]]);
  expect(data().holdsVersion('system', 'gone', next)).toBe(true);
});

it('uses live changes during both reads and deletes only rows still at their original version', async () => {
  for (const id of ['early', 'late', 'deleted', 'recreated', 'missing']) {
    data().applyRemoteFleetUpsert(fleet(id));
  }
  let list!: (versions: Map<string, string>) => void;
  let rows!: (items: Fleet[]) => void;
  vi.mocked(loadVersions).mockReturnValue(new Promise((resolve) => (list = resolve)));
  vi.mocked(loadMapRows).mockReturnValue(new Promise((resolve) => (rows = resolve)));
  const deleted = new Set<string>();
  const pending = catchUpWith('fleet', { ...options, deleted: (id) => deleted.has(id) });
  data().applyRemoteFleetUpsert(fleet('early', latest));
  list(
    new Map([
      ['early', next],
      ['late', next],
      ['deleted', next],
    ]),
  );
  await Promise.resolve();
  expect(rowsAskedFor()).toEqual([['fleet', ['late', 'deleted']]]);
  data().applyRemoteFleetUpsert(fleet('late', latest));
  data().applyRemoteFleetUpsert(fleet('recreated', latest));
  data().applyRemoteFleetDelete('deleted', true);
  deleted.add('deleted');
  rows([fleet('late', next), fleet('deleted', next)]);
  await pending;
  expect(options.onDelete).toHaveBeenCalledExactlyOnceWith('missing');
  expect(data().holdsVersion('fleet', 'late', latest)).toBe(true);
  expect(data().versions('fleet').has('deleted')).toBe(false);
});

it('checks the received version again when a requested row is missing', async () => {
  data().applyRemoteFleetUpsert(fleet('behind'));
  vi.mocked(loadVersions).mockResolvedValue(new Map([['behind', next]]));
  vi.mocked(loadMapRows)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([fleet('behind', next)]);
  await expect(catchUpWith('fleet', options)).rejects.toThrow('Not every fleet');
  expect(rowsAskedFor()).toEqual([['fleet', ['behind']]]);
  await catchUpWith('fleet', options);
  expect(data().holdsVersion('fleet', 'behind', next)).toBe(true);
});

it('keeps a draft through a failed read, an aborted response and a retry', async () => {
  data().applyRemoteFleetUpsert(fleet('draft'));
  data().updateFleetStats('draft', { commander: 'local' });
  vi.mocked(loadVersions).mockResolvedValue(new Map([['draft', next]]));
  vi.mocked(loadMapRows)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue([{ ...fleet('draft', next), commander: 'remote' }]);
  await expect(catchUpWith('fleet', options)).rejects.toThrow('offline');
  const controller = new AbortController();
  const pending = catchUpWith('fleet', { ...options, signal: controller.signal });
  controller.abort();
  await pending;
  expect(data().holdsVersion('fleet', 'draft', next)).toBe(false);
  await catchUpWith('fleet', options);
  expect(data().holdsVersion('fleet', 'draft', next)).toBe(true);
  expect(data().fleets).toMatchObject([{ commander: 'local' }]);
  expect(data().conflicts).toMatchObject([{ id: 'draft', deleted: false }]);
  expect(data().pendingChanges).toMatchObject([{ id: 'draft' }]);
});

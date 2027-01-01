import { readFileSync } from 'node:fs';
import { Suspense } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// The libraries that load the models are the real ones, so that a change in them shows up here.
let frame = () => {};
vi.mock('@react-three/fiber', async (original) => ({
  ...(await original<typeof import('@react-three/fiber')>()),
  useFrame: (each: () => void) => void (frame = each),
}));
vi.mock('@/lib/supabase', () => ({ supabase: null, supabaseConfigured: false }));

/** The smallest file there can be: a scene with one empty thing in it. */
function modelFile(name: string) {
  const scene = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name }],
  };
  const text = JSON.stringify(scene);
  const json = new TextEncoder().encode(text.padEnd(Math.ceil(text.length / 4) * 4));
  const file = new ArrayBuffer(20 + json.length);
  const head = new DataView(file);
  [0x46546c67, 2, file.byteLength, json.length, 0x4e4f534a].forEach((n, k) =>
    head.setUint32(k * 4, n, true),
  );
  new Uint8Array(file, 20).set(json);
  return file;
}

/** Every download so far: which planet, whether it was stopped, and how to end it. */
let downloads: Array<{
  planet: string;
  stopped: () => boolean;
  arrive: () => Promise<void>;
  fail: () => Promise<void>;
}>;
const planets = () => downloads.map((d) => d.planet);
const settle = () => act(() => new Promise<void>((done) => setImmediate(done)));

let models: typeof import('../src/utils/planetModels');
beforeEach(async () => {
  downloads = [];
  vi.resetModules();
  vi.stubGlobal('fetch', (url: string, { signal }: { signal: AbortSignal }) => {
    let resolve!: (answer: unknown) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise((yes, no) => ([resolve, reject] = [yes, no]));
    signal.addEventListener('abort', () => reject(signal.reason));
    const planet = /(\w+)\.glb$/.exec(url)![1];
    downloads.push({
      planet,
      stopped: () => signal.aborted,
      arrive: () => (resolve({ ok: true, arrayBuffer: async () => modelFile(planet) }), settle()),
      fail: () => (reject(new TypeError('Failed to fetch')), settle()),
    });
    return promise;
  });
  models = await import('../src/utils/planetModels');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** What someone up close to this planet would see. */
async function shown(planetId: string) {
  const Model = () => models.usePlanetModel(planetId).scene.children[0].name;
  const { container, unmount } = render(
    <Suspense fallback="stand-in">
      <Model />
    </Suspense>,
  );
  await settle();
  const text = container.textContent;
  unmount();
  return text;
}

const onMap = ['mirial-prime', 'custom', 'tython-prime', 'hoth-prime'];

it('loads the models of this map one at a time, the smallest first, and no others', async () => {
  for (const planet of ['hoth', 'tython', 'mirial']) {
    models.loadNextModel(onMap);
    models.loadNextModel(onMap);
    expect(planets().pop()).toBe(planet);
    await downloads[downloads.length - 1].arrive();
  }
  models.loadNextModel(onMap);
  expect(planets()).toEqual(['hoth', 'tython', 'mirial']);
});

it('unpacks them only when told to, one after the other or all at once', async () => {
  for (let i = 0; i < 3; i++) {
    models.loadNextModel(onMap);
    await downloads[i].arrive();
  }
  models.unpackModels(false);
  models.unpackModels(false);
  await settle();
  expect(await shown('hoth-prime')).toBe('hoth');
  expect(await shown('tython-prime')).toBe('stand-in');
  expect(await shown('mirial-prime')).toBe('stand-in');
  models.unpackModels(true);
  await settle();
  expect(await shown('tython-prime')).toBe('tython');
  expect(await shown('mirial-prime')).toBe('mirial');
  expect(planets()).toHaveLength(3);
});

it('stops what loads ahead for what someone chooses, and goes on afterwards', async () => {
  models.loadNextModel(onMap);
  models.preloadPlanetModel('mirial-prime');
  expect(downloads.map((d) => d.stopped())).toEqual([true, false]);
  await settle();
  models.loadNextModel(onMap);
  expect(planets()).toEqual(['hoth', 'mirial']);
  await downloads[1].arrive();
  expect(await shown('mirial-prime')).toBe('mirial');
  models.loadNextModel(onMap);
  expect(planets()).toEqual(['hoth', 'mirial', 'hoth']);
});

it('goes on with a model that someone chooses while it loads ahead', async () => {
  models.loadNextModel(onMap);
  models.preloadPlanetModel('hoth-prime');
  // Another choice does not stop it either, now that it is one itself.
  models.preloadPlanetModel('mirial-prime');
  expect(planets()).toEqual(['hoth', 'mirial']);
  expect(downloads.some((d) => d.stopped())).toBe(false);
  await downloads[0].arrive();
  expect(await shown('hoth-prime')).toBe('hoth');
});

it('unpacks a model at once when someone chooses it after its file has arrived', async () => {
  models.loadNextModel(onMap);
  await downloads[0].arrive();
  expect(await shown('hoth-prime')).toBe('stand-in');
  models.preloadPlanetModel('hoth-prime');
  await settle();
  expect(await shown('hoth-prime')).toBe('hoth');
  expect(planets()).toEqual(['hoth']);
});

it('keeps a file that has arrived when someone chooses another model', async () => {
  models.loadNextModel(onMap);
  await downloads[0].arrive();
  models.preloadPlanetModel('mirial-prime');
  await downloads[1].arrive();
  models.unpackModels(false);
  await settle();
  expect(await shown('hoth-prime')).toBe('hoth');
  expect(await shown('mirial-prime')).toBe('mirial');
  expect(planets()).toHaveLength(2);
});

it('does not stop anything for a model that is already there', async () => {
  models.preloadPlanetModel('mirial-prime');
  await downloads[0].arrive();
  models.loadNextModel(onMap);
  models.preloadPlanetModel('mirial-prime');
  expect(planets()).toEqual(['mirial', 'hoth']);
  expect(downloads[1].stopped()).toBe(false);
});

it('gives up loading ahead after a failure, and still loads what is chosen', async () => {
  models.loadNextModel(onMap);
  await downloads[0].fail();
  models.loadNextModel(onMap);
  expect(planets()).toEqual(['hoth']);
  models.preloadPlanetModel('hoth-prime');
  await downloads[1].arrive();
  expect(await shown('hoth-prime')).toBe('hoth');
});

it('leaves the connection to a chosen model that failed and is asked for again', async () => {
  models.preloadPlanetModel('mirial-prime');
  await downloads[0].fail();
  models.loadNextModel(onMap);
  expect(planets()).toEqual(['mirial']);
  models.clearPlanetModel(models.getPlanetModelPath('mirial-prime'));
  models.preloadPlanetModel('mirial-prime');
  await downloads[1].arrive();
  expect(await shown('mirial-prime')).toBe('mirial');
});

/** The map with its loading screen, and a clock that only goes on when told to. */
async function openMap() {
  vi.useFakeTimers({ now: 5000, toFake: ['performance'] });
  const { useArrival } = await import('../src/components/map/arrival/arrival');
  const { ModelsAhead } = await import('../src/components/map/scene/ModelsAhead');
  useArrival.setState({ screen: 'hyperspace' as never, map: null, opening: false });
  render(<ModelsAhead />);
  return useArrival;
}

it('lets the map itself load first, then goes on behind the loading screen', async () => {
  const arrival = await openMap();
  frame();
  expect(planets()).toEqual([]);
  arrival.setState({ map: {} as never });
  window.dispatchEvent(new Event('pointermove'));
  frame();
  expect(planets()).toEqual(['hoth']);
  await downloads[0].arrive();
  frame();
  await settle();
  expect(await shown('hoth-prime')).toBe('hoth');
});

it('unpacks nothing from when the map can be seen until it has been still for a second', async () => {
  const arrival = await openMap();
  arrival.setState({ map: {} as never, opening: true });
  frame();
  await downloads[0].arrive();
  const unpacks = async () => {
    frame();
    await settle();
    return (await shown('hoth-prime')) === 'hoth';
  };
  expect(await unpacks()).toBe(false);
  arrival.setState({ screen: null, map: null, opening: false });
  vi.advanceTimersByTime(900);
  expect(await unpacks()).toBe(false);
  window.dispatchEvent(new Event('pointermove'));
  vi.advanceTimersByTime(900);
  expect(await unpacks()).toBe(false);
  vi.advanceTimersByTime(200);
  expect(await unpacks()).toBe(true);
});

it('loads nothing ahead when data is to be saved', async () => {
  const arrival = await openMap();
  const connection = { saveData: true };
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { connection }));
  arrival.setState({ map: {} as never });
  frame();
  expect(planets()).toEqual([]);
  connection.saveData = false;
  frame();
  expect(planets()).toEqual(['hoth']);
});

it('can read everything the files of the planets are made with', () => {
  const known = ['KHR_draco_mesh_compression', 'EXT_texture_webp', 'KHR_materials_specular'];
  for (const id of models.planetIdsWithModel) {
    const file = readFileSync(`public${models.getPlanetModelPath(id)}`);
    const json = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString());
    expect(known).toEqual(expect.arrayContaining(json.extensionsUsed));
  }
});

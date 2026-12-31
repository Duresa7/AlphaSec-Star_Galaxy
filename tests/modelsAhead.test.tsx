import { render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

type Load = (url: string, done: (model: unknown) => void, _: undefined, no: () => void) => void;
/** Like the real one: a file is loaded once, by one loader for all, until it is cleared. */
const drei = vi.hoisted(() => {
  const cache = new Map<string, 'waiting' | 'ready' | 'failed'>();
  const loader = {
    load: (() => {
      throw new Error('This way it could not be stopped');
    }) as Load,
    parseAsync: async () => ({}),
  };
  const preload = (path: string, _d: unknown, _m: unknown, extend: (l: typeof loader) => void) => {
    if (cache.has(path)) return;
    cache.set(path, 'waiting');
    extend(loader);
    const end = (how: 'ready' | 'failed') => () => {
      if (cache.has(path)) cache.set(path, how);
    };
    loader.load(path, end('ready'), undefined, end('failed'));
  };
  return {
    cache,
    useGLTF: Object.assign(() => {}, { preload, clear: (p: string) => cache.delete(p) }),
  };
});
vi.mock('@react-three/drei', () => ({ useGLTF: drei.useGLTF }));
let frame = () => {};
vi.mock('@react-three/fiber', () => ({ useFrame: (each: () => void) => void (frame = each) }));
vi.mock('@/lib/supabase', () => ({ supabase: null, supabaseConfigured: false }));

/** Every download so far: which planet, whether it was stopped, and how to end it. */
let downloads: Array<{
  planet: string;
  stopped: () => boolean;
  arrive: () => Promise<void>;
  fail: () => Promise<void>;
}>;
const planets = () => downloads.map((d) => d.planet);
const settle = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

let models: typeof import('../src/utils/planetModels');
beforeEach(async () => {
  downloads = [];
  drei.cache.clear();
  vi.resetModules();
  vi.stubGlobal('fetch', (url: string, { signal }: { signal: AbortSignal }) => {
    let resolve!: (answer: unknown) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise((yes, no) => ([resolve, reject] = [yes, no]));
    signal.addEventListener('abort', () => reject(signal.reason));
    downloads.push({
      planet: /(\w+)\.glb$/.exec(url)![1],
      stopped: () => signal.aborted,
      arrive: () => (resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }), settle()),
      fail: () => (reject(new TypeError('Failed to fetch')), settle()),
    });
    return promise;
  });
  models = await import('../src/utils/planetModels');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const onMap = ['mirial-prime', 'custom', 'tython-prime', 'hoth-prime'];

it('loads the models of this map one at a time, the smallest first, and no others', async () => {
  for (const planet of ['hoth', 'tython', 'mirial']) {
    models.loadNextModel(onMap);
    models.loadNextModel(onMap);
    expect(planets().pop()).toBe(planet);
    await downloads[downloads.length - 1].arrive();
    expect(drei.cache.get(`/models/planets/${planet}.glb`)).toBe('waiting');
    // The map is still again, so it is unpacked.
    models.loadNextModel(onMap);
    await settle();
  }
  models.loadNextModel(onMap);
  expect(planets()).toEqual(['hoth', 'tython', 'mirial']);
  expect([...drei.cache.values()]).toEqual(['ready', 'ready', 'ready']);
});

it('stops what loads ahead for what someone chooses, and goes on afterwards', async () => {
  models.loadNextModel(onMap);
  models.preloadPlanetModel('mirial-prime');
  expect(downloads.map((d) => d.stopped())).toEqual([true, false]);
  await settle();
  models.loadNextModel(onMap);
  expect(planets()).toEqual(['hoth', 'mirial']);
  await downloads[1].arrive();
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
});

it('unpacks a model at once when someone chooses it after its file has arrived', async () => {
  models.loadNextModel(onMap);
  await downloads[0].arrive();
  expect(drei.cache.get('/models/planets/hoth.glb')).toBe('waiting');
  models.preloadPlanetModel('hoth-prime');
  await settle();
  expect(drei.cache.get('/models/planets/hoth.glb')).toBe('ready');
  expect(planets()).toEqual(['hoth']);
});

it('keeps a file that has arrived when someone chooses another model', async () => {
  models.loadNextModel(onMap);
  await downloads[0].arrive();
  models.preloadPlanetModel('mirial-prime');
  await downloads[1].arrive();
  models.loadNextModel(onMap);
  await settle();
  expect(planets()).toEqual(['hoth', 'mirial']);
  expect([...drei.cache.values()]).toEqual(['ready', 'ready']);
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
  expect(drei.cache.get('/models/planets/hoth.glb')).toBe('ready');
});

it('leaves the connection to a chosen model that failed and is asked for again', async () => {
  models.preloadPlanetModel('mirial-prime');
  await downloads[0].fail();
  models.loadNextModel(onMap);
  expect(planets()).toEqual(['mirial']);
});

it('waits for the loading screen, for calm, and never begins when data is to be saved', async () => {
  vi.useFakeTimers({ now: 5000, toFake: ['performance'] });
  const { useArrival } = await import('../src/components/map/arrival/arrival');
  const { ModelsAhead } = await import('../src/components/map/scene/ModelsAhead');
  const connection = { saveData: true };
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { connection }));
  useArrival.setState({ screen: 'hyperspace' as never });
  render(<ModelsAhead />);
  frame();
  useArrival.setState({ screen: null });
  vi.advanceTimersByTime(900);
  frame();
  vi.advanceTimersByTime(200);
  frame();
  expect(planets()).toEqual([]);
  connection.saveData = false;
  window.dispatchEvent(new Event('pointermove'));
  vi.advanceTimersByTime(900);
  frame();
  expect(planets()).toEqual([]);
  vi.advanceTimersByTime(200);
  frame();
  expect(planets()).toEqual(['hoth']);
});

it('leaves the map alone for a second after the loading screen', async () => {
  vi.useFakeTimers({ now: 5000, toFake: ['performance'] });
  const { useArrival } = await import('../src/components/map/arrival/arrival');
  const { ModelsAhead } = await import('../src/components/map/scene/ModelsAhead');
  useArrival.setState({ screen: 'hyperspace' as never });
  render(<ModelsAhead />);
  frame();
  useArrival.setState({ screen: null });
  vi.advanceTimersByTime(900);
  frame();
  expect(planets()).toEqual([]);
  vi.advanceTimersByTime(200);
  frame();
  expect(planets()).toEqual(['hoth']);
});

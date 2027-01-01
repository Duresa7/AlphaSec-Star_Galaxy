import { Suspense } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const canvas = vi.hoisted(() => document.createElement('canvas'));
vi.mock('@react-three/fiber', async (original) => ({
  ...(await original<typeof import('@react-three/fiber')>()),
  useFrame: () => {},
  useThree: (pick: (state: unknown) => unknown) => pick({ gl: { domElement: canvas } }),
}));
vi.mock('@/lib/supabase', () => ({ supabase: null, supabaseConfigured: false }));

/** One unpacked model: whether its pictures are still in memory, and whether it is on the chip. */
interface Copy {
  planet: string;
  pictures: THREE.Texture[];
  closed: () => number;
  disposed: boolean;
}
let copies: Copy[];
const unpacked = () => copies.map((c) => c.planet);

const parse = vi.hoisted(() => ({ hold: undefined as Promise<void> | undefined }));
vi.mock('three-stdlib', async (original) => {
  const real = await original<typeof import('three-stdlib')>();
  return {
    ...real,
    DRACOLoader: class {
      setDecoderPath() {
        return this;
      }
      preload() {}
    },
    GLTFLoader: class {
      setDRACOLoader() {
        return this;
      }
      async parseAsync(file: string) {
        await parse.hold;
        const planet = file;
        let closed = 0;
        // Two materials that share a picture, and one picture of its own.
        const pictures = [0, 1].map(() => new THREE.Texture({ close: () => closed++ } as never));
        const shape = new THREE.BufferGeometry();
        const scene = new THREE.Group().add(
          new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ map: pictures[0] })),
          new THREE.Mesh(
            shape,
            new THREE.MeshStandardMaterial({ map: pictures[1], emissiveMap: pictures[0] }),
          ),
        );
        scene.name = planet;
        const copy: Copy = { planet, pictures, closed: () => closed, disposed: false };
        pictures[0].addEventListener('dispose', () => (copy.disposed = true));
        copies.push(copy);
        return { scene };
      }
    },
  };
});

let models: typeof import('../src/utils/planetModels');
const settle = () => act(() => vi.advanceTimersByTimeAsync(1));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** What three does once it has handed a picture to the graphics chip. */
const draw = (copy: Copy) => copy.pictures.forEach((p) => p.onUpdate?.(p));

beforeEach(async () => {
  copies = [];
  parse.hold = undefined;
  vi.useFakeTimers();
  vi.resetModules();
  vi.stubGlobal('fetch', async (url: string) => ({
    ok: true,
    arrayBuffer: async () => /(\w+)\.glb$/.exec(url)![1],
  }));
  models = await import('../src/utils/planetModels');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Planet({ id }: { id: string }) {
  const scene = models.usePlanetModel(id);
  return <b>{`${scene.name} ${copies.findIndex((c) => c.planet === scene.name)}`}</b>;
}
/** Opens a planet up close. */
async function open(id: string) {
  models.preloadPlanetModel(id);
  const view = render(
    <Suspense fallback="stand-in">
      <Planet id={id} />
    </Suspense>,
  );
  await settle();
  return view;
}

it('frees the pictures once the graphics chip has every one of them', async () => {
  await open('coruscant-prime');
  const [copy] = copies;
  copy.pictures[0].onUpdate?.(copy.pictures[0]);
  expect(copy.closed()).toBe(0);
  copy.pictures[1].onUpdate?.(copy.pictures[1]);
  expect(copy.closed()).toBe(2);
});

it('keeps a planet while it is shown, and the last one for a while after', async () => {
  const view = await open('hoth-prime');
  draw(copies[0]);
  await wait(60_000);
  expect(copies[0].disposed).toBe(false);
  view.unmount();
  await wait(10_000);
  const again = await open('hoth-prime');
  expect(again.container.textContent).toBe('hoth 0');
  await wait(60_000);
  expect(copies[0].disposed).toBe(false);
  again.unmount();
  await wait(30_000);
  expect(copies[0].disposed).toBe(true);
  await open('hoth-prime');
  expect(unpacked()).toEqual(['hoth', 'hoth']);
});

it('keeps only one planet besides the one on screen', async () => {
  for (const id of ['hoth-prime', 'tython-prime', 'mirial-prime']) {
    const view = await open(id);
    view.unmount();
    await wait(2000);
  }
  expect(copies.map((c) => c.disposed)).toEqual([true, true, false]);
  await open('mirial-prime');
  expect(copies).toHaveLength(3);
});

it('lets go of planets that were only rested on, pictures and all', async () => {
  models.preloadPlanetModel('hoth-prime');
  await settle();
  models.preloadPlanetModel('tython-prime');
  await wait(2000);
  expect(copies.map((c) => c.closed())).toEqual([2, 0]);
  await wait(30_000);
  expect(copies.map((c) => c.closed())).toEqual([2, 2]);
});

it('never unpacks the same planet twice at once', async () => {
  let goOn!: () => void;
  parse.hold = new Promise((done) => (goOn = done));
  models.preloadPlanetModel('mirial-prime');
  await wait(30_000);
  models.preloadPlanetModel('mirial-prime');
  models.renewPlanetModels();
  const view = await open('mirial-prime');
  expect(view.container.textContent).toBe('stand-in');
  goOn();
  await settle();
  expect(view.container.textContent).toBe('mirial 0');
  expect(copies).toHaveLength(1);
});

it('unpacks what is on screen anew when the graphics chip has lost it', async () => {
  const { ModelsAhead } = await import('../src/components/map/scene/ModelsAhead');
  const map = render(<ModelsAhead />);
  (await open('hoth-prime')).unmount();
  const view = await open('mirial-prime');
  copies.forEach(draw);
  act(() => void canvas.dispatchEvent(new Event('webglcontextrestored')));
  await settle();
  expect(unpacked()).toEqual(['hoth', 'mirial', 'mirial']);
  expect(view.container.textContent).toMatch(/^mirial/);
  expect(copies.map((c) => c.disposed)).toEqual([true, true, false]);
  expect(copies[2].closed()).toBe(0);
  // The one that was not on screen is unpacked when it is next needed.
  view.unmount();
  await open('hoth-prime');
  expect(unpacked().pop()).toBe('hoth');
  // And another canvas starts from the files again.
  map.unmount();
  expect(copies.every((c) => c.disposed)).toBe(true);
});

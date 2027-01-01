import { act, render, renderHook } from '@testing-library/react';
import { Command } from 'cmdk';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';

const loader = vi.hoisted(() => ({
  load: vi.fn(() => ({ scene: new THREE.Group() })),
  preload: vi.fn((_loader: unknown, _path: string) => {}),
}));
const loaded = () => loader.preload.mock.calls.map(([, path]) => path);
vi.mock('@/lib/supabase', () => ({ supabase: null, supabaseConfigured: false }));
const gl = {
  getRenderTarget: () => null,
  setRenderTarget: vi.fn(),
  compileAsync: vi.fn((_subject: THREE.Object3D) => new Promise<void>(() => {})),
};
vi.mock('@react-three/fiber', () => ({
  useThree: () => ({ gl }),
  useFrame: () => {},
  useLoader: Object.assign(loader.load, { preload: loader.preload }),
}));

import { LoadHighlighted } from '../src/components/map/core/LoadHighlighted';
import { findPlaces } from '../src/components/map/core/search';
import {
  choose,
  clearSelection,
  loadSoon,
  useLoadHovered,
} from '../src/components/map/core/selection';
import { WarmUp } from '../src/components/map/scene/WarmUp';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';
import { useGalaxyUIStore } from '../src/store/galaxyUIStore';

const systems = useGalaxyDataStore.getState().systems;
const atImport = loader.preload.mock.calls.length;
afterEach(() => {
  clearSelection();
  useGalaxyDataStore.setState({ systems });
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('warms the textured, double-sided planet shader without loading a model', () => {
  vi.useFakeTimers();
  render(<WarmUp />);
  vi.advanceTimersToNextFrame();
  expect(atImport).toBe(0);
  expect(loader.load).not.toHaveBeenCalled();
  expect(loader.preload).not.toHaveBeenCalled();
  const materials: THREE.Material[] = [];
  for (const [subject] of gl.compileAsync.mock.calls) {
    subject.traverse((node) => {
      if (node instanceof THREE.Mesh) materials.push(...[node.material].flat());
    });
  }
  expect(materials).toContainEqual(
    expect.objectContaining({
      isMeshStandardMaterial: true,
      side: THREE.DoubleSide,
      map: expect.any(THREE.Texture),
    }),
  );
});

it('starts just the selected model before flight, even when only its system was picked', () => {
  choose({ kind: 'fleet', id: 'fleet' });
  choose({ kind: 'system', id: 'unknown' });
  expect(loader.preload).not.toHaveBeenCalled();
  choose({ kind: 'system', id: 'hoth' }, false);
  expect(loaded()).toEqual(['/models/planets/hoth.glb']);
});

it('distinguishes opening one planet from opening its whole system', () => {
  const [base] = systems;
  const planets = ['tython-prime', 'coruscant-prime', 'custom'].map((id) => ({
    ...base.planets[0],
    id,
  }));
  const system = { ...base, planets };
  useGalaxyDataStore.setState({ systems: [system] });
  choose({ kind: 'system', id: system.id, planetId: planets[1].id }, true);
  expect(loaded()).toEqual(['/models/planets/coruscant.glb']);
  loader.preload.mockClear();
  choose({ kind: 'system', id: system.id }, true);
  expect(loaded()).toEqual(['/models/planets/tython.glb', '/models/planets/coruscant.glb']);
});

it('loads the model of a place someone rests on, and nothing for one they only pass over', () => {
  vi.useFakeTimers();
  const passOver = loadSoon({ kind: 'system', id: 'hoth' });
  vi.advanceTimersByTime(60);
  passOver();
  const rest = loadSoon({ kind: 'system', id: 'tatooine' });
  vi.advanceTimersByTime(60);
  expect(loader.preload).not.toHaveBeenCalled();
  vi.advanceTimersByTime(60);
  rest();
  expect(loaded()).toEqual(['/models/planets/tatooine.glb']);
});

it('loads the model of a marker the pointer rests on, but not when the map is dragged by it', () => {
  vi.useFakeTimers();
  const { setHovered } = useGalaxyUIStore.getState();
  const { result, unmount } = renderHook(() => useLoadHovered());
  setHovered('hoth');
  vi.advanceTimersByTime(60);
  result.current();
  vi.advanceTimersByTime(1000);
  expect(loader.preload).not.toHaveBeenCalled();
  setHovered('tatooine');
  vi.advanceTimersByTime(120);
  expect(loaded()).toEqual(['/models/planets/tatooine.glb']);
  setHovered('hoth');
  unmount();
  vi.advanceTimersByTime(1000);
  setHovered(null);
  expect(loaded()).toHaveLength(1);
});

it('loads one model at most before a system of several is chosen', () => {
  const [base] = systems;
  const planets = ['custom', 'tython-prime', 'coruscant-prime'].map((id) => ({
    ...base.planets[0],
    id,
  }));
  useGalaxyDataStore.setState({ systems: [{ ...base, planets }] });
  vi.useFakeTimers();
  loadSoon({ kind: 'system', id: base.id });
  loadSoon({ kind: 'fleet', id: base.id });
  vi.advanceTimersByTime(200);
  expect(loaded()).toEqual(['/models/planets/tython.glb']);
});

it('loads only the highlighted search result, and only once typing pauses', () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView ??= () => {};
  vi.useFakeTimers();
  const list = (query: string) => {
    const hits = findPlaces(query, systems, []);
    return (
      <Command shouldFilter={false}>
        <Command.Input value={query} />
        <LoadHighlighted hits={hits} />
        <Command.List>
          {hits.map((hit) => (
            <Command.Item key={hit.key} value={hit.key} />
          ))}
        </Command.List>
      </Command>
    );
  };
  const view = render(list('ta'));
  act(() => vi.advanceTimersByTime(50));
  view.rerender(list('hoth'));
  act(() => vi.advanceTimersByTime(50));
  expect(loader.preload).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(200));
  expect(loaded()).toEqual(['/models/planets/hoth.glb']);
});

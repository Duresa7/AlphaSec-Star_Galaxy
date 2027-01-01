import { render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { Children, isValidElement, useLayoutEffect, useRef, type ReactNode } from 'react';
import { PerspectiveCamera } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: null, supabaseConfigured: false }));
vi.mock('@/hooks/useRole', () => ({ useRole: () => ({ isAdmin: true }) }));

type Frame = (
  state: { camera: PerspectiveCamera; clock: { elapsedTime: number } },
  dt: number,
) => void;
const map = vi.hoisted(() => ({
  markers: [] as unknown[],
  /** What is run in a frame, in the order in which it was added, as on the real map. */
  frames: [] as Array<{ current: unknown }>,
  /** How far beside its place the fleet was when it was its turn to be drawn. */
  drawnAside: null as { x: number; z: number } | null,
}));
vi.mock('@react-three/fiber', async (original) => ({
  ...(await original<typeof import('@react-three/fiber')>()),
  // Only what moves names, and the markers, which are not drawn here.
  Canvas: ({ children }: { children: ReactNode }) =>
    Children.toArray(children).filter(
      (child) =>
        isValidElement<object>(child) &&
        'markers' in child.props &&
        ('reticle' in child.props || !('idle' in child.props)),
    ),
  useFrame: (frame: Frame) => {
    const latest = useRef(frame);
    useLayoutEffect(() => void (latest.current = frame));
    useLayoutEffect(() => {
      map.frames.push(latest);
      return () => void map.frames.splice(map.frames.indexOf(latest), 1);
    }, []);
  },
}));
vi.mock('@/components/map/scene/markers', async (original) => ({
  ...(await original<typeof import('../src/components/map/scene/markers')>()),
  useMarkers: () => map.markers,
}));
vi.mock('@/components/map/scene/MapMarkers', async () => {
  const { useFrame } = await import('@react-three/fiber');
  const { asideOf } = await import('../src/components/map/scene/berths');
  return {
    MapMarkers: () => {
      useFrame(() => void (map.drawnAside = asideOf('fleet')));
      return null;
    },
  };
});

import { MapScene } from '../src/components/map/scene/MapScene';
import { forgetAsides } from '../src/components/map/scene/berths';
import { LANDING_SPOT, screenSpots } from '../src/components/map/scene/markers';
import { frameListeners, landing, MAP_FOV, mapView } from '../src/components/map/scene/mapView';
import { useGalaxySelectionStore } from '../src/store/galaxySelectionStore';
import { useGalaxyUIStore } from '../src/store/galaxyUIStore';

const FRAME = 1 / 60;
const place = (id: string, x: number, more = {}) => ({
  id,
  name: id,
  kind: 'system',
  size: 2,
  weight: 2,
  x,
  z: 0,
  ...more,
});
const before = {
  ui: useGalaxyUIStore.getState(),
  selection: useGalaxySelectionStore.getState(),
};
const size = { width: 60, height: 20 };
const camera = new PerspectiveCamera(MAP_FOV, 1.6, 0.1, 3200);
const clock = { elapsedTime: 0 };
let view: ReturnType<typeof render>;

const frame = (times = 1) => {
  for (let i = 0; i < times; i++) {
    clock.elapsedTime += FRAME;
    for (const { current } of [...map.frames]) (current as Frame)({ camera, clock }, FRAME);
  }
};
/** Less than it takes until everything is looked at again, and time enough to choose names. */
const SOON = 12;
const name = (id: string) =>
  [...view.container.querySelectorAll<HTMLElement>('.map-label')].find(
    (label) => label.textContent === id,
  )!;
const named = () =>
  [...view.container.querySelectorAll('.map-label[data-shown]')].map((label) => label.textContent);
const reticle = () => view.container.querySelector<HTMLElement>('.map-reticle')!;

/** Opens the map and lets it come to rest, just after it was last looked at. */
function open(...markers: unknown[]) {
  map.markers = markers;
  view = render(<MapScene look="classic" charted />);
  frame(150);
  const looked = vi.spyOn(screenSpots, 'clear');
  while (!looked.mock.calls.length) frame();
  looked.mockClear();
  return looked;
}

beforeEach(() => {
  Object.assign(mapView, { width: 1440, height: 900 });
  Object.assign(size, { width: 60, height: 20 });
  camera.position.set(0, 170, 0.2);
  camera.lookAt(0, 0, 0);
  clock.elapsedTime = 0;
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => size.width);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => size.height);
});
afterEach(() => {
  view.unmount();
  landing.point = null;
  forgetAsides();
  useGalaxyUIStore.setState(before.ui, true);
  useGalaxySelectionStore.setState(before.selection, true);
});

describe('a map that nobody touches', () => {
  it('works nothing out, and still tells whoever follows it in every frame', () => {
    const looked = open(place('a', -40), place('b', 40));
    const heard = vi.fn();
    frameListeners.add(heard);
    frame(SOON);
    frameListeners.delete(heard);
    expect(looked).not.toHaveBeenCalled();
    expect(heard).toHaveBeenCalledTimes(SOON);
    expect(named()).toEqual(['a', 'b']);
  });

  it('follows what is being placed', () => {
    open(place('a', -40));
    const draft = { name: 'New', faction: 'neutral' } as never;
    useGalaxyUIStore.setState({ placement: { kind: 'planet', draft } });
    landing.point = { x: 0, z: 0 };
    frame(150);
    const was = screenSpots.get(LANDING_SPOT)!;
    landing.point = { x: 20, z: 0 };
    frame();
    expect(screenSpots.get(LANDING_SPOT)!.x).toBeGreaterThan(was.x + 50);
    frame(150);
    useGalaxyUIStore.setState({ placement: null });
    frame();
    expect(screenSpots.has(LANDING_SPOT)).toBe(false);
  });

  it('names only what is searched for', () => {
    open(place('apple', -40), place('pear', 40));
    useGalaxyUIStore.setState({ searchQuery: 'pear' });
    frame(SOON);
    expect(named()).toEqual(['pear']);
  });

  it('hides its names and shows them again, and always names what is pointed at', () => {
    open(place('a', -40), place('b', 40));
    useGalaxyUIStore.setState({ showLabels: false });
    frame(SOON);
    expect(named()).toEqual([]);
    frame(150);
    useGalaxyUIStore.setState({ hoveredId: 'b' });
    frame(SOON);
    expect(named()).toEqual(['b']);
    frame(150);
    useGalaxyUIStore.setState({ showLabels: true });
    frame(SOON);
    expect(named()).toEqual(['a', 'b']);
  });

  it('puts the ring around what is chosen in the next frame', () => {
    open(place('a', -40), place('b', 40));
    expect(reticle().hasAttribute('data-shown')).toBe(false);
    for (const id of ['a', 'b']) {
      useGalaxySelectionStore.setState({ selectedSystemId: id });
      frame();
      const { x, y } = screenSpots.get(id)!;
      expect(reticle().hasAttribute('data-shown')).toBe(true);
      expect(reticle().style.transform).toContain(`translate(${x}px, ${y}px)`);
      frame(150);
    }
    useGalaxySelectionStore.setState({ viewMode: 'system' });
    frame();
    expect(reticle().hasAttribute('data-shown')).toBe(false);
    expect(named()).toEqual([]);
  });

  it('keeps a name in the middle when it becomes wider by itself', () => {
    open(place('a', 0));
    const middle = () => {
      const [, left] = /translate\((-?[\d.]+)px/.exec(name('a').style.transform)!;
      return Number(left) + size.width / 2;
    };
    const was = middle();
    size.width = 104;
    frame();
    expect(middle()).toBeCloseTo(was, 0);
  });

  it('chooses names anew when there is no longer room for all of them', () => {
    open(...[-40, -24, -8, 8, 24, 40].map((x) => place(`at ${x}`, x)));
    expect(named()).toHaveLength(6);
    size.width = 400;
    frame(SOON);
    expect(named().length).toBeLessThan(6);
  });

  it('draws its markers after everything around them has its place', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: /reduce/.test(query),
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
    camera.position.set(0, 40, 0.04);
    map.markers = [place('planet', 0), place('fleet', 0, { kind: 'fleet' })];
    view = render(<MapScene look="classic" charted />);
    frame();
    expect(map.drawnAside!.z).toBeGreaterThan(1);
  });
});

describe('a name on the map', () => {
  it('can be seen when it is shown, and only then', () => {
    map.markers = [];
    view = render(
      <>
        <style>{readFileSync('src/components/map/core/base.css', 'utf8')}</style>
        <div className="map-label">hidden</div>
        <div className="map-label" data-shown="">
          shown
        </div>
      </>,
    );
    const { visibility, opacity } = getComputedStyle(name('shown'));
    expect([visibility, opacity]).toEqual(['visible', '1']);
    expect(getComputedStyle(name('hidden')).visibility).toBe('hidden');
  });
});

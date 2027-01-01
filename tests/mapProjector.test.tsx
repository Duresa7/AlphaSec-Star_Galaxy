import { fireEvent, render } from '@testing-library/react';
import { Children, isValidElement, type ReactNode } from 'react';
import { PerspectiveCamera } from 'three';
import { expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: null, supabaseConfigured: false }));
vi.mock('@/hooks/useRole', () => ({ useRole: () => ({ isAdmin: false }) }));
vi.mock('@/components/map/scene/markers', async (original) => ({
  ...(await original<typeof import('../src/components/map/scene/markers')>()),
  useMarkers: () =>
    [-40, 40].map((x, i) => ({
      id: String(i),
      name: String(i),
      kind: 'system',
      size: 2,
      weight: 2,
      x,
      z: 0,
    })),
}));

// Mount just the projector inside the canvas, alongside the real DOM overlay.
type Frame = (
  state: { camera: PerspectiveCamera; clock: { elapsedTime: number } },
  dt: number,
) => void;
let project: Frame;
vi.mock('@react-three/fiber', async (original) => ({
  ...(await original<typeof import('@react-three/fiber')>()),
  Canvas: ({ children }: { children: ReactNode }) =>
    Children.toArray(children).find(
      (child) => isValidElement<object>(child) && 'reticle' in child.props,
    ),
  useFrame: (frame: Frame) => {
    project = frame;
  },
}));

import { MapScene } from '../src/components/map/scene/MapScene';
import { labelBoxes, screenSpots } from '../src/components/map/scene/markers';
import { mapView, MAP_FOV } from '../src/components/map/scene/mapView';
import { useGalaxySelectionStore } from '../src/store/galaxySelectionStore';
import { useGalaxyUIStore } from '../src/store/galaxyUIStore';

it('measures all shown labels before moving any, even between label sorts', () => {
  useGalaxySelectionStore.setState({ selectedSystemId: '0', viewMode: 'topdown' });
  const { container, getByRole } = render(<MapScene look="classic" charted />);
  const camera = new PerspectiveCamera(MAP_FOV, mapView.width / mapView.height, 0.1, 3200);
  camera.position.set(0, 170, 0.2);
  camera.lookAt(0, 0, 0);
  const labels = [...container.querySelectorAll<HTMLElement>('.map-label')];
  let width = 60;
  let height = 20;
  const reads: string[] = [];
  const measure = (value: number) => {
    reads.push(labels[0].style.transform);
    return value;
  };
  for (const label of labels) {
    Object.defineProperties(label, {
      offsetWidth: { get: () => measure(width) },
      offsetHeight: { get: () => measure(height) },
    });
  }
  project({ camera, clock: { elapsedTime: 1 } }, 1 / 60);
  expect(labelBoxes.size).toBe(2);
  expect(reads.every((value) => value === '')).toBe(true);
  const previous = labels[0].style.transform;

  // A font change and a pan on the next frame, well before the next sort.
  reads.length = 0;
  width = 101;
  height = 37;
  camera.position.x += 0.3;
  project({ camera, clock: { elapsedTime: 1 + 1 / 60 } }, 1 / 60);
  expect(reads).toEqual([previous, previous, previous, previous]);

  const spot = screenSpots.get('0')!;
  const top = spot.y - spot.r * 1.4 - 4 - height;
  const left = spot.x - width / 2;
  expect(labels[0].style.transform).toBe(`translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`);
  expect(labelBoxes.get('0')).toEqual({ x: left + width / 2, y: top, w: width, h: height });
  expect(container.querySelector<HTMLElement>('.map-reticle[data-shown]')!.style.transform).toBe(
    `translate(${spot.x}px, ${spot.y}px) translate(-50%, -50%)`,
  );

  // This point is inside the wider label but outside both the old box and the marker.
  fireEvent.pointerMove(getByRole('application'), { clientX: left + 1, clientY: top + 1 });
  expect(useGalaxyUIStore.getState().hoveredId).toBe('0');
});

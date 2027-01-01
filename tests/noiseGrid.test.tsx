import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useNoiseGrid } from '@/components/three/noiseGrid';

const map = vi.hoisted(() => ({
  canvas: null as HTMLCanvasElement | null,
  drawnInto: [] as unknown[],
  target: null as unknown,
}));
vi.mock('@react-three/fiber', () => {
  const gl = {
    get domElement() {
      return map.canvas;
    },
    getRenderTarget: () => map.target,
    setRenderTarget: (target: unknown) => void (map.target = target),
    render: () => void map.drawnInto.push(map.target),
  };
  return { useThree: (pick: (state: unknown) => unknown) => pick({ gl }) };
});

beforeEach(() => {
  map.canvas = document.createElement('canvas');
  map.drawnInto = [];
  map.target = 'what was being drawn into';
});

it('paints the grid once, and again after the graphics chip was reset', () => {
  const { result, rerender, unmount } = renderHook(() => useNoiseGrid());
  rerender();
  expect(map.drawnInto).toEqual([expect.objectContaining({ texture: result.current })]);

  map.canvas!.dispatchEvent(new Event('webglcontextrestored'));
  expect(map.drawnInto).toHaveLength(2);
  expect(map.drawnInto[1]).toBe(map.drawnInto[0]);
  expect(map.target).toBe('what was being drawn into');

  const gone = vi.fn();
  result.current.renderTarget!.addEventListener('dispose', gone);
  unmount();
  map.canvas!.dispatchEvent(new Event('webglcontextrestored'));
  expect(map.drawnInto).toHaveLength(2);
  expect(gone).toHaveBeenCalledTimes(1);
});

import { expect, it, vi } from 'vitest';

vi.unmock('@/utils/canDraw3D');

it('asks the browser once, and gives back what it got', async () => {
  const loseContext = vi.fn();
  const getContext = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue({ getExtension: () => ({ loseContext }) } as never);
  const { canDraw3D } = await import('@/utils/canDraw3D');
  expect(canDraw3D()).toBe(true);
  expect(canDraw3D()).toBe(true);
  expect(getContext).toHaveBeenCalledTimes(1);
  expect(loseContext).toHaveBeenCalledTimes(1);
});

it('says no when there are no 3D graphics', async () => {
  vi.resetModules();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const { canDraw3D } = await import('@/utils/canDraw3D');
  expect(canDraw3D()).toBe(false);
});

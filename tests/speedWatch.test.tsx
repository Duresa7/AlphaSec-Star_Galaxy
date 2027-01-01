import { render } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { SpeedWatch } from '@/components/three/SpeedWatch';

const frame = vi.hoisted(() => ({ draw: () => {} }));
vi.mock('@react-three/fiber', () => ({ useFrame: (draw: () => void) => (frame.draw = draw) }));

let now = 0;
beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
const draw = (...gaps: number[]) =>
  gaps.forEach((gap) => {
    now += gap;
    frame.draw();
  });

it('leaves out the time something was loading', () => {
  const onSample = vi.fn();
  render(<SpeedWatch onSample={onSample} />);
  draw(...Array(20).fill(20), 400, ...Array(25).fill(20));
  expect(onSample).toHaveBeenCalledTimes(1);
  expect(onSample.mock.calls[0][0]).toBeCloseTo(50);
});

it.each([
  ['evenly', Array(12).fill(125), 8],
  ['unevenly', Array(12).fill([30, 200]).flat(), 9],
  ['very much so', Array(12).fill(500), 2],
])('notices a picture that is slow all the time, %s', (_, gaps, fps) => {
  const onSample = vi.fn();
  render(<SpeedWatch onSample={onSample} />);
  draw(...gaps);
  expect(onSample.mock.calls.length).toBeGreaterThan(1);
  for (const [seen] of onSample.mock.calls) expect(Math.abs(seen - fps)).toBeLessThan(3);
});

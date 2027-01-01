import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { KindsToChoose } from '@/components/map/builders/Stage';

vi.mock('@/components/three/worlds/KindsAhead', () => ({ KindsAhead: () => 'building' }));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const building = () => screen.queryByText('building') !== null;

it('builds the other kinds of land only once the builder has been left alone', () => {
  render(<KindsToChoose />);
  pass(2000);
  expect(building()).toBe(false);
  for (const touch of [fireEvent.keyDown, fireEvent.pointerMove, fireEvent.wheel]) {
    touch(document.body);
    pass(2000);
    expect(building()).toBe(false);
  }
  pass(600);
  expect(building()).toBe(true);
});

it('stops as soon as somebody touches anything, and goes on later', () => {
  render(<KindsToChoose />);
  pass(3000);
  expect(building()).toBe(true);
  fireEvent.pointerDown(document.body);
  expect(building()).toBe(false);
  pass(3000);
  expect(building()).toBe(true);
});

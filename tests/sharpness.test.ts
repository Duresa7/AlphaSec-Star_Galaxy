import { describe, expect, it } from 'vitest';
import { adjustSharpness, SHARP, type Sharpness } from '@/components/three/sharpness';

/** Runs a chip for a while. `speed` is how fast it draws at a given level. */
function run(speed: (level: number) => number, samples: number, from: Sharpness = SHARP) {
  const levels: number[] = [];
  let now = from;
  for (let i = 0; i < samples; i++) {
    now = adjustSharpness(now, speed(now.level));
    levels.push(now.level);
  }
  return { now, levels, changes: levels.filter((l, i) => i && l !== levels[i - 1]).length };
}

describe('the sharpness of a slow picture', () => {
  it('stays whole on a chip that keeps up, and through one slow moment', () => {
    expect(run(() => 60, 40).now.level).toBe(1);
    expect(adjustSharpness(adjustSharpness(SHARP, 20), 60).level).toBe(1);
  });

  it('goes down while it is slow, and never below a limit', () => {
    expect(run((level) => Math.min(60, 40 / level ** 2), 20).now.level).toBeCloseTo(0.85);
    expect(run((level) => 12 / level, 60).now.level).toBeCloseTo(0.55);
  });

  it('takes a step for a chip that only just falls short, and then runs smoothly', () => {
    expect(run((level) => Math.min(60, 52 / level ** 2), 6).now.level).toBeCloseTo(0.85);
  });

  it('does not go back and forth when a sharper picture is just too much', () => {
    const { changes } = run((level) => (level > 0.9 ? 40 : 60), 240);
    expect(changes).toBeLessThanOrEqual(10);
  });

  it('comes back once there is room again', () => {
    const { now } = run(() => 40, 2);
    expect(now.level).toBeLessThan(1);
    expect(run(() => 60, 90, now).now.level).toBe(1);
  });

  it('keeps the whole picture when fewer pixels make no difference', () => {
    // A phone that saves its battery draws 30 frames a second, whatever they cost.
    const { now, levels } = run(() => 30, 40);
    expect(now.level).toBe(1);
    expect(Math.min(...levels)).toBeGreaterThanOrEqual(0.7 - 1e-9);
  });
});

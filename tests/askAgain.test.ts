import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { askAgain } from '../src/utils/askAgain';

/** Every request that was made, to be answered by hand. */
function asking(signal?: AbortSignal) {
  const requests: Array<{
    signal: AbortSignal;
    answer: (value: string) => void;
    fail: (error: Error) => void;
  }> = [];
  const outcome = vi.fn();
  askAgain<string>(
    (own) => new Promise((answer, fail) => requests.push({ signal: own, answer, fail })),
    signal,
  ).then(outcome, (error: Error) => outcome(error.message));
  return { requests, outcome };
}
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('asks once when the answer comes in time', async () => {
  const { requests, outcome } = asking();
  await wait(30_999);
  requests[0].answer('first');
  await wait(1_000_000);
  expect(requests).toHaveLength(1);
  expect(outcome.mock.calls).toEqual([['first']]);
  expect(vi.getTimerCount()).toBe(0);
});

it('takes the first answer, whichever request it is from, and cancels the other', async () => {
  for (const winner of [0, 1]) {
    const { requests, outcome } = asking();
    await wait(31_000);
    expect(requests.map((r) => r.signal.aborted)).toEqual([false, false]);
    requests[winner].answer(`from ${winner}`);
    await wait(0);
    expect(requests[1 - winner].signal.aborted).toBe(true);
    requests[1 - winner].answer('too late');
    await wait(1_000_000);
    expect(outcome.mock.calls).toEqual([[`from ${winner}`]]);
    expect(requests).toHaveLength(2);
  }
});

it('never cancels the first for being slow, and replaces only the second', async () => {
  const { requests, outcome } = asking();
  const open = () => requests.flatMap((r, n) => (r.signal.aborted ? [] : [n]));
  for (const [ms, left] of [
    [31_000, [0, 1]],
    [60_000, [0, 2]],
    [120_000, [0, 3]],
    [240_000, [0, 4]],
    [240_000, [0, 5]],
  ] as const) {
    await wait(ms);
    expect(open()).toEqual(left);
  }
  requests[2].answer('from one that was replaced');
  await wait(0);
  expect(outcome).not.toHaveBeenCalled();
  requests[0].answer('first');
  await wait(0);
  expect(outcome.mock.calls).toEqual([['first']]);
});

it('fails as soon as the first fails, but not because of the second', async () => {
  const { requests, outcome } = asking();
  await wait(31_000);
  requests[1].fail(new Error('second'));
  await wait(60_000);
  expect(outcome).not.toHaveBeenCalled();
  expect(requests).toHaveLength(3);
  requests[0].fail(new Error('first'));
  await wait(0);
  expect(outcome.mock.calls).toEqual([['first']]);
  expect(requests[2].signal.aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

it('stops when whoever asked gives up', async () => {
  const giveUp = new AbortController();
  const { requests } = asking(giveUp.signal);
  await wait(31_000);
  giveUp.abort();
  expect(requests.map((r) => r.signal.aborted)).toEqual([true, true]);
  await wait(1_000_000);
  expect(requests).toHaveLength(2);
  const late = asking(giveUp.signal);
  expect(late.requests[0].signal.aborted).toBe(true);
  await wait(1_000_000);
  expect(late.requests).toHaveLength(1);
});

it('has at most four second requests under way, and lets others have their turn', async () => {
  const all = Array.from({ length: 6 }, () => asking());
  const second = () => all.map(({ requests }) => requests.length - 1);
  await wait(31_000);
  expect(second()).toEqual([1, 1, 1, 1, 0, 0]);
  for (const { requests } of all.slice(0, 4)) requests[1].answer('done');
  await wait(60_000);
  expect(second()).toEqual([1, 1, 1, 1, 1, 1]);
  for (const { requests } of all.slice(4)) requests[1].answer('done');
  await wait(0);
  for (const { outcome } of all) expect(outcome.mock.calls).toEqual([['done']]);
});

import { act, render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import { expect, it, vi } from 'vitest';
import { lazyPart } from '../src/utils/lazyPart';

const Builder = ({ name }: { name: string }) => <p>Building {name}</p>;
const show = (View: ReturnType<typeof lazyPart<{ name: string }>>['View']) =>
  render(
    <Suspense fallback={<p>Loading</p>}>
      <View name="Hoth" />
    </Suspense>,
  );

it('draws what was fetched ahead at once, without a placeholder', async () => {
  const load = vi.fn(async () => ({ default: Builder }));
  const { fetch, View } = lazyPart(load);
  await fetch();
  show(View);
  expect(screen.getByText('Building Hoth')).toBeTruthy();
  expect(screen.queryByText('Loading')).toBeNull();
  expect(load).toHaveBeenCalledTimes(1);
});

it('waits for what is not here yet, also after fetching it ahead failed', async () => {
  let arrive = (_: { default: typeof Builder }) => {};
  const load = vi
    .fn<() => Promise<{ default: typeof Builder }>>()
    .mockRejectedValueOnce(new Error('offline'))
    .mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
  const { fetch, View } = lazyPart(load);
  await expect(fetch()).rejects.toThrow('offline');
  show(View);
  expect(screen.getByText('Loading')).toBeTruthy();
  await act(async () => arrive({ default: Builder }));
  expect(await screen.findByText('Building Hoth')).toBeTruthy();
});

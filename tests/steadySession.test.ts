import { expect, it, vi } from 'vitest';
import { steadySession } from '../src/lib/steadySession';

const RENEW = 'https://map.test/auth/v1/token?grant_type=refresh_token';

it.each([
  [429, 30_000],
  [200, 1000],
])('waits its full time from the moment a slow answer (%i) arrives', async (status, pause) => {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const server = vi.fn(async () => {
    now += 31_000;
    return Response.json({ expires_in: 3600 }, { status });
  });
  const ask = steadySession(server);
  const renew = () => ask(RENEW).catch(() => null);
  await renew();
  now += pause - 1;
  await renew();
  expect(server).toHaveBeenCalledTimes(1);
  now += 1;
  await renew();
  expect(server).toHaveBeenCalledTimes(2);
});

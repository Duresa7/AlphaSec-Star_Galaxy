/** How long to leave between renewals that work, the more of them there were lately. */
const BETWEEN_MS = [1000, 10_000, 30_000, 60_000, 120_000];
const LATELY_MS = 600_000;
/** How long to leave the server alone after it has had enough. */
const REFUSED_MS = [30_000, 60_000, 120_000, 300_000];

const step = (delays: number[], n: number) => delays[Math.min(n, delays.length) - 1] ?? 0;

/** The answers of the server that can hold a session. */
const SESSION = /\/auth\/v1\/(token|signup|verify)$/;

/**
 * The server says when a session runs out by its own clock, which the client then compares with the
 * one of this computer. Where that is an hour fast, a new session has already run out and is
 * renewed with every request. So this counts from the moment the session arrives.
 */
async function byThisClock(response: Response) {
  if (!response.ok) return response;
  const body: unknown = await response.json();
  if (typeof body === 'object' && body && 'expires_in' in body) {
    const lasts = Number(body.expires_in);
    if (lasts > 0) Object.assign(body, { expires_at: Math.round(Date.now() / 1000) + lasts });
  }
  const { status, headers } = response;
  return Response.json(body, { status, headers });
}

/**
 * Keeps sessions alive without ever asking for more of them than makes sense. When renewing does
 * not help, or the server has had enough, further tries fail as if it could not be reached: the
 * client keeps the session and tries again later, where a refusal would sign the person out.
 */
export function steadySession(ask: typeof fetch): typeof fetch {
  let renewals: number[] = [];
  let refusals = 0;
  let next = 0;
  return async (input, init) => {
    const { pathname, searchParams } = new URL(input instanceof Request ? input.url : input);
    if (!pathname.includes('/auth/v1/')) return ask(input, init);
    if (searchParams.get('grant_type') !== 'refresh_token') {
      // Whoever signs in or out starts afresh.
      if (/\/(token|logout)$/.test(pathname)) [renewals, refusals, next] = [[], 0, 0];
      const response = await ask(input, init);
      return SESSION.test(pathname) ? byThisClock(response) : response;
    }
    // Not by the clock, because a wrong one may be why there are so many.
    if (performance.now() < next) {
      throw new TypeError('The session was renewed too often. Trying again later.');
    }
    const response = await ask(input, init);
    // A wait begins when its reason is known, however long the answer took.
    const now = performance.now();
    if (response.status === 429) {
      next = now + step(REFUSED_MS, ++refusals);
      throw new TypeError('The server refuses to renew the session for now. Trying again later.');
    }
    if (response.ok) {
      refusals = 0;
      renewals = [...renewals.filter((then) => now - then < LATELY_MS), now];
      next = now + step(BETWEEN_MS, renewals.length);
    }
    return byThisClock(response);
  };
}

import { workOwner } from '@/store/unsavedWork';

/** The code of the error that stands in for an answer nobody should believe. */
export const NO_SESSION = 'no_session';

export const isNoSession = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === NO_SESSION;

/** Row security shows these to members only. To anyone else they look empty, without an error. */
const MEMBERS_ONLY =
  /\/rest\/v1\/(custom_systems|custom_fleets|custom_factions|app_settings|profiles)$/;

/** What changes the shared map. */
const MAP_CHANGES =
  /\/rest\/v1\/(custom_systems|custom_fleets|custom_factions|app_settings|rpc\/delete_faction_and_reassign)$/;

/**
 * A page from before saves were checked against the newest version writes over whatever is there.
 * So the database takes changes to the map only from pages that say they do check, in
 * `app_private.refuse_outdated_pages`. They say so in a header that the client always sends anyway,
 * because browsers and the server between them can refuse one they do not know.
 */
const CHECKS_VERSIONS = 'galaxy-map/2';

function sayWhichPage(init: RequestInit | undefined): RequestInit {
  const headers = new Headers(init?.headers);
  headers.set('X-Client-Info', `${headers.get('X-Client-Info') ?? ''} ${CHECKS_VERSIONS}`.trim());
  return { ...init, headers };
}

/** Whose session a token is from. Null when it does not say, which is for the server to judge. */
function userOf(token: string | null): string | null {
  try {
    const [, claims] = (token ?? '').split('.');
    const { sub } = JSON.parse(atob(claims.replace(/-/g, '+').replace(/_/g, '/')));
    return typeof sub === 'string' ? sub : null;
  } catch {
    return null;
  }
}

const noSession = (message: string) =>
  Response.json({ code: NO_SESSION, message }, { status: 401 });

/**
 * When a session cannot be renewed, the client goes on for a while as a visitor who is not signed
 * in. The map would then seem empty, everything on it deleted and every account without rights. So
 * such a request is refused here, by what it really carries, and counts as failed.
 *
 * All tabs share one session. When someone else signs in in another tab, their token is used here
 * before this tab hears of it, so a change to the map has to carry the token of whoever made it.
 *
 * The server can also find that a session has run out while the clock of this computer, set back,
 * says otherwise. Then it is renewed, and until that is done the request counts as failed too.
 */
export function membersOnly(
  publicKey: string,
  ask: typeof fetch,
  renew: () => Promise<unknown>,
): typeof fetch {
  let renewing: Promise<unknown> | undefined;
  return async (input, init) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input);
    const token = new Headers(init?.headers).get('Authorization');
    const signedOut = !token || token === `Bearer ${publicKey}`;
    const method = init?.method ?? 'GET';
    const changesMap = method !== 'HEAD' && method !== 'GET' && MAP_CHANGES.test(pathname);
    const user = userOf(token);
    const owner = workOwner();
    const notTheirs = user !== null && owner !== null && user !== owner;
    // Counting is left alone: the front page shows a number of members to everyone.
    if (
      (signedOut && method !== 'HEAD' && MEMBERS_ONLY.test(pathname)) ||
      (notTheirs && changesMap)
    ) {
      return noSession('There is no valid session, so this was not asked.');
    }
    const response = await ask(input, changesMap ? sayWhichPage(init) : init);
    if (response.status !== 401 || signedOut || !pathname.includes('/rest/v1/')) return response;
    renewing ??= renew()
      .catch(() => {})
      .finally(() => (renewing = undefined));
    return noSession('The session ran out, so this was refused.');
  };
}

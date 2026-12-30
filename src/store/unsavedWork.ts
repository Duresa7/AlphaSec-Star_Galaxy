/*
 * Whose unsaved work is in this tab. Signing in and out concerns every page, but only the map has
 * work that waits, so the map reports in once it has been downloaded and no page has to load it.
 */

interface UnsavedWork {
  /** A sentence about what would be lost, or null when there is nothing. */
  describe: () => string | null;
  forget: () => void;
}

let work: UnsavedWork | null = null;
let owner: string | null = null;

export const registerUnsavedWork = (source: UnsavedWork) => {
  work = source;
};

/** Whoever this tab last knew to be signed in, until they sign out by choice. */
export const workOwner = () => owner;

export const unsavedWork = () => work?.describe() ?? null;

/** Nothing of it is left for whoever uses this tab next. */
export function forgetUnsavedWork() {
  owner = null;
  work?.forget();
}

/**
 * Called with whoever is signed in. Someone else starts with a clean map, while a session that ran
 * out does not cost its owner anything: the work is still here when they come back.
 */
export function unsavedWorkIsOf(userId: string) {
  if (owner !== null && owner !== userId) work?.forget();
  owner = userId;
}

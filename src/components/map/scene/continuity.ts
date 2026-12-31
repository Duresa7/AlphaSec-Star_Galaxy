/**
 * Opening a place goes on from its marker, and going back ends at it. Whichever side is leaving
 * writes down how large the thing was, and the other one starts there.
 */

/** A note counts only for the frames in which the map and a close-up trade places. */
const FRESH_MS = 300;

interface Note {
  id: string;
  /** Size in the world, in the same measure on both sides. */
  size: number;
  at: number;
}

const markers = new Map<string, Note>();
let closeUp: Note | null = null;

const fresh = (note: Note | null | undefined, id: string) =>
  note?.id === id &&
  performance.now() - note.at < FRESH_MS &&
  !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? note.size
    : null;

export function noteMarker(id: string, size: number) {
  const note = markers.get(id);
  if (note) [note.size, note.at] = [size, performance.now()];
  else markers.set(id, { id, size, at: performance.now() });
}

export const forgetMarker = (id: string) =>
  // A close-up reads it right after the marker has gone.
  void window.setTimeout(() => {
    const note = markers.get(id);
    if (note && performance.now() - note.at > FRESH_MS) markers.delete(id);
  }, FRESH_MS * 2);

export function noteCloseUp(id: string, size: number) {
  closeUp = { id, size, at: performance.now() };
}

/** The size the marker had, if this place is being opened from the map. */
export const markerBefore = (id: string) => fresh(markers.get(id), id);
/** The size the place had, if someone is coming back from it. */
export const closeUpBefore = (id: string) => fresh(closeUp, id);

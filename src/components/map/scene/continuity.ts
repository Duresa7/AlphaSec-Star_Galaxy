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
  /** How far from its place it was drawn. */
  aside: { x: number; z: number };
  at: number;
}

const HERE = { x: 0, z: 0 };

const markers = new Map<string, Note>();
let closeUp: Note | null = null;

const fresh = (note: Note | null | undefined, id: string) =>
  note?.id === id &&
  performance.now() - note.at < FRESH_MS &&
  !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? note
    : null;

/** The note can be kept, and dated anew for as long as the marker stays as it is. */
export function noteMarker(id: string, size: number, aside = HERE): Note {
  const now = { id, size, aside, at: performance.now() };
  const note = markers.get(id);
  if (note) return Object.assign(note, now);
  markers.set(id, now);
  return now;
}

export const forgetMarker = (id: string) =>
  // A close-up reads it right after the marker has gone.
  void window.setTimeout(() => {
    const note = markers.get(id);
    if (note && performance.now() - note.at > FRESH_MS) markers.delete(id);
  }, FRESH_MS * 2);

export function noteCloseUp(id: string, size: number) {
  closeUp = { id, size, aside: HERE, at: performance.now() };
}

/** How the marker was drawn, if this place is being opened from the map. */
export const markerBefore = (id: string) => fresh(markers.get(id), id);
/** The size the place had, if someone is coming back from it. */
export const closeUpBefore = (id: string) => fresh(closeUp, id)?.size ?? null;

import { isGreat } from '@/config/majorPlaces';
import type { Marker } from './markers';

/** How far apart lesser names have to be with the whole galaxy in view, in pixels. */
const APART = 125;
/** A place with nothing around it needs only this share of that. */
const ALONE = 0.5;
/** Shares of the way out to the whole galaxy between which lesser names come and go. */
const [ALL_NAMED, FEWEST] = [0.42, 0.92];
/** What has a name keeps it a little longer, so that names do not flicker. */
const KEEPS = 0.9;

/** 0 where every place may have its name, 1 with the whole galaxy in view. */
export const farOut = (height: number, whole: number) =>
  Math.min(1, Math.max(0, (height / whole - ALL_NAMED) / (FEWEST - ALL_NAMED)));

export interface Ranking {
  /** Who is named first where there is no room for all. */
  ordered: Marker[];
  /** How much room each has to itself, in map units. Endless for a major place. */
  room: Map<string, number>;
}

/** Major places first, then the ones that stand alone, which nobody could mistake. */
export function rankNames(markers: Marker[]): Ranking {
  const away = (a: Marker, b: Marker) => Math.hypot(a.x - b.x, a.z - b.z);
  const nearest = (of: Marker, others: Marker[], count = others.length) => {
    let least = Infinity;
    for (let i = 0; i < count; i++) {
      if (others[i] !== of) least = Math.min(least, away(others[i], of));
    }
    return least;
  };
  const alone = new Map(markers.map((m) => [m.id, nearest(m, markers)]));
  const order = (a: Marker, b: Marker) =>
    b.standing - a.standing ||
    Number(b.kind === 'system') - Number(a.kind === 'system') ||
    b.weight - a.weight ||
    alone.get(b.id)! - alone.get(a.id)! ||
    a.id.localeCompare(b.id);
  const ordered = [...markers].sort(order);
  const room = new Map(
    ordered.map((m, i) => {
      if (m.standing) return [m.id, Infinity];
      const fromBetter = nearest(m, ordered, i);
      const own = m.kind === 'system' ? alone.get(m.id)! / ALONE : 0;
      return [m.id, Math.max(fromBetter, own)];
    }),
  );
  return { ordered, room };
}

/** Whether a place is named this far out. `unit` is how much of the map one pixel covers. */
export const hasRoom = (room: number, far: number, unit: number, named: boolean) =>
  room / unit >= APART * far * (named ? KEEPS : 1);

/** Named even where that hides part of another marker. */
export const comesFirst = (marker: Marker) => isGreat(marker.standing);

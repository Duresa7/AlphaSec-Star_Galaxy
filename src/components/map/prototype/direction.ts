import { useSyncExternalStore } from 'react';

export const DIRECTIONS = [
  { id: 'today', name: 'Today' },
  { id: 'targeting', name: 'Targeting computer' },
  { id: 'holotable', name: 'Holotable' },
  { id: 'datapad', name: 'Datapad' },
] as const;
export type Direction = (typeof DIRECTIONS)[number]['id'];
export type Staged = Exclude<Direction, 'today'>;

const param = (name: string) => new URLSearchParams(window.location.search).get(name);
const read = (): Direction => DIRECTIONS.find((d) => d.id === param('view'))?.id ?? 'today';

let current: Direction = import.meta.env.DEV ? read() : 'today';
const listeners = new Set<() => void>();

export function setDirection(next: Direction) {
  current = next;
  const url = new URL(window.location.href);
  url.searchParams.set('view', next);
  window.history.replaceState(window.history.state, '', url);
  listeners.forEach((l) => l());
}

export const useDirection = () =>
  useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => void listeners.delete(notify);
    },
    () => current,
  );

export const WIDE = '(min-width: 1180px)';

/** What each direction covers of the screen, so the ships stand in what is left. */
export function stagedInsets(direction: Staged) {
  const wide = window.matchMedia(WIDE).matches;
  if (direction === 'datapad') return { left: 0, right: 456, top: 64, bottom: 90 };
  return { left: wide ? 330 : 0, right: 350, top: 64, bottom: 90 };
}

/** Something to open at once, for links to one fleet. */
export const openAtOnce = () => (import.meta.env.DEV ? param('open') : null);

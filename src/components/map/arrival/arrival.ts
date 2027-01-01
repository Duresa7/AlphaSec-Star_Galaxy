import { useLayoutEffect } from 'react';
import { create } from 'zustand';
import { nextScreen, type Screen } from './screens';

/** What the holotable needs to turn into the map: where it is on the screen, and what is on it. */
export interface MapOnScreen {
  /** The galaxy's radius and its middle, in pixels. */
  radius: number;
  middle: [x: number, y: number];
  /** Seven numbers for each marker: where it is, in radii, how large in pixels, one of its own, and its colour. */
  dots: Float32Array;
}

/** How far the way to the map is: signing in, opening the page, loading the planets. */
export type Step = 0 | 1 | 2 | 3;

interface Arrival {
  /** The loading screen that is up, or null, and how many there have been. */
  screen: Screen | null;
  visit: number;
  /** How many parts of the site are still waiting. One takes over from another on the way. */
  waiting: number;
  step: Step;
  /** Set once the map can be seen. From then on the loading screen plays its ending. */
  map: MapOnScreen | null;
  /** Set once that ending lets the map be seen. */
  opening: boolean;
}

const AWAY = { screen: null, step: 0, map: null, opening: false } as const;

export const useArrival = create<Arrival>(() => ({ ...AWAY, waiting: 0, visit: 0 }));

/** The first visit, and every one from the front page, gets one of the big screens. */
let festive = true;

/** Called on the front page, on the way to the map. */
export const setOff = () => {
  festive = true;
};

function hold(step: Step) {
  const { screen, waiting, visit, step: before } = useArrival.getState();
  useArrival.setState({
    waiting: waiting + 1,
    visit: screen ? visit : visit + 1,
    screen: screen ?? nextScreen(festive),
    step: step > before ? step : before,
  });
  return () => {
    useArrival.setState((s) => ({ waiting: s.waiting - 1 }));
    // Whatever waits next takes over in the same breath. Otherwise there is no map to wait for.
    queueMicrotask(() => {
      const { waiting: left, map } = useArrival.getState();
      if (!left && !map) useArrival.setState(AWAY);
    });
  };
}

/** Keeps the loading screen up for as long as this is not null. */
export function useWaiting(step: Step | null) {
  const waits = step !== null;
  useLayoutEffect(() => (waits ? hold(0) : undefined), [waits]);
  useLayoutEffect(() => {
    if (step !== null && step > useArrival.getState().step) useArrival.setState({ step });
  }, [step]);
}

/** In the place of a page that is still on its way. */
export function Waiting({ step }: { step: Step }) {
  useWaiting(step);
  return null;
}

/** The map is there, behind the loading screen. */
export function arrive(map: MapOnScreen) {
  festive = false;
  if (useArrival.getState().screen) useArrival.setState({ map, step: 3 });
}

/** The loading screen has played its ending, or whoever waited has gone somewhere else. */
export const clearArrival = () => useArrival.setState(AWAY);

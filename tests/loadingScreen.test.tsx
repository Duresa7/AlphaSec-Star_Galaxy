import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  arrive,
  clearArrival,
  setOff,
  useArrival,
  Waiting,
} from '../src/components/map/arrival/arrival';
import { LoadingScreen } from '../src/components/map/arrival/LoadingScreen';
import { PICTURES } from '../src/components/map/arrival/pictures';
import { nextScreen, prepareScreen } from '../src/components/map/arrival/screens';

const MAP = { radius: 400, middle: [700, 400] as [number, number], dots: new Float32Array() };
const kind = () => useArrival.getState().screen?.kind;
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

const store = new Map<string, string>();
const memory = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
};

/** A browser that can draw in the background, as every one of today can. */
class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage?: (event: { data: string }) => void;
  onerror?: () => void;
  orders: { type: string }[] = [];
  terminate = vi.fn();
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(order: { type: string }) {
    this.orders.push(order);
  }
  says(data: string) {
    act(() => this.onmessage?.({ data }));
  }
}

function canDraw() {
  vi.stubGlobal('Worker', FakeWorker);
  HTMLCanvasElement.prototype.transferControlToOffscreen = vi.fn(() => ({}) as OffscreenCanvas);
}

/** Whether someone asked for less movement. */
const answerMedia = (reduce: boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduce && query.includes('reduce'),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

const pictures = () => [...document.querySelectorAll<HTMLImageElement>('.ld-picture img')];
const showPictures = () => pictures().forEach((img) => fireEvent.load(img));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
  store.clear();
  vi.stubGlobal('localStorage', memory);
  answerMedia(false);
  FakeWorker.all = [];
  useArrival.setState({ waiting: 0 });
  clearArrival();
  setOff();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLCanvasElement.prototype, 'transferControlToOffscreen');
});

describe('which loading screen comes', () => {
  it('is any of the three, and never the same twice in a row', () => {
    canDraw();
    const seen = Array.from({ length: 200 }, () => nextScreen(true));
    expect(new Set(seen.map((s) => s.kind))).toEqual(new Set(['hyperspace', 'holotable', 'ships']));
    seen.slice(1).forEach((s, i) => expect(s.kind).not.toBe(seen[i].kind));
  });

  it('shows every picture of ships, and not the last one again', () => {
    // Without a worker there are only the ships.
    const names = Array.from({ length: 200 }, () => {
      const next = nextScreen(true);
      return next.kind === 'ships' ? next.picture.name : next.kind;
    });
    expect(new Set(names)).toEqual(new Set(PICTURES.map((p) => p.name)));
    names.slice(1).forEach((name, i) => expect(name).not.toBe(names[i]));
  });

  it('keeps to the ships for people who asked for less movement', () => {
    canDraw();
    answerMedia(true);
    expect(Array.from({ length: 30 }, () => nextScreen(true).kind)).toEqual(
      Array(30).fill('ships'),
    );
  });

  it('is the one that was prepared', () => {
    prepareScreen();
    const last = JSON.parse(window.localStorage.getItem('map_loading_last')!);
    const next = nextScreen(true);
    expect(next.kind === 'ships' && next.picture.name).toBe(last.picture);
  });

  it('works where nothing can be stored', () => {
    const refuse = () => {
      throw new Error('denied');
    };
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });
    expect(nextScreen(true).kind).toBe('ships');
  });
});

describe('the way to the map', () => {
  const Way = ({ at }: { at: 'signing in' | 'page' | 'map' | 'refused' }) => (
    <>
      {at === 'signing in' && <Waiting step={0} />}
      {at === 'page' && <Waiting step={1} />}
      {at === 'map' && <Waiting step={2} />}
      <LoadingScreen />
    </>
  );

  it('is one screen from beginning to end', async () => {
    const { rerender } = render(<Way at="signing in" />);
    const first = pictures()[0];
    expect(first).toBeTruthy();
    for (const at of ['page', 'map'] as const) {
      rerender(<Way at={at} />);
      await wait(0);
      expect(pictures()[0]).toBe(first);
    }
    expect(useArrival.getState().step).toBe(2);
  });

  it('gives way when there will be no map', async () => {
    const { rerender } = render(<Way at="signing in" />);
    rerender(<Way at="refused" />);
    await wait(0);
    expect(kind()).toBeUndefined();
  });

  it('shows the ships for a moment, and then the map', async () => {
    render(<Way at="map" />);
    showPictures();
    act(() => arrive(MAP));
    await wait(1200);
    expect(screen.getByRole('status').dataset.leaving).toBeUndefined();
    await wait(200);
    expect(screen.getByRole('status').dataset.leaving).toBe('');
    await wait(1000);
    expect(kind()).toBeUndefined();
  });

  it('does not let the map wait for pictures that are slower', async () => {
    render(<Way at="map" />);
    act(() => arrive(MAP));
    await wait(0);
    expect(kind()).toBeUndefined();
  });

  it('is plain when coming back from another page', async () => {
    render(<Way at="map" />);
    act(() => arrive(MAP));
    await wait(0);
    cleanup();
    render(<Way at="map" />);
    expect(kind()).toBe('plain');
    act(() => arrive(MAP));
    await wait(0);
    expect(kind()).toBeUndefined();
  });

  it('says so when it takes long', async () => {
    render(<Way at="map" />);
    await wait(7900);
    expect(screen.queryByText('Still loading')).toBeNull();
    await wait(200);
    expect(screen.getByText('Still loading')).toBeTruthy();
  });
});

describe('a screen that is drawn', () => {
  const start = () => {
    canDraw();
    window.localStorage.setItem('map_loading_last', JSON.stringify({ kind: 'holotable' }));
    vi.spyOn(Math, 'random').mockReturnValue(0);
    render(
      <>
        <Waiting step={2} />
        <LoadingScreen />
      </>,
    );
    expect(kind()).toBe('hyperspace');
    return FakeWorker.all[FakeWorker.all.length - 1];
  };

  it('hears of the map, and ends when its worker is done', () => {
    const worker = start();
    expect(worker.orders.map((order) => order.type)).toEqual(['start']);
    act(() => arrive(MAP));
    expect(worker.orders[worker.orders.length - 1]).toEqual({ type: 'arrive', map: MAP });
    worker.says('leaving');
    expect(document.documentElement.dataset.arriving).toBe('');
    worker.says('done');
    expect(kind()).toBeUndefined();
  });

  it('makes way for the ships where the graphics card cannot draw it', () => {
    const worker = start();
    expect(pictures()).toHaveLength(0);
    worker.says('failed');
    expect(pictures().length).toBeGreaterThan(3);
    expect(worker.terminate).toHaveBeenCalled();
  });

  it('never keeps the map from anyone, even if it hangs', async () => {
    start();
    act(() => arrive(MAP));
    await wait(6100);
    expect(kind()).toBeUndefined();
  });
});

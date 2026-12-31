import { renderHook } from '@testing-library/react';
import { existsSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: null, supabaseConfigured: false }));

import { choose, clearSelection } from '../src/components/map/core/selection';
import {
  closeUpBefore,
  markerBefore,
  noteCloseUp,
  noteMarker,
} from '../src/components/map/scene/continuity';
import { findBerths, placeAside } from '../src/components/map/scene/berths';
import { DISTANCE_LIMITS } from '../src/components/three/cameraRig';
import { homePose, mapView, paintedRadius } from '../src/components/map/scene/mapView';
import {
  drawnRadius,
  fleetPicture,
  insideBand,
  picturedPlanets,
  planetPicture,
  showsReal,
  sizeAt,
  soonReal,
} from '../src/components/map/scene/markerPictures';
import { useMarkers, type Marker } from '../src/components/map/scene/markers';
import { BAND, base, chevron } from '../src/components/map/scene/markerShapes';
import {
  hangPicture,
  holdPicture,
  isNeeded,
  isWaiting,
  nextSitting,
  PICTURE_SIDES,
  releasePicture,
  type Held,
  type Sitting,
} from '../src/components/map/scene/pictureStore';
import { PLANET_PRESETS } from '../src/config/planetPresets';
import { WORLD_PRESETS } from '../src/config/worlds';
import {
  TOPDOWN_MARKER_MAX_SIZE,
  TOPDOWN_MARKER_MIN_SIZE,
} from '../src/config/topDownMarkerConfig';
import { shipCatalog } from '../src/data/shipCatalog';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';
import type { Planet } from '../src/types';

const SIZES = [TOPDOWN_MARKER_MIN_SIZE, 1.2, 1.8, 2.2, 3, 3.5, TOPDOWN_MARKER_MAX_SIZE];
const SCREEN = 900;
const planet = (id: string, more: Partial<Planet> = {}) =>
  ({ id, name: id, type: 'desert', faction: 'neutral', ...more }) as Planet;

describe('how large a marker is', () => {
  const from = (height: number, size: number) =>
    drawnRadius(paintedRadius(size, height, SCREEN), size, SCREEN);

  it('is what it always was from afar', () => {
    for (const size of SIZES.filter((s) => s <= 3.5)) {
      expect(from(220, size)).toBe(paintedRadius(size, 220, SCREEN));
    }
  });

  it('grows without a jump on the way in, and never into a huge shape', () => {
    for (const size of SIZES) {
      let last = from(250, size);
      for (let height = 249; height >= 20; height--) {
        const now = from(height, size);
        expect(now).toBeGreaterThan(last);
        expect(now / last).toBeLessThan(1.06);
        last = now;
      }
      expect(last).toBeLessThan(80);
    }
  });

  it('still tells a large one from a small one close by', () => {
    const near = SIZES.map((size) => from(20, size));
    expect(near).toEqual([...near].sort((a, b) => a - b));
    expect(near[near.length - 1] / near[1]).toBeGreaterThan(1.5);
  });
});

describe('when markers turn into the real thing', () => {
  const PLACES = SIZES.map((size) => ['system', size] as const);
  const FLEETS = SIZES.map((size) => ['fleet', size] as const);
  const turnsAt = (kind: 'system' | 'fleet', size: number) => {
    let height = 300;
    while (!showsReal(kind, size, height, false)) height -= 0.1;
    return height;
  };

  it('is not while the whole galaxy is in sight', () => {
    Object.assign(mapView, { width: 1440, height: SCREEN });
    for (const [kind, size] of [...PLACES, ...FLEETS]) {
      expect(showsReal(kind, size, homePose().distance, true)).toBe(false);
      expect(soonReal(kind, size, homePose().distance)).toBe(false);
    }
  });

  it('is once there is something to see of it, and well before the map is at its closest', () => {
    for (const [kind, size] of [...PLACES, ...FLEETS]) {
      const height = turnsAt(kind, size);
      expect(height).toBeGreaterThan(DISTANCE_LIMITS.topdown.min * 1.5);
      expect(paintedRadius(sizeAt(kind, size, height), height, SCREEN)).toBeGreaterThanOrEqual(6);
    }
  });

  it('is at once for sizes that are about the same', () => {
    expect(new Set([0.9, 1, 1.1, 1.2, 1.3].map((size) => turnsAt('system', size))).size).toBe(1);
    // However small a fleet is from afar, it turns along with the planets around it.
    expect(turnsAt('fleet', 0.5)).toBe(turnsAt('system', 1.1));
  });

  it('has its picture asked for before that', () => {
    for (const [kind, size] of [...PLACES, ...FLEETS]) {
      const height = turnsAt(kind, size);
      expect(soonReal(kind, size, height * 1.09)).toBe(true);
    }
  });

  it('is once on the way in and once on the way out, however long someone lingers there', () => {
    const at = turnsAt('system', 1.1);
    const heights = [1.3, 1.05, 1.01, 0.99, 1.01, 1.05, 0.99, 1.08, 1.01, 1.12, 1.08, 1.01, 0.99];
    let real = false;
    const seen = heights.map((h) => (real = showsReal('system', 1.1, at * h, real)));
    expect(seen).toEqual([
      ...Array(3).fill(false),
      ...Array(6).fill(true),
      ...Array(3).fill(false),
      true,
    ]);
  });
});

describe('whose it is', () => {
  it('is as plain close by as from afar: a band of a few pixels, whatever the size', () => {
    for (let r = 9; r < 60; r++) {
      const band = (1 + BAND - insideBand(r, SCREEN)) * r;
      expect(band).toBeGreaterThanOrEqual(3.5 - 1e-9);
      expect(band).toBeLessThanOrEqual(7 + 1e-9);
    }
  });

  it('never leaves less than nothing for the planet, however far away it is', () => {
    // What is opened grows out of this. A size below zero made it vanish.
    for (const r of [0.2, 1, 2, 4]) expect(insideBand(r, SCREEN)).toBeGreaterThan(0);
  });
});

describe('fleets close by', () => {
  const marker = (kind: 'system' | 'fleet', id: string, x: number, z: number, size: number) =>
    ({ kind, id, x, z, size }) as Marker;
  const whole = () => 1;
  const NEAR = 40;

  it('are as large as planets, and from afar as small as someone made them', () => {
    expect(sizeAt('fleet', 0.5, 200)).toBe(0.5);
    expect(sizeAt('fleet', 0.5, NEAR)).toBeGreaterThanOrEqual(1.1);
    expect(sizeAt('fleet', 3, NEAR)).toBe(3);
    expect(sizeAt('system', 0.5, NEAR)).toBe(0.5);
  });

  it('lie beside their planet, on the side they are on, and beside each other', () => {
    const planet = marker('system', 'p', 0, 0, 1.8);
    const fleets = [marker('fleet', 'a', 0, 1, 0.5), marker('fleet', 'b', 0.4, 1.2, 0.5)];
    const berths = findBerths([planet, ...fleets]);
    const asides = new Map<string, { x: number; z: number }>();
    const spotOf = (id: string) => asides.get(id) ?? { x: 0, z: 0 };
    for (const berth of berths) asides.set(berth.fleet.id, placeAside(berth, NEAR, whole, spotOf));
    const spots = fleets.map((f) => ({ x: f.x + spotOf(f.id).x, z: f.z + spotOf(f.id).z }));
    const room = (1 + BAND) * (1.8 + sizeAt('fleet', 0.5, NEAR));
    expect(spots[0].z).toBeGreaterThan(1);
    expect(spots[0].x).toBeCloseTo(0);
    expect(Math.hypot(spots[0].x, spots[0].z)).toBeCloseTo(room, 1);
    expect(Math.hypot(spots[0].x - spots[1].x, spots[0].z - spots[1].z)).toBeGreaterThan(2);
  });

  it('stay where they are with nothing beside them, and from afar', () => {
    const alone = findBerths([marker('system', 'p', 40, 0, 1), marker('fleet', 'a', 0, 0, 0.5)]);
    expect(placeAside(alone[0], NEAR, whole)).toEqual({ x: 0, z: 0 });
    const close = findBerths([marker('system', 'p', 1, 0, 1), marker('fleet', 'a', 0, 0, 0.5)]);
    expect(placeAside(close[0], 200, whole)).toEqual({ x: 0, z: 0 });
  });

  it('are never far from where they are, even in the middle of a crowd', () => {
    const crowd = Array.from({ length: 30 }, (_, i) =>
      marker('system', `p${i}`, (i % 6) - 2.5, Math.floor(i / 6) - 2, 1.5),
    );
    const [berth] = findBerths([...crowd, marker('fleet', 'a', 0, 0, 0.5)]);
    const { x, z } = placeAside(berth, NEAR, whole);
    expect(Math.hypot(x, z)).toBeLessThan(3.3);
  });
});

describe('what a marker shows close by', () => {
  it('is a picture that is there, for every planet and every ship with a model', () => {
    expect(picturedPlanets).toHaveLength(8);
    for (const { id } of picturedPlanets) {
      const picture = planetPicture(planet(id));
      expect(picture.from).toBe('file');
      expect(existsSync(`public${picture.key}`), picture.key).toBe(true);
    }
    for (const { modelType, still } of shipCatalog) {
      const marker = still.replace('stills', 'markers');
      const picture = fleetPicture({ modelType });
      expect(picture).toMatchObject({ from: 'file', url: marker });
      expect(existsSync(`public${marker}`), marker).toBe(true);
    }
  });

  it('is its own design for a planet without a model', () => {
    const [{ appearance }] = PLANET_PRESETS;
    const custom = planetPicture(planet('custom-1', { appearance }));
    expect(custom).toMatchObject({ from: 'design', appearance });
    // One that was never designed has the looks that its close-up has.
    expect(planetPicture(planet('nowhere')).from).toBe('design');
    const other = { ...appearance, seed: appearance.seed + 1 };
    expect(planetPicture(planet('custom-1', { appearance: other })).key).not.toBe(custom.key);
  });

  it('leaves room for the rings of a planet', () => {
    const [{ appearance }] = PLANET_PRESETS;
    const reach = (rings: number, renderStyle = appearance.renderStyle) =>
      planetPicture(planet('p', { appearance: { ...appearance, rings, renderStyle } })).reach;
    expect(reach(0.6)).toBeGreaterThan(reach(0));
    expect(reach(0.6, 'holo')).toBe(reach(0));
  });

  it('is known to be a design wherever signs are all there is, as on phones', () => {
    const [system] = useGalaxyDataStore.getState().systems;
    const [{ appearance }] = PLANET_PRESETS;
    const looks = [undefined, appearance].map((look, i) => ({
      ...system,
      id: `s${i}`,
      planets: [planet('own', { appearance: look })],
    }));
    useGalaxyDataStore.setState({ systems: looks, fleets: [] });
    const { result } = renderHook(() => useMarkers(true));
    expect(result.current.map((marker) => marker.designed)).toEqual([false, true]);
  });

  it('is nothing for a system without planets', () => {
    const system = { ...useGalaxyDataStore.getState().systems[0], planets: [] };
    useGalaxyDataStore.setState({ systems: [system], fleets: [] });
    const { result } = renderHook(() => useMarkers(true));
    expect(result.current).toHaveLength(1);
    expect(result.current[0].picture).toBeNull();
  });
});

describe('the pictures', () => {
  const file = (key: string) => ({ from: 'file', key, url: key, reach: 1 }) as const;
  const close = vi.fn();
  let send: ReturnType<typeof vi.fn>;
  const held: Held[] = [];
  const hold = (picture: Parameters<typeof holdPicture>[0]) => {
    const entry = holdPicture(picture);
    held.push(entry);
    return entry;
  };
  const release = (entry: Held) => {
    held.splice(held.indexOf(entry), 1);
    releasePicture(entry);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    close.mockClear();
    send = vi.fn(async () => new Response('picture'));
    vi.stubGlobal('fetch', send);
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => ({ width: 1, height: 1, close })),
    );
  });
  afterEach(() => {
    clearSelection();
    while (held.length) release(held[0]);
    vi.runAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('are fetched once for everyone who shows the same', async () => {
    const [a, b] = [hold(file('/one.webp')), hold(file('/one.webp'))];
    expect(a).toBe(b);
    // Until it is here there is nothing to show, and the simple marker stays.
    expect(a.texture).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(a.texture).not.toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('are let go a while after the last one is done with them', async () => {
    const [a, b] = [hold(file('/two.webp')), hold(file('/two.webp'))];
    await vi.advanceTimersByTimeAsync(1);
    release(a);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(close).not.toHaveBeenCalled();
    release(b);
    await vi.advanceTimersByTimeAsync(2_000);
    // Whoever looks away for a moment finds it still there.
    const again = hold(file('/two.webp'));
    expect(again.texture).not.toBeNull();
    release(again);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(close).toHaveBeenCalledTimes(1);
    hold(file('/two.webp'));
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('are kept their full time after whoever used them last, however often that was', async () => {
    const first = hold(file('/again.webp'));
    await vi.advanceTimersByTimeAsync(1);
    release(first);
    await vi.advanceTimersByTimeAsync(9_000);
    release(hold(file('/again.webp')));
    // The marker is still fading out here, with the picture on it.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('stay for as long as something is open, for the way back', async () => {
    const entry = hold(file('/three.webp'));
    await vi.advanceTimersByTimeAsync(1);
    choose({ kind: 'fleet', id: 'f' }, true);
    release(entry);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(close).not.toHaveBeenCalled();
    clearSelection();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('that cannot be had leave the simple marker, and are asked for again another time', async () => {
    send.mockImplementation(async () => new Response('', { status: 404 }));
    const entry = hold(file('/gone.webp'));
    await vi.advanceTimersByTimeAsync(100);
    expect(entry.texture).toBeNull();
    const asked = send.mock.calls.length;
    release(entry);
    await vi.advanceTimersByTimeAsync(60_000);
    send.mockImplementation(async () => new Response('picture'));
    const again = hold(file('/gone.webp'));
    await vi.advanceTimersByTimeAsync(100);
    expect(send.mock.calls.length).toBeGreaterThan(asked);
    expect(again.texture).not.toBeNull();
  });

  it('that arrive when nobody wants them any more are not kept', async () => {
    let arrive: (answer: Response) => void = () => undefined;
    send.mockImplementation(() => new Promise<Response>((done) => (arrive = done)));
    const entry = hold(file('/late.webp'));
    release(entry);
    await vi.advanceTimersByTimeAsync(60_000);
    arrive(new Response('picture'));
    await vi.advanceTimersByTimeAsync(100);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('that did not come are asked for again while someone still waits for them', async () => {
    send.mockImplementation(async () => new Response('', { status: 503 }));
    const entry = hold(file('/later.webp'));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(entry.texture).toBeNull();
    send.mockImplementation(async () => new Response('picture'));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(entry.texture).not.toBeNull();
  });

  it('come small for a crowded map, and the large one does for both', async () => {
    const small = holdPicture(file('/both.webp'), 'small');
    const large = hold(file('/both.webp'));
    held.push(small);
    expect(large).not.toBe(small);
    await vi.advanceTimersByTimeAsync(1);
    const widths = vi.mocked(createImageBitmap).mock.calls.map((call) => {
      const [, options] = call as unknown as [Blob, ImageBitmapOptions];
      return options.resizeWidth;
    });
    expect(widths.sort()).toEqual([PICTURE_SIDES.small, PICTURE_SIDES.large].sort());
    held.push(holdPicture(file('/both.webp'), 'small'));
    expect(held[held.length - 1]).toBe(large);
  });

  it('of designs are taken for whoever can wait the least first', () => {
    const [{ appearance }] = PLANET_PRESETS;
    const [far, near] = ['far', 'near'].map((key) =>
      hold({ from: 'design', key, appearance, reach: 1.2 }),
    );
    far.patience = 40;
    near.patience = 2;
    expect(nextSitting()?.key).toBe('near');
    hangPicture('near', new THREE.Texture(), () => undefined);
    expect(nextSitting()?.key).toBe('far');
    hangPicture('far', new THREE.Texture(), () => undefined);
  });

  it('of designs that take longer do not keep the others waiting', () => {
    const [{ appearance }] = PLANET_PRESETS;
    const world = WORLD_PRESETS[0].appearance;
    const slow = hold({ from: 'design', key: 'slow', appearance: world, reach: 1.2 });
    const quick = hold({ from: 'design', key: 'quick', appearance, reach: 1.2 });
    slow.patience = 1;
    const simple = (sitting: Sitting) => !sitting.appearance.world;
    expect(nextSitting()?.key).toBe('slow');
    expect(nextSitting(simple)?.key).toBe('quick');
    // Nobody in sight needs that one yet, so it can wait until the map is still.
    expect(isNeeded(nextSitting(simple)!)).toBe(false);
    expect(isNeeded(nextSitting()!)).toBe(true);
    const sitting = nextSitting()!;
    expect(isWaiting(sitting)).toBe(true);
    for (const { key } of [slow, quick]) hangPicture(key, new THREE.Texture(), () => undefined);
    expect(isWaiting(sitting)).toBe(false);
  });

  it('of designs are taken only while they are wanted', async () => {
    const [{ appearance }] = PLANET_PRESETS;
    const design = (key: string) => ({ from: 'design', key, appearance, reach: 1.2 }) as const;
    const first = hold(design('a'));
    const second = hold(design('b'));
    release(second);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(nextSitting()?.key).toBe('a');
    const letGo = vi.fn();
    hangPicture('a', new THREE.Texture(), letGo);
    expect(first.texture).not.toBeNull();
    expect(nextSitting()).toBeNull();
    release(first);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(letGo).toHaveBeenCalledTimes(1);
  });

  it('of designs are all taken, and nobody loses their place by being called', () => {
    const [{ appearance }] = PLANET_PRESETS;
    const entries = ['c', 'd', 'e'].map((key) =>
      hold({ from: 'design', key, appearance, reach: 1.2 }),
    );
    for (const { key } of entries) {
      expect(nextSitting()?.key).toBe(key);
      // Called again before it was taken, it is still this one's turn.
      expect(nextSitting()?.key).toBe(key);
      hangPicture(key, new THREE.Texture(), () => undefined);
    }
    expect(entries.every((entry) => entry.texture)).toBe(true);
  });
});

describe('going from the map to a place and back', () => {
  afterEach(() => void vi.useRealTimers());

  it('goes on at the size it had a moment ago, and forgets it after that', () => {
    vi.useFakeTimers();
    noteMarker('here', 3, { x: 1, z: 2 });
    noteCloseUp('there', 5);
    expect(markerBefore('here')).toMatchObject({ size: 3, aside: { x: 1, z: 2 } });
    expect(markerBefore('there')).toBeNull();
    expect(closeUpBefore('there')).toBe(5);
    expect(closeUpBefore('here')).toBeNull();
    vi.advanceTimersByTime(1000);
    expect(markerBefore('here')).toBeNull();
    expect(closeUpBefore('there')).toBeNull();
  });

  it('does not grow or shrink for whoever asked for less motion', () => {
    const media = vi
      .spyOn(window, 'matchMedia')
      .mockImplementation((query) => ({ matches: /reduce/.test(query) }) as MediaQueryList);
    noteMarker('here', 3);
    noteCloseUp('here', 5);
    expect(markerBefore('here')).toBeNull();
    expect(closeUpBefore('here')).toBeNull();
    media.mockRestore();
  });
});

describe('the shapes', () => {
  const extent = (shape: THREE.BufferGeometry) => {
    shape.computeBoundingBox();
    return shape.boundingBox!.getSize(new THREE.Vector3());
  };

  it('keep an even edge around the arrow', () => {
    const arrow = extent(chevron);
    const [band, backing] = [base.fleet.band, base.fleet.backing].map(extent);
    for (const [inner, outer] of [
      [arrow, band],
      [band, backing],
    ]) {
      const [x, y] = [outer.x - inner.x, outer.y - inner.y];
      expect(x).toBeGreaterThan(0.1);
      expect(x).toBeCloseTo(y, 1);
    }
  });
});

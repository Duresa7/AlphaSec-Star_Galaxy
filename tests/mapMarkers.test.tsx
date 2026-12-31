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
import { DISTANCE_LIMITS } from '../src/components/three/cameraRig';
import { homePose, mapView, paintedRadius } from '../src/components/map/scene/mapView';
import {
  drawnRadius,
  fleetPicture,
  picturedPlanets,
  planetPicture,
  showsReal,
} from '../src/components/map/scene/markerPictures';
import { useMarkers } from '../src/components/map/scene/markers';
import { base, chevron } from '../src/components/map/scene/markerShapes';
import {
  hangPicture,
  holdPicture,
  leaveStudio,
  nextSitting,
  releasePicture,
  type Held,
} from '../src/components/map/scene/pictureStore';
import { PLANET_PRESETS } from '../src/config/planetPresets';
import {
  TOPDOWN_MARKER_MAX_SIZE,
  TOPDOWN_MARKER_MIN_SIZE,
} from '../src/config/topDownMarkerConfig';
import { shipCatalog } from '../src/data/shipCatalog';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';
import type { FleetShipEntry, Planet } from '../src/types';

const SIZES = [TOPDOWN_MARKER_MIN_SIZE, 1.2, 1.8, 2.2, 3, 3.5, TOPDOWN_MARKER_MAX_SIZE];
const SCREEN = 900;
const planet = (id: string, more: Partial<Planet> = {}) =>
  ({ id, name: id, type: 'desert', faction: 'neutral', ...more }) as Planet;
const ship = (shipClass: string, quantity: number, modelType: FleetShipEntry['modelType'] = null) =>
  ({ catalogId: shipClass, name: shipClass, shipClass, modelType, quantity }) as FleetShipEntry;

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
  it('is not while the whole galaxy is in sight', () => {
    Object.assign(mapView, { width: 1440, height: SCREEN });
    expect(showsReal(homePose().distance, true)).toBe(false);
  });

  it('is well before the map is at its closest', () => {
    expect(showsReal(DISTANCE_LIMITS.topdown.min * 3, false)).toBe(true);
  });

  it('is once on the way in and once on the way out, however long someone lingers there', () => {
    const heights = [188, 130, 126, 124, 126, 130, 124, 135, 126, 140, 135, 126, 124];
    let real = false;
    const seen = heights.map((height) => (real = showsReal(height, real)));
    expect(seen).toEqual([
      ...Array(3).fill(false),
      ...Array(6).fill(true),
      false,
      false,
      false,
      true,
    ]);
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
      const picture = fleetPicture({ modelType, composition: [ship('Cruiser', 3, modelType)] });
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

  it('is the sign of its class when no ship of a fleet has a model', () => {
    const composition = [ship('Transport', 1), ship('Fighter Wing', 40)];
    expect(fleetPicture({ modelType: 'republic', composition })).toMatchObject({
      from: 'sign',
      shipClass: 'Fighter Wing',
    });
    // Its lead ship is known here, although most of it is not.
    const led = [...composition, ship('Destroyer', 2, 'terminus')];
    expect(fleetPicture({ modelType: 'terminus', composition: led }).from).toBe('file');
    // An older fleet has a model and no list.
    expect(fleetPicture({ modelType: 'sith', composition: undefined }).from).toBe('file');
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

  it('of designs are taken one at a time, and only while they are wanted', async () => {
    const [{ appearance }] = PLANET_PRESETS;
    const design = (key: string) => ({ from: 'design', key, appearance, reach: 1.2 }) as const;
    const first = hold(design('a'));
    const second = hold(design('b'));
    release(second);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(nextSitting()?.key).toBe('a');
    expect(nextSitting()).toBeNull();
    const letGo = vi.fn();
    hangPicture('a', new THREE.Texture(), letGo);
    expect(first.texture).not.toBeNull();
    release(first);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(letGo).toHaveBeenCalledTimes(1);
  });

  it('of designs are all taken, also when the next is asked for before one is done', () => {
    const [{ appearance }] = PLANET_PRESETS;
    const entries = ['c', 'd', 'e'].map((key) =>
      hold({ from: 'design', key, appearance, reach: 1.2 }),
    );
    for (const { key } of entries) {
      expect(nextSitting()?.key).toBe(key);
      // Nobody else is called in, or this one would never get its picture.
      expect(nextSitting()).toBeNull();
      hangPicture(key, new THREE.Texture(), () => undefined);
    }
    expect(entries.every((entry) => entry.texture)).toBe(true);
  });

  it('of a design that was being taken when the map closed is taken the next time', () => {
    const [{ appearance }] = PLANET_PRESETS;
    hold({ from: 'design', key: 'f', appearance, reach: 1.2 });
    expect(nextSitting()?.key).toBe('f');
    leaveStudio();
    expect(nextSitting()?.key).toBe('f');
    leaveStudio();
  });
});

describe('going from the map to a place and back', () => {
  afterEach(() => void vi.useRealTimers());

  it('goes on at the size it had a moment ago, and forgets it after that', () => {
    vi.useFakeTimers();
    noteMarker('here', 3);
    noteCloseUp('there', 5);
    expect(markerBefore('here')).toBe(3);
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
    const [floor, line, plate] = ['floor', 'line', 'plate'].map((part) =>
      extent(base.fleet[part as keyof typeof base.fleet]),
    );
    for (const [inner, outer] of [
      [arrow, floor],
      [floor, line],
      [line, plate],
    ]) {
      const [x, y] = [outer.x - inner.x, outer.y - inner.y];
      expect(x).toBeGreaterThan(0.1);
      expect(x).toBeCloseTo(y, 1);
    }
  });
});

import { fireEvent, render, screen } from '@testing-library/react';
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: null, supabaseConfigured: false }));

import { choiceOf, isMajor, standingOf } from '../src/config/majorPlaces';
import { MajorPlaceSwitch } from '../src/components/map/core/editors';
import { changeSummary } from '../src/components/map/core/saving';
import type { Resolved } from '../src/components/map/core/selection';
import {
  homePose,
  galaxyDistance,
  mapView,
  wholeGalaxy,
} from '../src/components/map/scene/mapView';
import type { Marker } from '../src/components/map/scene/markers';
import { comesFirst, farOut, hasRoom, rankNames } from '../src/components/map/scene/names';
import { createCameraRig, DEFAULT_MAP_POSE } from '../src/components/three/cameraRig';
import { dbToSystem, type DbSystem } from '../src/data/supabaseStorage';
import { useGalaxyDataStore } from '../src/store/galaxyDataStore';

const marker = (id: string, x: number, z: number, more: Partial<Marker> = {}) =>
  ({ id, name: id, kind: 'system', x, z, weight: 1, standing: 0, ...more }) as Marker;

const row = (name: string, major?: unknown): DbSystem => ({
  id: name,
  name,
  position_x: 1,
  position_y: 0,
  position_z: 1,
  custom_color: null,
  marker_size: null,
  created_by: null,
  updated_at: '2026-12-31T00:00:00Z',
  planets: [
    {
      id: `${name}-prime`,
      name,
      type: 'desert',
      radius: 1,
      faction: 'neutral',
      description: '',
      ...(major === undefined ? {} : { major }),
    },
  ],
});

describe('a major place', () => {
  it('is a world of the story, unless an admin says otherwise', () => {
    expect(isMajor({ name: ' coruscant ' })).toBe(true);
    expect(isMajor({ name: 'Coruscant', major: false })).toBe(false);
    expect(isMajor({ name: 'Paratis' })).toBe(false);
    expect(isMajor({ name: 'Paratis', major: true })).toBe(true);
  });

  it('leaves nothing behind when a choice is taken back', () => {
    expect(choiceOf({ name: 'Paratis' }, true)).toBe(true);
    expect(choiceOf({ name: 'Paratis' }, false)).toBeNull();
    expect(choiceOf({ name: 'Coruscant' }, false)).toBe(false);
    expect(choiceOf({ name: 'Coruscant' }, true)).toBeNull();
  });

  it('comes before one that an admin added, which comes before all others', () => {
    const standing = (name: string, major?: boolean) => standingOf(dbToSystem(row(name, major)));
    expect(standing('Coruscant')).toBeGreaterThan(standing('Makeb'));
    expect(standing('Makeb')).toBeGreaterThan(standing('Paratis', true));
    expect(standing('Paratis', true)).toBeGreaterThan(standing('Paratis'));
    expect(standing('Coruscant', false)).toBe(0);
    expect(comesFirst(marker('a', 0, 0, { standing: standing('Hoth') }))).toBe(true);
    expect(comesFirst(marker('a', 0, 0, { standing: standing('Voss') }))).toBe(false);
  });

  it('is read from what is saved, which can be anything', () => {
    expect(dbToSystem(row('a', true)).planets[0].major).toBe(true);
    for (const odd of ['yes', 1, null, {}]) {
      expect(dbToSystem(row('a', odd)).planets[0].major).toBeUndefined();
    }
  });
});

describe('the switch for a major place', () => {
  beforeEach(() => {
    useGalaxyDataStore.getState().discardAllChanges?.();
    useGalaxyDataStore.setState({ pendingChanges: [] });
  });
  const place = (): Resolved => {
    const system = useGalaxyDataStore.getState().systems.find((s) => s.planets.length === 1)!;
    return { kind: 'planet', planet: system.planets[0], system } as Resolved;
  };

  it('is a change that waits for Save, and none once it is taken back', () => {
    const now = () =>
      isMajor(useGalaxyDataStore.getState().systems.find((s) => s.id === id)!.planets[0]);
    const before = place();
    const id = (before as { system: { id: string } }).system.id;
    const was = now();
    const view = render(<MajorPlaceSwitch resolved={before} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Major place' }));
    expect(now()).toBe(!was);
    expect(useGalaxyDataStore.getState().pendingChanges.map(changeSummary)).toEqual([
      'major place',
    ]);
    view.rerender(<MajorPlaceSwitch resolved={place()} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Major place' }));
    expect(now()).toBe(was);
    expect(useGalaxyDataStore.getState().pendingChanges).toEqual([]);
  });

  it('is not there for a fleet', () => {
    render(<MajorPlaceSwitch resolved={{ kind: 'fleet' } as Resolved} />);
    expect(screen.queryByRole('switch')).toBeNull();
  });
});

describe('names with the whole galaxy in view', () => {
  const crowd = [
    marker('big', 0, 0, { standing: 5 }),
    marker('beside', 2, 0),
    marker('group1', 300, 0),
    marker('group2', 303, 0),
    marker('alone', -300, 0),
    marker('fleet', 1, 1, { kind: 'fleet' }),
  ];
  const named = (far: number) => {
    const { ordered, room } = rankNames(crowd);
    return ordered.filter((m) => hasRoom(room.get(m.id)!, far, 0.3, false)).map((m) => m.id);
  };

  it('are those of major places, of places that stand alone and of one in a group', () => {
    expect(named(1)).toEqual(['big', 'alone', 'group1']);
  });

  it('are all of them further in', () => {
    expect(named(0)).toHaveLength(crowd.length);
    expect(farOut(40, 200)).toBe(0);
    expect(farOut(200, 200)).toBe(1);
    expect(farOut(130, 200)).toBeGreaterThan(0);
  });

  it('stay a little longer than they take to come', () => {
    expect(hasRoom(35, 1, 0.3, false)).toBe(false);
    expect(hasRoom(35, 1, 0.3, true)).toBe(true);
  });
});

describe('where Classic opens', () => {
  it('is above the middle, with the whole galaxy still within reach', () => {
    Object.assign(mapView, { width: 1440, height: 900, opensClose: false });
    const far = [-300, 300].map((x, i) => ({
      ...dbToSystem(row(String(i))),
      position: new THREE.Vector3(x, 0, 0),
    }));
    useGalaxyDataStore.setState({ systems: far, fleets: [] });
    expect(homePose()).toEqual(wholeGalaxy());
    mapView.opensClose = true;
    expect(homePose()).toEqual(DEFAULT_MAP_POSE);
    const rig = createCameraRig(
      () => true,
      homePose,
      () => wholeGalaxy().distance,
    );
    rig.startOver();
    expect(rig.pose().distance).toBeCloseTo(DEFAULT_MAP_POSE.distance);
    expect(rig.limits().maxDistance).toBeGreaterThan(250);
    expect(galaxyDistance()).toBeCloseTo(wholeGalaxy().distance);
    mapView.opensClose = false;
  });
});

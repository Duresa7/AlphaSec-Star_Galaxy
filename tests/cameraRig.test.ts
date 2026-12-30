import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  createCameraRig,
  DISTANCE_LIMITS,
  type CameraPose,
  type CameraRig,
  type CameraView,
} from '../src/components/three/cameraRig';
import { selectCameraPlace } from '../src/components/three/cameraPlace';
import type { Fleet, StarSystem } from '../src/types';

const MAP: CameraView = { mode: 'topdown', placeId: null, position: null };
const planet = (placeId: string, x: number, z: number): CameraView => ({
  mode: 'system',
  placeId,
  position: { x, y: 0, z },
});
const CORELLIA = planet('corellia', 15, 0);
const HOTH = planet('hoth', -60, 40);

function onMap(prefersReducedMotion?: () => boolean): CameraRig {
  const rig = createCameraRig(prefersReducedMotion);
  rig.show(MAP);
  return rig;
}

function run(rig: CameraRig, seconds: number, fps = 60) {
  const frames = Math.round(seconds * fps);
  for (let i = 0; i < frames; i++) rig.step(1 / fps);
}

function eye({ target, distance, polar, azimuth }: CameraPose) {
  return new THREE.Vector3()
    .setFromSphericalCoords(distance, polar, azimuth)
    .add(new THREE.Vector3(target.x, target.y, target.z));
}

const gap = (a: CameraPose, b: CameraPose) => eye(a).distanceTo(eye(b));

/** Puts the camera somewhere on the map, the way panning and zooming would. */
function browseTo(rig: CameraRig, x: number, z: number, distance: number): CameraPose {
  rig.sync({ ...rig.pose(), target: { x, y: 0, z }, distance });
  return rig.pose();
}

describe('camera moves', () => {
  it('looks the same at 30, 60 and 144 frames per second', () => {
    const poses = [30, 60, 144].map((fps) => {
      const rig = onMap();
      rig.show(CORELLIA);
      run(rig, 0.5, fps);
      return rig.pose();
    });
    expect(gap(poses[0], poses[1])).toBeLessThan(1e-6);
    expect(gap(poses[2], poses[1])).toBeLessThan(1e-6);
    expect(gap(poses[1], onMap().pose())).toBeGreaterThan(5);
  });

  it('arrives at the place without a jump at the end', () => {
    const rig = onMap();
    rig.show(CORELLIA);
    let last = rig.pose();
    let finalStep = Infinity;
    let frames = 0;
    while (rig.isMoving() && frames < 600) {
      rig.step(1 / 60);
      finalStep = gap(rig.pose(), last);
      last = rig.pose();
      frames++;
    }
    expect(rig.isMoving()).toBe(false);
    expect(finalStep).toBeLessThan(0.02);
    expect(eye(rig.pose()).distanceTo(new THREE.Vector3(25, 10, 20))).toBeLessThan(1e-6);
  });

  it('pauses rather than skips ahead when a frame stalls', () => {
    const rig = onMap();
    rig.show(CORELLIA);
    const start = rig.pose();
    rig.step(2);
    const travelled = gap(rig.pose(), start);
    run(rig, 5);
    expect(travelled).toBeLessThan(gap(rig.pose(), start) * 0.1);
  });

  it('does not limit distance or angle until the move is over', () => {
    const rig = onMap();
    browseTo(rig, 0, 0, 240);
    rig.show(CORELLIA);
    run(rig, 0.1);
    expect(rig.pose().distance).toBeGreaterThan(DISTANCE_LIMITS.system.max);
    expect(rig.limits().maxDistance).toBe(Infinity);
    run(rig, 5);
    expect(rig.limits().maxDistance).toBe(DISTANCE_LIMITS.system.max);
  });

  it('jumps straight there with reduced motion', () => {
    const rig = onMap(() => true);
    rig.show(CORELLIA);
    expect(rig.isMoving()).toBe(false);
    expect(rig.pose().target).toEqual({ x: 15, y: 0, z: 0 });
    rig.show(MAP);
    expect(rig.isMoving()).toBe(false);
    expect(rig.pose().target).toEqual({ x: 0, y: 0, z: 0 });
  });
});

describe('taking over mid-move', () => {
  it('stops where the camera is and stays there', () => {
    const rig = onMap();
    rig.show(CORELLIA);
    run(rig, 0.3);
    const before = rig.pose();
    rig.takeOver();
    expect(rig.isMoving()).toBe(false);
    expect(gap(rig.pose(), before)).toBe(0);
    run(rig, 2);
    expect(gap(rig.pose(), before)).toBe(0);
  });

  it('widens the limits to fit the camera, then closes them behind the user', () => {
    const rig = onMap();
    browseTo(rig, 0, 0, 240);
    rig.show(CORELLIA);
    run(rig, 0.05);
    rig.takeOver();
    const { distance } = rig.pose();
    expect(distance).toBeGreaterThan(DISTANCE_LIMITS.system.max);
    expect(rig.limits().maxDistance).toBeCloseTo(distance);

    rig.sync({ ...rig.pose(), distance: 100 });
    expect(rig.limits().maxDistance).toBeCloseTo(100);
    rig.sync({ ...rig.pose(), distance: 50 });
    expect(rig.limits().maxDistance).toBe(DISTANCE_LIMITS.system.max);
  });

  it('keeps the user in control of the map while it finishes levelling out', () => {
    const rig = onMap();
    rig.show(CORELLIA);
    run(rig, 5);
    rig.sync({ ...rig.pose(), target: { x: 15, y: 8, z: 0 } });
    rig.show(MAP);
    run(rig, 0.1);
    rig.takeOver();
    expect(rig.pose().polar).toBeGreaterThan(0.1);

    let last = rig.pose();
    for (let i = 0; i < 120; i++) {
      rig.sync({ ...rig.pose(), target: { ...rig.pose().target, x: 33 }, distance: 44 });
      rig.step(1 / 60);
      expect(Math.abs(rig.pose().polar - last.polar)).toBeLessThan(0.2);
      last = rig.pose();
    }
    const { target, distance, polar, azimuth } = rig.pose();
    expect(target).toEqual({ x: 33, y: 0, z: 0 });
    expect(distance).toBeCloseTo(44);
    expect(polar).toBeLessThan(0.002);
    expect(azimuth).toBe(0);
  });

  it('lets a zoom button interrupt a move, starting from the current distance', () => {
    const rig = onMap();
    rig.show(CORELLIA);
    run(rig, 5);
    rig.show(MAP);
    run(rig, 0.1);
    const before = rig.pose();
    rig.zoomBy(1);
    expect(gap(rig.pose(), before)).toBe(0);
    run(rig, 5);
    expect(rig.pose().distance).toBeCloseTo(before.distance * 1.15);
    expect(rig.pose().target.x).toBeCloseTo(before.target.x);
  });

  it('adds up quick zoom presses and stops at the limit', () => {
    const rig = onMap();
    rig.zoomBy(-1);
    run(rig, 0.05);
    rig.zoomBy(-1);
    run(rig, 5);
    expect(rig.pose().distance).toBeCloseTo(70 * 0.85 * 0.85);
    for (let i = 0; i < 30; i++) rig.zoomBy(-1);
    run(rig, 5);
    expect(rig.pose().distance).toBeCloseTo(DISTANCE_LIMITS.topdown.min);
  });
});

describe('choosing another place mid-move', () => {
  it('redirects without a change of position or a jolt in speed', () => {
    const rig = onMap();
    rig.show(CORELLIA);
    const steps: number[] = [];
    const advance = () => {
      const before = rig.pose();
      rig.step(1 / 240);
      steps.push(gap(rig.pose(), before));
    };
    for (let i = 0; i < 60; i++) advance();
    const before = rig.pose();
    rig.show(HOTH);
    expect(gap(rig.pose(), before)).toBe(0);
    advance();
    expect(Math.abs(steps[60] - steps[59])).toBeLessThan(steps[59] * 0.25);
    run(rig, 5);
    expect(rig.pose().target).toEqual({ x: -60, y: 0, z: 40 });
  });

  it('turns the short way round to a new angle', () => {
    const rig = onMap();
    rig.show(CORELLIA);
    run(rig, 5);
    rig.sync({ ...rig.pose(), azimuth: 3 });
    rig.show(HOTH);
    const start = rig.pose().azimuth;
    run(rig, 5);
    expect(Math.abs(rig.pose().azimuth - start)).toBeLessThan(Math.PI);
  });
});

describe('going back to the galaxy map', () => {
  it('returns to the earlier place and zoom', () => {
    const rig = onMap();
    const earlier = browseTo(rig, -42, 17, 133);
    rig.show(CORELLIA);
    run(rig, 5);
    rig.show(MAP);
    run(rig, 5);
    expect(gap(rig.pose(), earlier)).toBeLessThan(1e-6);
  });

  it('remembers the map through several places and an interrupted return', () => {
    const rig = onMap();
    const earlier = browseTo(rig, -42, 17, 133);
    rig.show(CORELLIA);
    run(rig, 0.2);
    rig.show(HOTH);
    run(rig, 5);
    rig.show(MAP);
    run(rig, 0.1);
    rig.show(CORELLIA);
    run(rig, 5);
    rig.show(MAP);
    run(rig, 5);
    expect(gap(rig.pose(), earlier)).toBeLessThan(1e-6);
  });

  it('is quicker than the way in', () => {
    const secondsToSettle = (rig: CameraRig) => {
      let frames = 0;
      while (rig.isMoving() && frames < 600) {
        rig.step(1 / 60);
        frames++;
      }
      return frames / 60;
    };
    const rig = onMap();
    rig.show(CORELLIA);
    const wayIn = secondsToSettle(rig);
    rig.show(MAP);
    expect(secondsToSettle(rig)).toBeLessThan(wayIn * 0.7);
  });

  it('still resets to the default view, even mid-move', () => {
    const rig = onMap();
    browseTo(rig, -42, 17, 133);
    rig.show(CORELLIA);
    run(rig, 5);
    rig.show(MAP);
    run(rig, 0.1);
    rig.reset();
    run(rig, 5);
    expect(rig.pose()).toMatchObject({ target: { x: 0, y: 0, z: 0 } });
    expect(rig.pose().distance).toBeCloseTo(70);
  });
});

describe('edits to map data', () => {
  const system = (id: string, x: number, extra: Partial<StarSystem> = {}) =>
    ({
      id,
      name: id,
      position: new THREE.Vector3(x, 0, 0),
      planets: [{ id: `${id}-1` }, { id: `${id}-2` }],
      ...extra,
    }) as StarSystem;
  const fleet = { id: 'fleet', position: new THREE.Vector3(5, 0, 5) } as Fleet;
  const open = {
    viewMode: 'system' as const,
    selectedSystemId: 'a',
    selectedPlanetId: null,
    selectedFleetId: null,
  };
  const viewOf = (systems: StarSystem[], selection = open): CameraView => {
    const { placeId, ...position } = selectCameraPlace({ systems, fleets: [fleet] }, selection);
    return { mode: selection.viewMode, placeId, position: placeId === null ? null : position };
  };

  it('leaves the camera alone when the open place has not moved', () => {
    const rig = onMap();
    rig.show(viewOf([system('a', 10), system('b', 20)]));
    run(rig, 5);
    rig.sync({ ...rig.pose(), distance: 9, azimuth: 1.2 });
    const before = rig.pose();

    rig.show(viewOf([system('a', 10, { description: 'edited' }), system('b', 99), system('c', 1)]));
    expect(rig.isMoving()).toBe(false);
    expect(rig.pose()).toEqual(before);
  });

  it('does not restart a move that is under way', () => {
    const edited = onMap();
    const untouched = onMap();
    for (const rig of [edited, untouched]) {
      rig.show(viewOf([system('a', 10)]));
      run(rig, 0.3);
    }
    edited.show(viewOf([system('a', 10), system('b', 3)]));
    run(edited, 0.3);
    run(untouched, 0.3);
    expect(edited.pose()).toEqual(untouched.pose());
  });

  it('does not treat selecting the planet already on show as another place', () => {
    const systems = [system('a', 10)];
    const shown = selectCameraPlace({ systems, fleets: [] }, open);
    const pick = (selectedPlanetId: string) =>
      selectCameraPlace({ systems, fleets: [] }, { ...open, selectedPlanetId });
    expect(pick('a-1')).toEqual(shown);
    expect(pick('a-2').placeId).not.toBe(shown.placeId);
  });

  it('follows the open place when it moves, keeping the angle and zoom', () => {
    const rig = onMap();
    rig.show(viewOf([system('a', 10)]));
    run(rig, 5);
    rig.sync({ ...rig.pose(), distance: 9, azimuth: 1.2 });
    rig.show(viewOf([system('a', 40)]));
    expect(rig.pose().target.x).toBeCloseTo(40);
    expect(rig.pose().distance).toBeCloseTo(9);
    expect(rig.pose().azimuth).toBeCloseTo(1.2);
  });

  it('waits for a place that has not loaded yet', () => {
    const rig = onMap();
    const before = rig.pose();
    rig.show(viewOf([]));
    expect(rig.isMoving()).toBe(false);
    expect(rig.pose()).toEqual(before);
    rig.show(viewOf([system('a', 10)]));
    expect(rig.isMoving()).toBe(true);
  });
});

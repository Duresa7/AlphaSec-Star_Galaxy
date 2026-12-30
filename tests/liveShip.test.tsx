import { act, render, screen } from '@testing-library/react';
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, followPageTime } from '@/components/three/liveShip/clock';
import { createLiveShip, type LiveShip as Live } from '@/components/three/liveShip/createLiveShip';
import { LiveShip } from '@/components/three/liveShip/LiveShip';
import { LOOKS } from '@/components/three/liveShip/looks';
import stats from '@/prototypes/ships/models/stats.json';

const load = vi.hoisted(() => ({ gltf: vi.fn(), frames: new Set<() => void>() }));
vi.mock('@react-three/drei', () => ({ useGLTF: load.gltf }));
vi.mock('@react-three/fiber', async () => {
  const { useEffect } = await import('react');
  return {
    useThree: () => () => {},
    useFrame: (step: () => void) =>
      useEffect(() => {
        load.frames.add(step);
        return () => void load.frames.delete(step);
      }),
  };
});

/** The smallest scene with every part and point the build scripts export. */
function model(name = 'sith_dreadnought') {
  const scene = new THREE.Group();
  const ship = new THREE.Group();
  ship.name = name;
  ship.userData = { scheme: 'sith', bay: [0.6, 0.8, 1] };
  scene.add(ship);
  for (const part of ['hull', 'plates', 'windows', 'engine_glow', 'exhaust']) {
    const geometry = new THREE.PlaneGeometry();
    geometry.setAttribute('uv1', geometry.getAttribute('uv').clone());
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ name: part }));
    ship.add(mesh);
  }
  const engine = new THREE.Object3D();
  engine.userData = {
    kind: 'engine',
    radius: 0.05,
    depth: 0.02,
    core: [0, 0],
    rounding: 1,
    hole: 0,
    power: 1,
  };
  const lamp = new THREE.Object3D();
  lamp.userData = { kind: 'light', type: 'nav', size: 0.002 };
  ship.add(engine, lamp);
  return scene;
}
const part = (ship: Live, name: string) => ship.object.getObjectByName(name) as THREE.Mesh;
const timeOf = (ship: Live) =>
  (part(ship, 'live_lamps').material as THREE.ShaderMaterial).uniforms.uTime.value as number;

describe('many ships of one class', () => {
  it('share the loaded geometry but keep their own materials', () => {
    const scene = model();
    const fleet = Array.from({ length: 30 }, (_, i) => createLiveShip(scene, 'light', i * 7));
    for (const name of ['hull', 'plates', 'windows']) {
      expect(new Set(fleet.map((ship) => part(ship, name).geometry)).size).toBe(1);
      expect(new Set(fleet.map((ship) => part(ship, name).material)).size).toBe(30);
      expect(part(fleet[29], name).geometry.getAttribute('aGlow')).toBeDefined();
    }
  });

  it('each live in their own moment', () => {
    const scene = model();
    const fleet = [0, 61.8, 123.6].map((moment) => createLiveShip(scene, 'light', moment));
    for (const ship of fleet) ship.update();
    expect(new Set(fleet.map(timeOf)).size).toBe(3);
  });

  it('switch their effects one by one', () => {
    const scene = model();
    const [a, b] = [createLiveShip(scene, 'light'), createLiveShip(scene, 'light')];
    a.setEffects(false);
    expect(part(a, 'live_lamps').visible).toBe(false);
    expect(part(a, 'exhaust').visible).toBe(true);
    expect(part(b, 'live_lamps').visible).toBe(true);
    expect(part(b, 'exhaust').visible).toBe(false);
  });

  it('leave the shared file alone when one of them goes', () => {
    const scene = model();
    const [a, b] = [createLiveShip(scene, 'light'), createLiveShip(scene, 'light')];
    const freed = vi.fn();
    for (const ship of [a, b])
      for (const name of ['hull', 'live_lamps'])
        (part(ship, name).material as THREE.Material).addEventListener('dispose', () =>
          freed(ship === a ? 'a' : 'b', name),
        );
    part(b, 'hull').geometry.addEventListener('dispose', () => freed('shared geometry'));
    a.dispose();
    expect(freed.mock.calls).toEqual([
      ['a', 'hull'],
      ['a', 'live_lamps'],
    ]);
  });
});

describe('the shared clock', () => {
  const at = (ms: number, reducedMotion: boolean, ships = 40) => {
    Object.defineProperty(document, 'timeline', {
      configurable: true,
      value: { currentTime: ms },
    });
    for (let i = 0; i < ships; i++) followPageTime(reducedMotion);
    return clock.time;
  };

  it('moves once a frame, however many ships ask', () => {
    const start = at(100_000, false);
    expect(at(100_016, false)).toBeCloseTo(start + 0.016);
  });

  it('does not jump after a hidden tab, and stands still for reduced motion', () => {
    const start = at(200_000, false);
    expect(at(260_000, false)).toBeCloseTo(start + 0.1);
    expect(at(260_016, true)).toBeCloseTo(start + 0.1);
    expect(clock.motion.value).toBe(0);
    at(260_032, false);
    expect(clock.motion.value).toBe(1);
  });
});

it('has a look for every ship that was built', () => {
  const built = new Set(Object.keys(stats).map((key) => key.split('/')[1]));
  expect(Object.keys(LOOKS).sort()).toEqual([...built].sort());
});

describe('LiveShip', () => {
  const files = new Map<string, Promise<void> | Error | THREE.Group>();
  beforeEach(() => {
    files.clear();
    load.gltf.mockImplementation((url: string) => {
      const file = files.get(url);
      if (file instanceof THREE.Group) return { scene: file };
      throw file;
    });
    // React reports the unknown <primitive> element and every caught load error.
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  const ships = () => document.querySelectorAll('primitive').length;

  it('shows the fallback while the file loads, then the ship', async () => {
    let arrive = () => {};
    files.set('a.glb', new Promise<void>((done) => (arrive = done)));
    render(<LiveShip model="a.glb" fallback={<i>waiting</i>} />);
    expect(screen.getByText('waiting')).toBeTruthy();
    expect(ships()).toBe(0);
    await act(async () => {
      files.set('a.glb', model());
      arrive();
    });
    expect(screen.queryByText('waiting')).toBeNull();
    expect(ships()).toBe(1);
  });

  it('keeps the fallback and says so once when a file fails, without touching other ships', () => {
    files.set('good.glb', model());
    files.set('bad.glb', new Error('404'));
    const onError = vi.fn();
    const fleet = (bad: string) => (
      <>
        <LiveShip model="good.glb" />
        <LiveShip model={bad} fallback={<i>stand-in</i>} onError={onError} />
        <LiveShip model="good.glb" />
      </>
    );
    const { rerender } = render(fleet('bad.glb'));
    expect(screen.getByText('stand-in')).toBeTruthy();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(ships()).toBe(2);
    rerender(fleet('good.glb'));
    expect(screen.queryByText('stand-in')).toBeNull();
    expect(ships()).toBe(3);
  });

  it('loads only the version it is asked for, and stops drawing when it goes', () => {
    files.set('light.glb', model());
    const { unmount } = render(
      <LiveShip model={{ light: 'light.glb', full: 'full.glb' }} version="light" />,
    );
    expect(load.gltf.mock.calls.map(([url]) => url as string)).not.toContain('full.glb');
    expect(load.frames.size).toBe(1);
    unmount();
    expect(load.frames.size).toBe(0);
  });
});

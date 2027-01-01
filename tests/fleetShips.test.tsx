import { act, fireEvent, render, screen } from '@testing-library/react';
import { existsSync, statSync } from 'node:fs';
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

const three = vi.hoisted(() => ({
  gltf: vi.fn(),
  clear: vi.fn(),
  preload: vi.fn(),
  still: false,
  initTexture: vi.fn(),
  frames: new Set<() => void>(),
}));
vi.mock('@react-three/drei', () => ({
  useGLTF: Object.assign(three.gltf, { clear: three.clear, preload: three.preload }),
}));
vi.mock('framer-motion', () => ({ useReducedMotion: () => three.still }));
vi.mock('../src/components/map/scene/Backdrop', () => ({ Lights: () => null }));
vi.mock('@react-three/fiber', async () => {
  const { useEffect } = await import('react');
  const gl = { initTexture: three.initTexture, domElement: document.createElement('canvas') };
  return {
    Canvas: ({ children, frameloop }: { children: ReactNode; frameloop: string }) => (
      <section data-testid="canvas" data-frameloop={frameloop}>
        {children}
      </section>
    ),
    useThree: (pick: (state: object) => unknown) => pick({ gl, invalidate: () => {} }),
    useFrame: (step: () => void) =>
      useEffect(() => {
        three.frames.add(step);
        return () => void three.frames.delete(step);
      }),
  };
});
/** Says which file a ship was drawn from, instead of drawing it. */
vi.mock('@/components/three/liveShip/LiveShip', () => ({
  LiveShip: ({ model, version }: { model: Record<string, string>; version: string }) => (
    <b data-testid="ship">{model[version].replace('/models/fleet/v1/', '')}</b>
  ),
}));

import {
  LivePreviews,
  PreviewCanvas,
  ShipPreview,
} from '../src/components/map/builders/ShipPreview';
import { LOOKS } from '../src/components/three/liveShip/looks';
import { Formation } from '../src/components/three/models';
import { shipCatalog } from '../src/data/shipCatalog';
import type { ShipModelType } from '../src/types';
import {
  addCatalogShip,
  escortModels,
  leadModel,
  MOST_ESCORTS,
} from '../src/utils/fleetComposition';
import { fleetSizes } from '../src/utils/formation';

const files = new Map<string, THREE.Group | Error | Promise<void>>();
const path = (short: string) => `/models/fleet/v1/${short}.glb`;
const model = () => {
  const map = new THREE.Texture();
  return new THREE.Group().add(
    new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map })),
  );
};
const arrive = (short: string) => files.set(path(short), model());
const frame = (count = 1) => {
  for (let i = 0; i < count; i++) act(() => three.frames.forEach((step) => step()));
};
const drawn = () => screen.queryAllByTestId('ship').map((ship) => ship.textContent);
/** What was asked for as soon as the app started. */
const atStart = three.preload.mock.calls.flat().map(String);

beforeEach(() => {
  vi.clearAllMocks();
  files.clear();
  three.still = false;
  three.frames.clear();
  three.gltf.mockImplementation((url: string) => {
    const file = files.get(url);
    if (file instanceof THREE.Group) return { scene: file };
    if (!file) files.set(url, new Promise(() => {}));
    throw files.get(url);
  });
  // React reports the unknown three.js elements and every caught load error.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('the ships there are', () => {
  it('each have both versions, a picture and a look of their own, in reach of old tabs too', () => {
    expect(shipCatalog).toHaveLength(11);
    for (const { model: at, still } of shipCatalog) {
      expect(statSync(`public${at.full}`).size).toBeLessThan(6 * 1048576);
      expect(statSync(`public${at.light}`).size).toBeLessThan(1048576);
      expect(existsSync(`public${still}`)).toBe(true);
      expect(LOOKS).toHaveProperty(at.full.replace(/^.*\/|\.glb$/g, ''));
    }
    // A tab on the old app still asks for these.
    for (const old of [
      'republic_frigate',
      'sith_dreadnought',
      'terminus_destroyer',
      'valor_class_cruiser',
    ])
      expect(existsSync(`public/models/ships/${old}.glb`)).toBe(true);
  });

  it('lead the fleets of their own side when nothing else says so', () => {
    expect(leadModel([], 'hutt_cartel')).toBe('hutt');
    expect(leadModel([], 'sith_empire')).toBe('sith');
    expect(leadModel([], 'mandalorian_clans')).toBe('republic');
  });

  it('have a capital ship in the lead, however many fighters there are', () => {
    const of = (modelType: ShipModelType, quantity: number) => {
      const ship = shipCatalog.find((s) => s.modelType === modelType)!;
      return addCatalogShip([], ship, quantity)[0];
    };
    expect(leadModel([of('supremacy', 90), of('terminus', 1)], 'sith_empire')).toBe('terminus');
    expect(leadModel([of('supremacy', 2), of('extinction', 5)], 'sith_empire')).toBe('extinction');
  });

  it('are drawn small beside a capital ship, and as large as there is room among themselves', () => {
    const mixed = fleetSizes('terminus', ['supremacy', 'thranta']);
    expect(mixed.lead).toBe(5);
    expect(mixed.escorts[0]).toBeLessThan(mixed.escorts[1] * 0.6);
    expect(fleetSizes('supremacy', ['supremacy']).lead).toBe(5);
    expect(fleetSizes('supremacy', ['terminus']).lead).toBeLessThan(2.5);
  });

  it('fly with no more escorts than there is room for', () => {
    const entry = { name: '', shipClass: '', quantity: 9 };
    const mixed = shipCatalog.map((s) => ({ ...entry, catalogId: s.id, modelType: s.modelType }));
    expect(escortModels(mixed, 'hutt')).toHaveLength(MOST_ESCORTS);
  });
});

describe('a fleet up close', () => {
  it('loads nothing until it is shown, and then only its own ships', () => {
    expect(atStart.filter((url) => url.includes('/fleet/'))).toEqual([]);
    render(<Formation lead="valor" escorts={['thranta']} />);
    expect(new Set(three.gltf.mock.calls.map(([url]) => url))).toEqual(
      new Set([
        path('full/valor_cruiser'),
        path('light/valor_cruiser'),
        path('light/thranta_corvette'),
      ]),
    );
  });

  const broken = path('full/valor_cruiser');
  /** The browser has a web page stored under the ship's address. What does the server have now? */
  const poisoned = async (server: () => Response) => {
    const send = vi.fn(async () => server());
    vi.stubGlobal('fetch', send);
    three.clear.mockImplementation((url: string) => void files.delete(url));
    arrive('light/valor_cruiser');
    files.set(broken, new Error('Unexpected token <'));
    const view = render(<Formation lead="valor" escorts={[]} />);
    frame(3);
    expect(drawn()).toEqual(['light/valor_cruiser.glb']);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (server().ok) arrive('full/valor_cruiser');
    });
    return { send, view };
  };

  it('fetches a lead ship once more, past what the browser has stored', async () => {
    const { send } = await poisoned(() => new Response('glTF'));
    frame(3);
    expect(send).toHaveBeenCalledWith(broken, { cache: 'reload' });
    expect(drawn()).toEqual(['full/valor_cruiser.glb']);
  });

  it('keeps the light version when it is not there either, and asks again next time', async () => {
    const { send, view } = await poisoned(() => new Response('', { status: 404 }));
    frame(3);
    expect(send).toHaveBeenCalledTimes(1);
    expect(drawn()).toEqual(['light/valor_cruiser.glb']);
    expect(three.clear).toHaveBeenCalledWith(broken);
    view.unmount();
    arrive('full/valor_cruiser');
    render(<Formation lead="valor" escorts={[]} />);
    frame(3);
    expect(drawn()).toEqual(['full/valor_cruiser.glb']);
  });

  it('fetches the picture of a ship once more as well', async () => {
    const send = vi.fn(async () => new Response('RIFF'));
    vi.stubGlobal('fetch', send);
    const { container } = render(<ShipPreview ship={shipCatalog[0]} />);
    const first = container.querySelector('img')!;
    await act(async () => void fireEvent.error(first));
    const second = container.querySelector('img')!;
    expect(second).not.toBe(first);
    await act(async () => void fireEvent.error(second));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('hands over the pictures of a ship one a frame, and only then lets go of the light one', () => {
    arrive('light/valor_cruiser');
    arrive('full/valor_cruiser');
    render(<Formation lead="valor" escorts={[]} />);
    expect(three.initTexture).not.toHaveBeenCalled();
    expect(drawn()).toContain('light/valor_cruiser.glb');
    frame(4);
    expect(three.initTexture).toHaveBeenCalled();
    expect(drawn()).toEqual(['full/valor_cruiser.glb']);
  });

  it('lets go of ships nobody looks at, but not of the last ones', () => {
    vi.useFakeTimers();
    const names = [
      'sith_dreadnought',
      'terminus_destroyer',
      'interdictor_cruiser',
      'hutt_cartel_cruiser',
    ];
    const scenes = names.map((name) => {
      arrive(`light/${name}`);
      arrive(`full/${name}`);
      return files.get(path(`full/${name}`)) as THREE.Group;
    });
    const freed = vi.fn();
    scenes.forEach((scene, i) =>
      (scene.children[0] as THREE.Mesh).geometry.addEventListener('dispose', () => freed(names[i])),
    );
    const { rerender } = render(<Formation lead="sith" escorts={[]} />);
    for (const lead of ['terminus', 'interdictor', 'hutt'] as const) {
      frame(4);
      rerender(<Formation lead={lead} escorts={[]} />);
      act(() => void vi.advanceTimersByTime(1500));
    }
    expect(freed).toHaveBeenCalledWith('sith_dreadnought');
    expect(three.clear).toHaveBeenCalledWith(path('full/sith_dreadnought'));
    expect(freed).not.toHaveBeenCalledWith('hutt_cartel_cruiser');
  });

  describe('that nobody looks at any more', () => {
    const url = path('full/valor_cruiser');
    beforeEach(() => {
      vi.useFakeTimers();
      three.clear.mockImplementation((file: string) => void files.delete(file));
      const load = three.gltf.getMockImplementation()!;
      // As the library does: what was let go of is there again in a new copy.
      three.gltf.mockImplementation((file: string) => {
        if (!files.has(file)) files.set(file, model());
        return load(file);
      });
    });
    const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
    /** Tells whether the copy of the ship that is there now has been let go of. */
    const watched = () => {
      const freed = vi.fn();
      const [mesh] = (files.get(url) as THREE.Group).children as THREE.Mesh[];
      mesh.geometry.addEventListener('dispose', freed);
      return freed;
    };
    const open = () => {
      const view = render(<Formation lead="valor" escorts={[]} />);
      frame(4);
      expect(drawn()).toEqual(['full/valor_cruiser.glb']);
      return view;
    };

    it('stays for a while, and not for longer', () => {
      for (const _time of ['first', 'second']) {
        const view = open();
        const freed = watched();
        wait(300_000);
        view.unmount();
        wait(119_000);
        expect(freed).not.toHaveBeenCalled();
        wait(2000);
        expect(freed).toHaveBeenCalledTimes(1);
        expect(files.has(url)).toBe(false);
      }
    });

    it('stays when it is opened again just before it would be let go of', () => {
      open().unmount();
      wait(119_990);
      const scene = files.get(url);
      const again = open();
      wait(300_000);
      expect(three.clear).not.toHaveBeenCalledWith(url);
      expect(files.get(url)).toBe(scene);
      again.unmount();
      wait(119_000);
      expect(three.clear).not.toHaveBeenCalledWith(url);
      wait(2000);
      expect(three.clear).toHaveBeenCalledWith(url);
    });

    it('stays while another canvas shows it', () => {
      const light = path('light/valor_cruiser');
      const ship = shipCatalog.find((s) => s.modelType === 'valor')!;
      const preview = render(<PreviewCanvas ship={ship} turning={false} onDrawn={() => {}} />);
      const map = render(<Formation lead="thranta" escorts={['valor']} />);
      frame(4);
      map.unmount();
      wait(300_000);
      expect(three.clear).toHaveBeenCalledWith(path('full/thranta_corvette'));
      expect(three.clear).not.toHaveBeenCalledWith(light);
      preview.unmount();
      wait(121_000);
      expect(three.clear).toHaveBeenCalledWith(light);
    });
  });
});

describe('the list of ships', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    for (const name of ['ResizeObserver', 'IntersectionObserver'])
      vi.stubGlobal(
        name,
        class {
          observe() {}
          disconnect() {}
        },
      );
    for (const ship of shipCatalog) files.set(ship.model.light, model());
  });
  const list = () =>
    render(
      <LivePreviews>
        <ul>
          {shipCatalog.map((ship) => (
            <li key={ship.id}>
              <ShipPreview ship={ship} />
              {ship.name}
            </li>
          ))}
        </ul>
      </LivePreviews>,
    );
  const rest = (name: string, ms = 200) => {
    fireEvent.pointerOver(screen.getByText(name));
    act(() => void vi.advanceTimersByTime(ms));
  };

  it('shows pictures, and loads no ship until the pointer rests on one', () => {
    const { container } = list();
    expect(container.querySelectorAll('img')).toHaveLength(shipCatalog.length);
    rest('Republic Frigate', 50);
    rest('Valor-class Cruiser', 50);
    expect(three.gltf).not.toHaveBeenCalled();
    expect(screen.queryByTestId('canvas')).toBeNull();
  });

  it('has one live ship at a time, which stops when it is left', () => {
    const { container } = list();
    rest('Republic Frigate');
    rest('Hutt Cartel Cruiser');
    expect(screen.getAllByTestId('canvas')).toHaveLength(1);
    expect(drawn()).toEqual(['light/hutt_cartel_cruiser.glb']);
    expect(screen.getByTestId('canvas').dataset.frameloop).toBe('always');
    fireEvent.pointerLeave(container.querySelector('.b-live')!);
    expect(screen.getByTestId('canvas').dataset.frameloop).toBe('never');
  });

  it('stays still for people who asked for less motion', () => {
    three.still = true;
    list();
    rest('Hutt Cartel Cruiser');
    expect(screen.queryByTestId('canvas')).toBeNull();
    expect(three.gltf).not.toHaveBeenCalled();
  });
});

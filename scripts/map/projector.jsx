/** The page of projector.mjs, which puts `project`, `projector` and `timing` on the window. */
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { PerspectiveCamera, Vector3 } from 'three';
import { MapScene, markerAt } from '@/components/map/scene/MapScene';
import { mapView, MAP_FOV } from '@/components/map/scene/mapView';
import { labelBoxes, screenSpots } from '@/components/map/scene/markers';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxySelectionStore } from '@/store/galaxySelectionStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import '@/index.css';
import '@/components/map/core/base.css';
import '@/components/map/classic/classic.css';
import '@/components/map/modern/modern.css';
import '@/components/map/console/console.css';

const LOOKS = { classic: 'cls', modern: 'mod', console: 'con' };
const main = document.querySelector('main');
const camera = new PerspectiveCamera(MAP_FOV, 1, 0.1, 3200);
const root = createRoot(main);
let mounts = 0;
window.timing = {};

function view(height, width = 1440, tall = 900) {
  mapView.width = width;
  mapView.height = tall;
  camera.aspect = width / tall;
  camera.updateProjectionMatrix();
  camera.position.set(0, height, 0.2);
  camera.lookAt(0, 0, 0);
}

/** Four systems to every fleet, spread evenly, and the same ones every time. */
function madeUp(count) {
  let seed = 49;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  return Array.from({ length: count }, (_, i) => ({
    id: String(i),
    name: `M${String(i).padStart(3, '0')}`,
    position: new Vector3(random() * 400 - 200, 0, random() * 400 - 200),
    markerSize: 2,
    planets: [],
    faction: 'neutral',
    shipCount: 42,
    modelType: 'valor',
  }));
}

window.setup = (count, look) => {
  const places = madeUp(count);
  const systems = places.slice(0, count * 0.8);
  const selectedSystemId = systems.find((place) => place.position.length() < 50).id;
  useGalaxySelectionStore.setState({ selectedSystemId, viewMode: 'topdown' });
  useGalaxyDataStore.setState({ systems, fleets: places.slice(count * 0.8) });
  useGalaxyUIStore.setState({ look, showFleets: true, showLabels: true });
  main.className = `map-root ${LOOKS[look]}`;
  main.style.cssText = '';
  flushSync(() => root.render(<MapScene key={++mounts} look={look} charted />));
  view(170);
};

/** One frame, 60 a second, and the styles and layout that it leaves to be done. */
window.step = (i, pan) => {
  camera.position.x = i * pan;
  const { timing } = window;
  timing.sorted = false;
  const start = performance.now();
  window.project({ camera, clock: { elapsedTime: 1 + i / 60 } }, 1 / 60);
  const done = performance.now();
  void document.documentElement.offsetHeight;
  const end = performance.now();
  return {
    loop: timing.end - timing.start,
    callback: done - start,
    all: end - start,
    sorted: timing.sorted,
    names: labelBoxes.size,
  };
};

function snapshot() {
  const { markers, reticle, labels } = window.projector;
  const presses = [];
  for (const [id, box] of labelBoxes) {
    const el = labels.current.get(id);
    if (box.w !== el.offsetWidth || box.h !== el.offsetHeight) throw Error(`stale box: ${id}`);
    if (presses.length < 60)
      for (const x of [-0.5, 0, 0.5, 0.51])
        presses.push(markerAt(markers, box.x + box.w * x, box.y + box.h / 2)?.id);
  }
  const names = [...labels.current].map(([id, el]) => [
    id,
    el.hasAttribute('data-shown'),
    el.style.transform,
  ]);
  if (names.filter(([, shown]) => shown).length !== labelBoxes.size) throw Error('missing box');
  const ring = reticle.current.outerHTML;
  return JSON.stringify([[...labelBoxes], [...screenSpots], names, ring, presses]);
}

/** What is on screen while the map moves, zooms, changes size and font, closes and opens. */
window.journey = (count, look) => {
  window.setup(count, look);
  const seen = [];
  const go = (i, pan, sorts) => {
    if (window.step(i, pan).sorted !== sorts) throw Error(`frame ${i} sorts: ${!sorts}`);
    seen.push(snapshot());
  };
  go(0, 0, true);
  go(1, 0, false);
  go(2, 0.3, false);
  go(9, 0.3, true);
  main.style.setProperty('--p-font', 'monospace');
  for (const el of document.querySelectorAll('.map-label[data-shown]'))
    el.style.fontSize = '18.5px';
  go(10, 0.3, false);
  view(90);
  go(11, 0.3, false);
  view(90, 1190, 780);
  main.style.width = '1190px';
  main.style.height = '780px';
  go(12, 0.3, false);
  go(18, 0.3, true);
  useGalaxySelectionStore.setState({ viewMode: 'system' });
  go(19, 0.3, true);
  useGalaxySelectionStore.setState({ viewMode: 'topdown' });
  go(28, 0.3, true);
  return seen;
};

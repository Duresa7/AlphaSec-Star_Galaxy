import * as THREE from 'three';
import { useFactionStore } from '@/store/factionStore';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import type { MapOnScreen } from '../arrival/arrival';
import { RADIUS } from './galaxyShaders';
import { frameListeners, ground, mapView } from './mapView';
import { screenSpots, systemMarkerColor } from './markers';

/** After a new view has been taken up, one more frame puts every marker in its place. */
const FRAMES = 2;
/** Without a graphics card there may never be a frame. */
const LONGEST_WAIT_MS = 1000;

/** Where the galaxy and its markers are on the screen at this moment. */
function mapOnScreen(): MapOnScreen {
  const { width, height } = mapView;
  const [a, b] = [ground(0, 0), ground(width, height)];
  if (!a || !b) {
    return { radius: height / 2, middle: [width / 2, height / 2], dots: new Float32Array() };
  }
  const scale = width / (b.x - a.x);
  const radius = RADIUS * scale;
  const middle: [number, number] = [-a.x * scale, -a.z * scale];
  const { systems, fleets } = useGalaxyDataStore.getState();
  const factionColor = useFactionStore.getState().getFactionMarkerColor;
  const color = new THREE.Color();
  const numbers: number[] = [];
  const add = (id: string, own: string) => {
    const spot = screenSpots.get(id);
    if (!spot) return;
    color.set(own).convertLinearToSRGB();
    const at = [(spot.x - middle[0]) / radius, (spot.y - middle[1]) / radius];
    numbers.push(...at, spot.r, Math.random(), color.r, color.g, color.b);
  };
  for (const system of systems) add(system.id, systemMarkerColor(system, factionColor));
  for (const fleet of fleets) add(fleet.id, factionColor(fleet.faction));
  return { radius, middle, dots: Float32Array.from(numbers) };
}

/** Runs once the map has been drawn from where it opens. Returns how to call that off. */
export function onceDrawn(run: (map: MapOnScreen) => void) {
  let frames = 0;
  const stop = () => {
    window.clearTimeout(timer);
    frameListeners.delete(count);
  };
  const finish = () => {
    stop();
    run(mapOnScreen());
  };
  const count = () => {
    if (!mapView.startOver && ++frames >= FRAMES) finish();
  };
  const timer = window.setTimeout(finish, LONGEST_WAIT_MS);
  frameListeners.add(count);
  return stop;
}

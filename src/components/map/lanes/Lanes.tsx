import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { useReducedMotion } from 'framer-motion';
import * as THREE from 'three';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { galaxyDistance, ground, mapView, unitsPerPixel } from '../scene/mapView';
import { labelBoxes, screenSpots } from '../scene/markers';
import { farOut } from '../scene/names';
import { chartLanes, laneAt, type Lane, type LanePoint } from './chart';
import {
  BESIDE,
  drawName,
  laneClock,
  lineMaterial,
  nameMaterial,
  ribbon,
  setName,
  sideOf,
} from './laneMaterials';
import { lanePointer, pointAtLane, usePointedLane } from './pointed';
import { findStretch, soften, type SoftPoint, type SoftWay } from './writing';

/** How bright each kind of lane is, smallest first. */
const LIGHT = [0.45, 0.62, 1];
const POINTED = 1.7;
/** The other lanes, while one is pointed at. */
const ASIDE = 0.22;
/** Further in than this side roads have their names too, in map units a pixel. */
const SIDE_ROADS_NAMED = 0.3;
/** From here on out only the lane that is pointed at has its name. */
const NAMES_LEAVE = 0.35;
const EASE = 10;
/** How far from a lane a pointer still means it, in pixels. */
const REACH = 11;
const LOOK_SECONDS = 0.06;

/** How close to a name on the map the name of a lane may come, in pixels. */
const CLEAR = 9;
/** Close by a planet has a ring around it, this much wider than the planet itself. */
const RINGED = 1.5;
/** A name may not leave its lane by more than this, in pixels, as it would in a sharp corner. */
const STRAYS = 8;
/** On the inside of a bend letters come closer. No closer than to this share of their room. */
const SQUEEZED = 0.82;
const PLACE_SECONDS = 0.2;
/** How far apart the spots are at which a stretch is tried, in pixels. */
const STEP = 12;

/** What all lanes go by in a frame. */
interface Moment {
  far: number;
  unit: number;
  pointed: string | null;
  /** Where the lanes that have one just now have their names. */
  names: Map<string, LanePoint>;
}

/** How wide each name is, in pixels, once it has been written. */
const widths = new Map<string, number>();

/**
 * Finds a free stretch for the names of lanes, clear of everything else on the map. A lane without
 * one goes without a name until the map has moved.
 */
function placeNames(
  lanes: Array<{ lane: Lane; soft: SoftWay }>,
  wanted: (lane: Lane) => boolean,
  before: Map<string, LanePoint>,
  unit: number,
) {
  const camera = mapView.camera;
  const names = new Map<string, LanePoint>();
  if (!camera) return names;
  const { width, height } = mapView;
  const spot = new THREE.Vector3();
  const taken: Array<{ x: number; y: number }> = [];
  const boxes = [...labelBoxes.values()];
  const spots = [...screenSpots.values()].filter(
    ({ x, y, r }) => x > -r && x < width + r && y > -r && y < height + r,
  );
  /** Where the letters are, which is beside the lane. */
  const letters = (points: SoftPoint[]) => {
    const off = BESIDE * unit * sideOf(points[points.length >> 1]);
    return points.map((p) => ({ x: p.x + p.tz * off, z: p.z - p.tx * off }));
  };
  const onScreen = (at: { x: number; z: number }) => {
    spot.set(at.x, 0, at.z).project(camera);
    return { x: ((spot.x + 1) / 2) * width, y: ((1 - spot.y) / 2) * height };
  };
  const free = (points: SoftPoint[]) => {
    if (points.some((p) => p.strays > STRAYS * unit)) return false;
    const line = letters(points);
    const long = line
      .slice(1)
      .reduce((sum, p, i) => sum + Math.hypot(p.x - line[i].x, p.z - line[i].z), 0);
    if (long < SQUEEZED * (points[points.length - 1].along - points[0].along)) return false;
    return line.every((p) => {
      const { x, y } = onScreen(p);
      return (
        x > 0 &&
        x < width &&
        y > 0 &&
        y < height &&
        !boxes.some(
          (b) => Math.abs(x - b.x) < b.w / 2 + CLEAR && y > b.y - CLEAR && y < b.y + b.h + CLEAR,
        ) &&
        !spots.some((s) => Math.hypot(s.x - x, s.y - y) < s.r * RINGED + CLEAR) &&
        !taken.some((t) => Math.hypot(t.x - x, t.y - y) < CLEAR * 2)
      );
    });
  };
  // The longest lanes choose first.
  for (const { lane, soft } of [...lanes].reverse()) {
    const wide = widths.get(lane.name);
    if (!wide || !wanted(lane)) continue;
    const now = before.get(lane.name)?.along ?? null;
    // An even number, so that one of the points is the middle.
    const steps = 2 * Math.ceil(wide / STEP / 2);
    const found = findStretch(soft, wide * unit, free, now, steps);
    if (!found) continue;
    names.set(lane.name, found.points[found.points.length >> 1]);
    taken.push(...letters(found.points).map(onScreen));
  }
  return names;
}

/** Goes up once the font of the names has arrived, so that they are written again in it. */
function useFont() {
  const [arrived, setArrived] = useState(0);
  useEffect(() => {
    let here = true;
    document.fonts?.load('600 13px Oxanium').then(
      () => here && setArrived(1),
      () => {},
    );
    return () => void (here = false);
  }, []);
  return arrived;
}

function LaneLine({
  lane,
  soft,
  font,
  moment,
}: {
  lane: Lane;
  soft: SoftWay;
  font: number;
  moment: React.RefObject<Moment>;
}) {
  const line = useMemo(() => ({ strip: ribbon(lane), paint: lineMaterial(lane) }), [lane]);
  const label = useMemo(() => {
    const canvas = document.createElement('canvas');
    const picture = new THREE.CanvasTexture(canvas);
    picture.anisotropy = 8;
    return { canvas, picture, strip: ribbon(soft), paint: nameMaterial(lane, picture) };
  }, [lane, soft]);
  useEffect(
    () => () => {
      line.strip.dispose();
      line.paint.dispose();
    },
    [line],
  );
  useEffect(
    () => () => {
      label.strip.dispose();
      label.paint.dispose();
      label.picture.dispose();
    },
    [label],
  );
  const written = useRef<unknown>(null);
  const lit = useRef({ line: 0, name: 0, at: NaN });

  useFrame((_, dt) => {
    const { far, pointed, names } = moment.current;
    const key = label.canvas;
    if (written.current !== key || label.picture.userData.font !== font) {
      written.current = key;
      label.picture.userData.font = font;
      const wide = drawName(label.canvas, lane);
      label.paint.uniforms.uWidth.value = wide || 1;
      widths.set(lane.name, wide);
      // Its size may have changed, which takes a new picture on the graphics chip.
      label.picture.dispose();
      label.picture.needsUpdate = true;
    }
    const mine = pointed === lane.name;
    const main = lane.rank === 2;
    const light = mine
      ? POINTED
      : LIGHT[lane.rank] * (1 - far * 0.5) * (pointed ? ASIDE / LIGHT[lane.rank] : 1);
    const now = lit.current;
    const there = names.get(lane.name);
    // A name that moves fades out where it was before it fades in where it goes.
    const moves = there && there.along !== now.at;
    if (moves && now.name < 0.05) {
      now.at = there.along;
      setName(label.paint, there);
    }
    const name = there && !moves ? (main || mine ? 0.95 : 0.7) : 0;
    const ease = 1 - Math.exp(-dt * EASE);
    now.line += (light - now.line) * ease;
    now.name += (name - now.name) * ease;
    line.paint.uniforms.uLight.value = now.line;
    label.paint.uniforms.uLight.value = now.name;
    label.paint.visible = now.name > 0.01;
  });

  return (
    <>
      <mesh
        geometry={line.strip}
        material={line.paint}
        renderOrder={-6}
        frustumCulled={false}
        dispose={null}
      />
      <mesh
        geometry={label.strip}
        material={label.paint}
        renderOrder={-4}
        frustumCulled={false}
        dispose={null}
      />
    </>
  );
}

/**
 * The hyperlanes, as a star chart. They stay in place while something is open, unseen, because
 * drawing them anew would hold up the way back.
 */
export function Lanes({ shown }: { shown: boolean }) {
  const systems = useGalaxyDataStore((s) => s.systems);
  const still = useReducedMotion() ?? false;
  const font = useFont();
  const lanes = useMemo(() => chartLanes(systems), [systems]);
  const softened = useRef(new WeakMap<Lane, SoftWay>());
  const drawn = useMemo(
    () =>
      lanes.map((lane) => {
        const soft = softened.current.get(lane) ?? soften(lane);
        softened.current.set(lane, soft);
        return { lane, soft };
      }),
    [lanes],
  );
  const moment = useRef<Moment>({ far: 0, unit: 1, pointed: null, names: new Map() });
  const since = useRef({ look: 0, place: 0 });
  useEffect(() => {
    if (!shown) pointAtLane(null);
  }, [shown]);
  useEffect(() => () => pointAtLane(null), []);

  // Before the lanes themselves, which go by what is found here.
  useFrame((_, dt) => {
    if (!shown) return;
    const height = mapView.camera?.position.y ?? 0;
    const unit = unitsPerPixel(height);
    laneClock.uUnit.value = unit;
    if (!still) laneClock.uTime.value += Math.min(dt, 0.05);
    since.current.look += dt;
    since.current.place += dt;
    const ui = useGalaxyUIStore.getState();
    // The map can also move under a pointer that keeps still.
    if (since.current.look > LOOK_SECONDS) {
      since.current.look = 0;
      const { at } = lanePointer;
      const spot = at && !ui.hoveredId && !ui.placement ? ground(at.x, at.y) : null;
      pointAtLane(spot ? (laneAt(lanes, spot, REACH * unit)?.name ?? null) : null);
    }
    const now = moment.current;
    const { name: pointed } = usePointedLane.getState();
    const changed = pointed !== now.pointed;
    now.far = farOut(height, galaxyDistance());
    now.unit = unit;
    now.pointed = pointed;
    if (!changed && since.current.place < PLACE_SECONDS) return;
    since.current.place = 0;
    const wanted = (lane: Lane) =>
      pointed
        ? pointed === lane.name
        : now.far < NAMES_LEAVE && (lane.rank === 2 || unit < SIDE_ROADS_NAMED);
    now.names = ui.showLabels ? placeNames(drawn, wanted, now.names, unit) : new Map();
  }, -1);

  return (
    <group visible={shown}>
      {drawn.map(({ lane, soft }) => (
        <LaneLine key={lane.name} lane={lane} soft={soft} font={font} moment={moment} />
      ))}
    </group>
  );
}

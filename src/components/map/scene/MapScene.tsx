import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type RefObject,
} from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { CameraController } from '@/components/three/CameraController';
import { stepSpring } from '@/components/three/cameraRig';
import { crossfadeFrom } from '@/components/three/viewCrossfade';
import { PlanetEffects } from '@/components/three/PlanetEffects';
import { ModelBoundary } from '@/components/three/models';
import { useSharpness } from '@/components/three/sharpness';
import { SpeedWatch } from '@/components/three/SpeedWatch';
import { useArrival } from '@/components/map/arrival/arrival';
import { CivilianTrafficLayer } from '@/components/galaxy/CivilianTrafficLayer';
import { CIVILIAN_MODEL_PATHS } from '@/utils/civilianModels';
import {
  DOUBLE_CLICK_MS,
  DRAG_THRESHOLD_PX,
  MAP_LABEL_SUBTITLE_RATIO,
  mapLabelFontPx,
} from '@/config/topDownMarkerConfig';
import type { MapLook } from '@/types';
import { useRole } from '@/hooks/useRole';
import { useFactionStore } from '@/store/factionStore';
import { useGalaxySelectionStore } from '@/store/galaxySelectionStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { cancelMarkerMove, commitMarkerMove, previewMarkerMove } from '../core/actions';
import { usePlainMarkers } from '../core/hooks';
import { choose, isCloseUp, useCloseUp, useResolved } from '../core/selection';
import { markerMatches } from '../core/search';
import { closeUpTargets } from '../upclose/targets';
import { Backdrop, Lights } from './Backdrop';
import { CloseUp } from './CloseUp';
import { WarmUp } from './WarmUp';
import { LaneCard } from '../lanes/LaneCard';
import { Lanes } from '../lanes/Lanes';
import { lanePointer } from '../lanes/pointed';
import { mapHandlers } from './handlers';
import { comesFirst, farOut, hasRoom, rankNames } from './names';
import { MapMarkers } from './MapMarkers';
import { chevron, disc, ring } from './markerShapes';
import { asideOf, findBerths, forgetAsides, stepAsides } from './berths';
import { drawnRadius, sizeAt } from './markerPictures';
import { PictureStudio } from './PictureStudio';
import { createRest, isResized } from './stillness';
import {
  frameListeners,
  framedOffset,
  galaxyDistance,
  FRAMING_SPEED,
  ground,
  landing,
  MAP_FOV,
  mapView,
  middlePixel,
  middleSpot,
  paintedRadius,
  unitsPerPixel,
} from './mapView';
import {
  labelBoxes,
  LANDING_SPOT,
  screenSpots,
  useMarkers,
  type Marker,
  type ScreenSpot,
} from './markers';

const SMALLEST_LABEL_PX = 12;
const MAJOR_LABEL_PX = 15;
const SMALLEST_REACH_PX = 13;

/* ── Inside the canvas ───────────────────────────────────── */

/** The size of whatever is being placed. */
const LANDING_SIZE = 2.2;

/** Stands in for the planet or fleet being placed until it is set down. */
function Landing({ plain }: { plain: boolean }) {
  const placement = useGalaxyUIStore((s) => s.placement);
  const factionColor = useFactionStore((s) => s.getFactionMarkerColor);
  const ref = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    if (!ref.current) return;
    const at = landing.point ?? middleSpot();
    ref.current.position.set(at.x, 0.4, at.z);
    ref.current.quaternion.copy(camera.quaternion);
    const painted = paintedRadius(
      LANDING_SIZE,
      camera.position.distanceTo(ref.current.position),
      mapView.height,
    );
    const share = plain ? 1 : drawnRadius(painted, LANDING_SIZE, mapView.height) / painted;
    ref.current.scale.setScalar(LANDING_SIZE * share);
  });
  if (!placement) return null;
  const color =
    placement.kind === 'move'
      ? '#ffffff'
      : (placement.kind === 'planet' && placement.draft.color) ||
        factionColor(placement.draft.faction);
  const fleet =
    placement.kind === 'fleet' || (placement.kind === 'move' && placement.target === 'fleet');
  return (
    <group ref={ref}>
      <mesh geometry={fleet ? chevron : disc}>
        <meshBasicMaterial color={color} transparent opacity={0.85} depthTest={false} />
      </mesh>
      <mesh geometry={ring}>
        <meshBasicMaterial color="#ffffff" transparent opacity={0.8} depthTest={false} />
      </mesh>
    </group>
  );
}

/** Slides the picture so that the view is centred in the part of the screen nothing covers. */
function Framing() {
  const size = useThree((s) => s.size);
  const speed = useRef({ x: 0, y: 0 });
  useLayoutEffect(() => {
    mapView.width = size.width;
    mapView.height = size.height;
  }, [size]);
  useFrame((state, delta) => {
    const camera = state.camera as THREE.PerspectiveCamera;
    const goal = framedOffset();
    const still =
      mapView.startOver || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const axis of ['x', 'y'] as const) {
      const [value, rate] = stepSpring(
        mapView.offset[axis],
        speed.current[axis],
        goal[axis],
        FRAMING_SPEED,
        Math.min(delta, 0.05),
      );
      mapView.offset[axis] = still ? goal[axis] : value;
      speed.current[axis] = still ? 0 : rate;
    }
    mapView.startOver = false;
    if (Math.hypot(goal.x - mapView.offset.x, goal.y - mapView.offset.y) < 0.5) {
      mapView.easing = false;
    }
    const { width, height, offset } = mapView;
    camera.setViewOffset(width, height, -offset.x, -offset.y, width, height);
    mapView.camera = camera;
  });
  return null;
}

type Side = 'below' | 'above' | 'right' | 'left';
const SIDES: Side[] = ['below', 'above', 'right', 'left'];
/** Where names were on the map that Classic keeps. */
const CLASSIC_SIDES: Side[] = ['above', 'below', 'right', 'left'];
type Box = [x: number, y: number, w: number, h: number];

/** Top-left corner of a label on one side of its marker. */
function labelCorner(spot: ScreenSpot, w: number, h: number, side: Side): [number, number] {
  if (side === 'below') return [spot.x - w / 2, spot.y + spot.r * 1.4 + 3];
  if (side === 'above') return [spot.x - w / 2, spot.y - spot.r * 1.4 - 4 - h];
  const gap = spot.r * 1.4 + 7;
  return [side === 'right' ? spot.x + gap : spot.x - gap - w, spot.y - h / 2];
}

const LABEL_SORT_SECONDS = 0.14;
/**
 * Marker weight from which a name is shown even if it hides part of another marker. On a map of
 * small markers it takes less to stand out.
 */
const NAMED_ANYWAY = 2;
const STANDS_OUT = 1.5;
function namedAnyway(ordered: Marker[]) {
  const middle = ordered[ordered.length >> 1]?.weight ?? 0;
  return Math.min(NAMED_ANYWAY, middle * STANDS_OUT);
}

/** Moves labels, the ring around the selection and anything else pinned to the map. */
function Projector({
  markers,
  plain,
  sides,
  sparing,
  labels,
  reticle,
}: {
  markers: Marker[];
  plain: boolean;
  /** The best side for a name first. */
  sides: Side[];
  /** With the whole galaxy in view only major places are named, and those that stand alone. */
  sparing: boolean;
  labels: RefObject<Map<string, HTMLElement>>;
  reticle: RefObject<HTMLDivElement | null>;
}) {
  const point = useRef(new THREE.Vector3());
  const lastSort = useRef(0);
  const shown = useRef(new Map<string, Side>());
  const rests = useRef(createRest());
  const resized = useRef(0);
  const byWeight = useMemo(() => [...markers].sort((a, b) => b.weight - a.weight), [markers]);
  const enough = useMemo(() => namedAnyway(byWeight), [byWeight]);
  const ranking = useMemo(() => (sparing ? rankNames(markers) : null), [markers, sparing]);
  const ordered = ranking?.ordered ?? byWeight;
  const berths = useMemo(() => (plain ? [] : findBerths(markers)), [markers, plain]);

  useFrame(({ camera, clock }, dt) => {
    const { width: w, height: h } = mapView;
    const ui = useGalaxyUIStore.getState();
    const { selectedFleetId, selectedSystemId, viewMode } = useGalaxySelectionStore.getState();
    const selectedId = selectedFleetId ?? selectedSystemId;
    const onMap = viewMode === 'topdown';
    camera.updateMatrixWorld();
    // While nothing moves everything is where it was, and only who listens has to hear of it.
    const { carrying, hoveredId, look, placement, searchQuery, showLabels } = ui;
    const rested = rests.current(camera, dt, [
      markers,
      plain,
      sides,
      sparing,
      selectedId,
      viewMode,
      galaxyDistance(),
      resized.current,
      carrying,
      hoveredId,
      look,
      placement,
      landing.point,
      searchQuery,
      showLabels,
    ]);
    // Names are measured anyway while something moves. This wakes the next frames as well.
    const wakes = rested && isResized(labelBoxes, labels.current);
    if (wakes) resized.current += 1;
    if (rested && !wakes) {
      // Names would have come out the same, and keep the rhythm in which they are looked at.
      if (clock.elapsedTime - lastSort.current > LABEL_SORT_SECONDS) {
        lastSort.current = clock.elapsedTime;
      }
      for (const listener of frameListeners) listener();
      return;
    }

    const spotOf = (x: number, z: number, radius: number): ScreenSpot | null => {
      const depth = camera.position.distanceTo(point.current.set(x, 0, z));
      const painted = paintedRadius(radius, depth, h);
      const r = plain ? painted : drawnRadius(painted, radius, h);
      // Drawn smaller than it would be, it is no harder to hit.
      const reach = Math.max(painted * 1.15, SMALLEST_REACH_PX);
      point.current.project(camera);
      if (point.current.z > 1) return null;
      return { x: ((point.current.x + 1) / 2) * w, y: ((1 - point.current.y) / 2) * h, r, reach };
    };
    const { y: height } = camera.position;
    if (onMap) {
      stepAsides(
        berths,
        height,
        (m) => {
          const size = sizeAt(m.kind, m.size, height);
          const painted = paintedRadius(size, height, h);
          return drawnRadius(painted, size, h) / painted;
        },
        {
          dt,
          carried: ui.carrying ? ui.hoveredId : null,
          still: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        },
      );
    } else forgetAsides();
    screenSpots.clear();
    for (const m of markers) {
      const aside = asideOf(m.id);
      const size = plain ? m.size : sizeAt(m.kind, m.size, height);
      const spot = spotOf(m.x + aside.x, m.z + aside.z, size);
      if (spot) screenSpots.set(m.id, spot);
    }
    if (ui.placement) {
      const at = landing.point ?? middleSpot();
      const spot = spotOf(at.x, at.z, LANDING_SIZE);
      if (spot) screenSpots.set(LANDING_SPOT, spot);
    }

    // Deciding which labels fit is not needed every frame, and doing it slowly avoids flicker.
    const elapsed = clock.elapsedTime - lastSort.current;
    if (elapsed > LABEL_SORT_SECONDS || elapsed < 0 || (!onMap && shown.current.size)) {
      lastSort.current = clock.elapsedTime;
      const taken: Box[] = [];
      const next = new Map<string, Side>();
      const consider = (m: Marker, force: boolean) => {
        const spot = screenSpots.get(m.id);
        const el = labels.current.get(m.id);
        if (!spot || !el || spot.x < -80 || spot.x > w + 80 || spot.y < -40 || spot.y > h + 40)
          return;
        const [lw, lh] = [el.offsetWidth, el.offsetHeight];
        const was = shown.current.get(m.id);
        // The side a name is already on is tried first and made a little easier to keep, so names
        // do not hop about. Next best is the side that hides the least of other markers.
        let choice: { box: Box; side: Side; hides: number } | null = null;
        for (const side of was ? [was, ...sides.filter((x) => x !== was)] : sides) {
          const [x, y] = labelCorner(spot, lw, lh, side);
          const pad = was === side ? -2 : 3;
          const clash = taken.some(
            ([tx, ty, tw, th]) =>
              x < tx + tw + pad && x + lw + pad > tx && y < ty + th + pad && y + lh + pad > ty,
          );
          if (clash && !(force && side === sides[0])) continue;
          const slack = was === side ? 5 : 0;
          let hides = 0;
          for (const [id, o] of screenSpots) {
            const covered =
              id !== m.id &&
              o.x + o.r - slack > x &&
              o.x - o.r + slack < x + lw &&
              o.y + o.r - slack > y &&
              o.y - o.r + slack < y + lh;
            if (covered) hides += o.r;
          }
          if (!choice || hides < choice.hides) choice = { box: [x, y, lw, lh], side, hides };
          if (!hides) break;
        }
        // Lesser places wait for their name until there is room for it further in, unless they are
        // what someone is looking for.
        const waits = !force && !ui.searchQuery && !(ranking && comesFirst(m));
        if (choice?.hides && waits && m.weight < enough) return;
        if (!choice) return;
        taken.push(choice.box);
        next.set(m.id, choice.side);
      };
      if (onMap) {
        for (const m of ordered) {
          if (m.id === selectedId || m.id === ui.hoveredId) consider(m, true);
        }
        if (ui.showLabels) {
          const far = ranking && !ui.searchQuery ? farOut(height, galaxyDistance()) : 0;
          const unit = unitsPerPixel(height);
          for (const m of ordered) {
            if (next.has(m.id) || !markerMatches(m, ui.searchQuery)) continue;
            const room = ranking?.room.get(m.id) ?? Infinity;
            if (hasRoom(room, far, unit, shown.current.has(m.id))) consider(m, false);
          }
        }
      }
      for (const [id, el] of labels.current) el.toggleAttribute('data-shown', next.has(id));
      shown.current = next;
    }

    labelBoxes.clear();
    for (const [id, side] of shown.current) {
      const el = labels.current.get(id);
      const spot = screenSpots.get(id);
      if (!el || !spot) continue;
      const [lw, lh] = [el.offsetWidth, el.offsetHeight];
      const [left, top] = labelCorner(spot, lw, lh, side);
      el.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
      labelBoxes.set(id, { x: left + lw / 2, y: top, w: lw, h: lh });
    }

    if (reticle.current) {
      const spot = selectedId ? screenSpots.get(selectedId) : undefined;
      reticle.current.toggleAttribute('data-shown', Boolean(spot) && onMap);
      if (spot && onMap) {
        const size = Math.max(30, spot.r * 2.9);
        reticle.current.style.transform = `translate(${spot.x}px, ${spot.y}px) translate(-50%, -50%)`;
        reticle.current.style.width = reticle.current.style.height = `${size}px`;
      }
    }
    for (const listener of frameListeners) listener();
  });
  return null;
}

/** Changes the colours of the galaxy with the look, as a dissolve in place. */
function LookedBackdrop({ look }: { look: MapLook }) {
  const canvas = useThree((s) => s.gl.domElement);
  const drawn = useRef(look);
  useLayoutEffect(() => {
    if (drawn.current !== look) crossfadeFrom(canvas);
    drawn.current = look;
  }, [look, canvas]);
  return <Backdrop look={look} closeUp={useCloseUp()} />;
}

/* ── The map itself ──────────────────────────────────────── */

interface Press {
  x: number;
  y: number;
  button: number;
  moved: boolean;
  marker: Marker | null;
  /** Where a held marker came from. Null when none is held. */
  origin: { x: number; z: number } | null;
}

function markerAt(markers: Marker[], x: number, y: number): Marker | null {
  if (isCloseUp()) return null;
  let best: Marker | null = null;
  let bestScore = Infinity;
  for (const m of markers) {
    const spot = screenSpots.get(m.id);
    if (!spot) continue;
    const d = Math.hypot(spot.x - x, spot.y - y);
    const box = labelBoxes.get(m.id);
    const onLabel = box && Math.abs(x - box.x) <= box.w / 2 && y >= box.y && y <= box.y + box.h;
    // The marker itself comes first, then a name, then the margin that makes small ones easy to hit.
    const { r, reach } = spot;
    const score = d <= r ? d / r : onLabel ? 1.5 : d <= reach ? 2 + d / reach : Infinity;
    if (score < bestScore) [best, bestScore] = [m, score];
  }
  return best;
}

function nearestToMiddle(markers: Marker[]): Marker | null {
  const middle = middlePixel();
  let best: Marker | null = null;
  let distance = Infinity;
  for (const m of markers) {
    const spot = screenSpots.get(m.id);
    const d = spot ? Math.hypot(spot.x - middle.x, spot.y - middle.y) : Infinity;
    if (d < distance) [best, distance] = [m, d];
  }
  return best;
}

/** The galaxy and everything on it. It stays mounted, and stays still, when the look changes. */
export function MapScene({ look, charted }: { look: MapLook; charted: boolean }) {
  const { isAdmin } = useRole();
  // Until the shared map has arrived there is nothing true to show.
  const markers = useMarkers(charted);
  const resolved = useResolved();
  const closeUp = useCloseUp();
  // Classic shows what is opened by itself, without a table under it.
  const bare = look === 'classic';
  const plain = usePlainMarkers();
  const lanes = useGalaxyUIStore((s) => s.showLanes) && !bare;
  useLayoutEffect(() => void (mapView.opensClose = bare), [bare]);
  const placement = useGalaxyUIStore((s) => s.placement);
  const covered = useGalaxyUIStore((s) => s.builder !== null) && isAdmin;
  const uiHidden = useGalaxyUIStore((s) => s.uiHidden);
  const setHovered = useGalaxyUIStore((s) => s.setHovered);
  const setCarrying = useGalaxyUIStore((s) => s.setCarrying);
  // Ships are cheaper to draw than the map and the planets, so each finds its own sharpness.
  const wide = useSharpness();
  const ship = useSharpness();
  const arrived = useArrival((s) => s.screen === null);
  const atShip = closeUp && resolved?.kind === 'fleet';
  const surface = useRef<HTMLDivElement>(null);
  const reticle = useRef<HTMLDivElement>(null);
  const labels = useRef(new Map<string, HTMLElement>());

  const placing = placement !== null;
  useEffect(() => {
    if (!placing) landing.point = null;
  }, [placing]);

  const press = useRef<Press | null>(null);
  const lastClick = useRef({ id: '', at: 0 });

  const local = (e: { clientX: number; clientY: number }) => {
    const box = surface.current!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };

  const canCarry = isAdmin && !uiHidden && !placing;
  const pick = (marker: Marker) => {
    const now = performance.now();
    const double =
      lastClick.current.id === marker.id && now - lastClick.current.at < DOUBLE_CLICK_MS;
    lastClick.current = { id: marker.id, at: now };
    mapHandlers.current.onPick(marker, double);
  };

  // In the capture phase, so the map knows a marker is held before it starts to pan.
  const onPointerDown = (e: React.PointerEvent) => {
    const at = local(e);
    if (!e.isPrimary) {
      if (press.current) press.current.moved = true;
      return;
    }
    // The map hears of the release wherever that is, also over a bar or outside the window.
    surface.current!.setPointerCapture?.(e.pointerId);
    const marker = placing ? null : markerAt(markers, at.x, at.y);
    // A finger pans. Holding a marker with it would move planets by accident.
    const holds =
      marker &&
      canCarry &&
      mapHandlers.current.dragMarkers &&
      e.button === 0 &&
      e.pointerType !== 'touch';
    press.current = {
      ...at,
      button: e.button,
      moved: false,
      marker,
      origin: holds ? { x: marker.x, z: marker.z } : null,
    };
    if (holds) setCarrying(true);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const at = local(e);
    const p = press.current;
    lanePointer.at = p || closeUp || e.pointerType === 'touch' ? null : at;
    if (!p) {
      if (e.pointerType === 'touch') return;
      if (placing && mapHandlers.current.placing === 'drop') landing.point = ground(at.x, at.y);
      if (closeUp) {
        const key = closeUpTargets.at(at.x, at.y);
        closeUpTargets.point(key, 'view');
        surface.current!.dataset.over =
          key && !(bare && resolved?.kind !== 'system') ? 'marker' : '';
        return;
      }
      const over = placing ? null : markerAt(markers, at.x, at.y);
      setHovered(over?.id ?? null);
      surface.current!.dataset.over = !over
        ? ''
        : canCarry && mapHandlers.current.dragMarkers
          ? 'carry'
          : 'marker';
      return;
    }
    if (!e.isPrimary) return;
    if (!p.moved) {
      if (Math.hypot(at.x - p.x, at.y - p.y) < DRAG_THRESHOLD_PX) return;
      p.moved = true;
      surface.current!.dataset.dragging = p.origin ? 'carry' : 'pan';
    }
    if (p.origin && p.marker) {
      const point = ground(at.x, at.y);
      if (point) previewMarkerMove(p.marker.kind, p.marker.id, point);
    }
  };

  const letGo = () => {
    delete surface.current!.dataset.dragging;
    setCarrying(false);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const p = press.current;
    if (!p || !e.isPrimary) return;
    letGo();
    // A right click asks for the menu after this, which needs to know whether the map was dragged.
    if (p.button !== 2) press.current = null;
    if (p.moved) {
      if (!p.origin || !p.marker) return;
      const at = local(e);
      const point = e.type === 'pointercancel' ? null : ground(at.x, at.y);
      const { kind, id, name } = p.marker;
      if (!point) cancelMarkerMove(kind, id);
      else if (!commitMarkerMove(kind, id, point, p.origin)) {
        useGalaxyUIStore.getState().notify(`Someone else deleted ${name}`);
      }
      return;
    }
    if (p.button !== 0 || e.type === 'pointercancel') return;
    if (placing) {
      const { placing: how, onDrop } = mapHandlers.current;
      if (how !== 'middle') landing.point = ground(p.x, p.y);
      if (how === 'drop') onDrop?.();
      return;
    }
    if (p.marker) return pick(p.marker);
    const target = closeUp && closeUpTargets.at(p.x, p.y);
    if (target && resolved?.kind === 'system') {
      choose({ kind: 'system', id: resolved.system.id, planetId: target });
    } else if (target) closeUpTargets.pick(target, 'view');
    else mapHandlers.current.onEmptyClick();
  };

  const putBack = useCallback(() => {
    const p = press.current;
    if (!p?.origin || !p.marker) return;
    cancelMarkerMove(p.marker.kind, p.marker.id);
    p.origin = null;
    setCarrying(false);
  }, [setCarrying]);

  // Whoever may no longer edit is not left holding anything.
  useEffect(() => {
    if (!isAdmin) putBack();
  }, [isAdmin, putBack]);

  // Escape puts a held marker back before it can mean anything else.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const p = press.current;
      if (e.key !== 'Escape' || !p?.origin || !p.marker || !p.moved) return;
      e.preventDefault();
      e.stopPropagation();
      putBack();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [putBack]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const store = useGalaxySelectionStore.getState();
    if (/^Arrow/.test(e.key)) {
      // The camera answers to these. A piece being placed goes back to the middle and follows.
      if (placing) landing.point = null;
      return;
    }
    if (e.key === '+' || e.key === '=') store.requestZoom(-1);
    else if (e.key === '-') store.requestZoom(1);
    else if (e.key === '0') store.requestCameraReset();
    else if (e.key === 'Enter' && placing && mapHandlers.current.onDrop) {
      mapHandlers.current.onDrop();
    } else if (e.key === 'Enter' && !placing) {
      const nearest = closeUp ? null : nearestToMiddle(markers);
      if (nearest) pick(nearest);
    } else return;
    e.preventDefault();
  };

  return (
    <div
      ref={surface}
      className="map-surface"
      data-tour="galaxy-canvas"
      data-placing={placing ? '' : undefined}
      tabIndex={0}
      role="application"
      aria-label="Galaxy map. Arrow keys move, plus and minus zoom, zero shows the whole galaxy, Enter opens the nearest place."
      onPointerDownCapture={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={() => {
        lanePointer.at = null;
        setHovered(null);
        closeUpTargets.point(null);
      }}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => {
        e.preventDefault();
        const dragged = press.current?.moved;
        press.current = null;
        if (dragged || placing || isCloseUp()) return;
        const at = local(e);
        const point = ground(at.x, at.y);
        if (!point) return;
        mapHandlers.current.onMenu?.({
          x: e.clientX,
          y: e.clientY,
          point,
          marker: markerAt(markers, at.x, at.y),
        });
      }}
    >
      <Canvas
        className="map-canvas"
        eventSource={surface as RefObject<HTMLElement>}
        frameloop={covered ? 'never' : 'always'}
        camera={{ fov: MAP_FOV, near: 0.1, far: 3200, position: [0, 170, 0.2] }}
        dpr={atShip ? ship.dpr : wide.dpr}
        gl={{
          antialias: true,
          alpha: false,
          preserveDrawingBuffer: true,
          toneMapping: THREE.ACESFilmicToneMapping,
        }}
      >
        <LookedBackdrop look={look} />
        <Lights />
        {lanes && <Lanes shown={!closeUp} />}
        <WarmUp />
        {/* On once behind the loading screen, so that its first use does not hold up a flight. */}
        <PlanetEffects enabled={!charted || (closeUp && resolved?.kind !== 'fleet')} />
        {closeUp && resolved && <CloseUp resolved={resolved} bare={bare} />}
        <PictureStudio markers={markers} idle={charted && !plain && !closeUp} />
        {!closeUp && (
          <ModelBoundary files={CIVILIAN_MODEL_PATHS}>
            <Suspense fallback={null}>
              <CivilianTrafficLayer />
            </Suspense>
          </ModelBoundary>
        )}
        {/* Right behind a ship its flames fill the screen, which is more than some chips can do. */}
        {atShip ? (
          <SpeedWatch key="ship" onSample={ship.sample} onGone={ship.restore} />
        ) : (
          arrived && <SpeedWatch key="wide" onSample={wide.sample} />
        )}
        {!closeUp && <Landing plain={plain} />}
        <CameraController />
        <Framing />
        <Projector
          markers={markers}
          plain={plain}
          sides={bare ? CLASSIC_SIDES : SIDES}
          sparing={!bare}
          labels={labels}
          reticle={reticle}
        />
        {/* Last, as they go by where the camera and everything beside them are in this frame. */}
        {!closeUp && <MapMarkers markers={markers} plain={plain} />}
      </Canvas>
      <div className="map-overlay" aria-hidden="true">
        <div ref={reticle} className="map-reticle">
          <span />
        </div>
        {lanes && !closeUp && <LaneCard />}
        {markers.map((m) => {
          const major = !bare && m.standing > 0;
          const fontSize = Math.max(
            major ? MAJOR_LABEL_PX : SMALLEST_LABEL_PX,
            mapLabelFontPx(m.size),
          );
          return (
            <div
              key={m.id}
              ref={(el) => {
                const registry = labels.current;
                if (el) registry.set(m.id, el);
                return () => void registry.delete(m.id);
              }}
              className="map-label"
              data-map-label
              data-kind={m.kind}
              data-major={major ? '' : undefined}
              style={{ fontSize, ['--tone' as string]: m.color }}
            >
              {m.name}
              {m.detail && (
                <small
                  style={{
                    fontSize: Math.max(SMALLEST_LABEL_PX, fontSize * MAP_LABEL_SUBTITLE_RATIO),
                  }}
                >
                  {m.detail}
                </small>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

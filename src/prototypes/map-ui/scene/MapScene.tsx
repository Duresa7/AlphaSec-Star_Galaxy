import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { SpiralGalaxy } from '@/components/three/SpiralGalaxy';
import { Starfield } from '@/components/three/Starfield';
import { ProceduralSkybox } from '@/components/three/ProceduralSkybox';
import { ProceduralPlanet } from '@/components/three/ProceduralPlanet';
import {
  moveTo,
  placeAt,
  resolve,
  select,
  selectionForSystem,
  setAltitude,
  setHovered,
  useProto,
} from '../core/store';
import { fleetMatches, systemMatches } from '../core/search';
import { FOV, mapCamera } from './camera';
import { Hero } from './Hero';
import { Traffic } from './Traffic';
import {
  fleetMarkerSize,
  heroOf,
  screenSpots,
  systemMarkerSize,
  type Marker,
  type ScreenSpot,
} from './projection';
import type { SceneTheme } from './theme';
import { frameListeners, ghost, GHOST_SPOT, labelBoxes, resetView } from './mapApi';

export interface MapSceneProps {
  theme: SceneTheme;
  /**
   * pointer: the piece follows the mouse and a click sets it down.
   * centre: the map slides under a fixed crosshair.
   * pin: the piece stays put while its card is filled in; a click moves it.
   */
  placementStyle: 'pointer' | 'centre' | 'pin';
  onPick?: (marker: Marker, double: boolean) => void;
  onEmptyClick?: () => void;
  onMapMenu?: (at: {
    clientX: number;
    clientY: number;
    point: { x: number; z: number };
    marker: Marker | null;
  }) => void;
}

/* ── Which markers to draw ───────────────────────────────── */

function useMarkers(): Marker[] {
  const systems = useProto((s) => s.systems);
  const fleets = useProto((s) => s.fleets);
  const factions = useProto((s) => s.factions);
  const hidden = useProto((s) => s.hiddenFactions);
  const showFleets = useProto((s) => s.layers.fleets);
  const loaded = useProto((s) => s.loadState === 'ready');
  return useMemo(() => {
    if (!loaded) return [];
    const byId = new Map(factions.map((f) => [f.id, f]));
    const colorOf = (id: string) => byId.get(id)?.markerColor ?? '#808080';
    const markers: Marker[] = systems
      .filter((system) => !hidden[system.faction])
      .map((system) => {
        const size = systemMarkerSize(system);
        const capital = system.importance === 'capital';
        return {
          id: system.id,
          kind: 'system',
          name: system.name,
          detail: byId.get(system.faction)?.label ?? 'Unknown',
          color: system.planets[0]?.customColor ?? system.customColor ?? colorOf(system.faction),
          size,
          x: system.position.x,
          z: system.position.z,
          custom: Boolean(system.isCustom),
          weight: size + (capital ? 10 : 0),
          system,
        };
      });
    if (showFleets) {
      for (const fleet of fleets) {
        if (hidden[fleet.faction]) continue;
        const size = fleetMarkerSize(fleet);
        markers.push({
          id: fleet.id,
          kind: 'fleet',
          name: fleet.name,
          detail: `${fleet.shipCount.toLocaleString('en-US')} ${fleet.shipCount === 1 ? 'ship' : 'ships'}`,
          color: colorOf(fleet.faction),
          size,
          x: fleet.position.x,
          z: fleet.position.z,
          custom: Boolean(fleet.isCustom),
          weight: size + 2,
          fleet,
        });
      }
    }
    return markers;
  }, [systems, fleets, factions, hidden, showFleets, loaded]);
}

/* ── Inside the canvas ───────────────────────────────────── */

function Rig() {
  const size = useThree((s) => s.size);
  useLayoutEffect(() => {
    mapCamera.size = { w: size.width, h: size.height };
  }, [size]);
  useFrame((state, dt) => {
    mapCamera.step(state.camera as THREE.PerspectiveCamera, dt);
  }, -2);
  return null;
}

const chevron = (() => {
  const shape = new THREE.Shape();
  shape.moveTo(0, 1.05);
  shape.lineTo(0.92, -0.85);
  shape.lineTo(0, -0.38);
  shape.lineTo(-0.92, -0.85);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
})();
const disc = new THREE.CircleGeometry(1, 40);
const ring = new THREE.RingGeometry(1.28, 1.42, 48);
const BACKING = new THREE.Color('#04060a');

function MapMarker({ marker }: { marker: Marker }) {
  const group = useRef<THREE.Group>(null);
  const face = useRef<THREE.MeshBasicMaterial>(null);
  const back = useRef<THREE.MeshBasicMaterial>(null);
  const halo = useRef<THREE.MeshBasicMaterial>(null);
  const scale = useRef(1);
  const appearance = marker.system?.planets[0]?.appearance;
  const { id } = marker;

  useFrame(({ camera }, dt) => {
    if (!group.current) return;
    const { query, hoveredId, selection } = useProto.getState();
    const matched = marker.system
      ? systemMatches(marker.system, query)
      : marker.fleet
        ? fleetMatches(marker.fleet, query)
        : true;
    const selected =
      selection?.id === id || (selection?.kind === 'planet' && selection.systemId === id);
    const near = mapCamera.now.close;
    const alpha = Math.max(0, 1 - near * (selected ? 3 : 1.6)) * (matched || selected ? 1 : 0.14);
    group.current.visible = alpha > 0.01;
    const target = hoveredId === id && !selected ? 1.22 : 1;
    scale.current += (target - scale.current) * Math.min(1, dt * 16);
    group.current.scale.setScalar(marker.size * scale.current * (appearance ? alpha || 0.01 : 1));
    group.current.quaternion.copy(camera.quaternion);
    if (face.current) face.current.opacity = alpha;
    if (back.current) back.current.opacity = alpha * 0.7;
    if (halo.current) halo.current.opacity = alpha * 0.55;
  });

  const fleet = marker.kind === 'fleet';
  return (
    <group ref={group} position={[marker.x, 0, marker.z]}>
      {appearance ? (
        <ProceduralPlanet appearance={appearance} detail={24} />
      ) : (
        <>
          <mesh geometry={fleet ? chevron : disc} scale={1.22} position={[0, 0, -0.02]}>
            <meshBasicMaterial ref={back} color={BACKING} transparent depthWrite={false} />
          </mesh>
          <mesh geometry={fleet ? chevron : disc}>
            <meshBasicMaterial ref={face} color={marker.color} transparent depthWrite={false} />
          </mesh>
        </>
      )}
      {(marker.custom || appearance) && !fleet && (
        <mesh geometry={ring}>
          <meshBasicMaterial ref={halo} color={marker.color} transparent depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

function Ghost({ centred }: { centred: boolean }) {
  const placement = useProto((s) => s.placement);
  const factions = useProto((s) => s.factions);
  const ref = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    if (!ref.current) return;
    const at = centred ? mapCamera.centre() : (ghost.point ?? mapCamera.centre());
    ref.current.position.set(at.x, 0.4, at.z);
    ref.current.quaternion.copy(camera.quaternion);
  });
  if (!placement) return null;
  const color =
    placement.kind === 'move'
      ? '#ffffff'
      : (placement.kind === 'planet' && placement.draft.color) ||
        factions.find((f) => f.id === placement.draft.faction)?.markerColor ||
        '#ffffff';
  const fleet =
    placement.kind === 'fleet' || (placement.kind === 'move' && placement.target === 'fleet');
  return (
    <group ref={ref} scale={2.2}>
      <mesh geometry={fleet ? chevron : disc}>
        <meshBasicMaterial color={color} transparent opacity={0.85} depthTest={false} />
      </mesh>
      <mesh geometry={ring}>
        <meshBasicMaterial color="#ffffff" transparent opacity={0.8} depthTest={false} />
      </mesh>
    </group>
  );
}

function Grid({ color }: { color: string }) {
  const ref = useRef<THREE.LineSegments>(null);
  const geometry = useMemo(() => {
    const points: number[] = [];
    for (let i = -10; i <= 10; i++) {
      points.push(i * 20, 0, -200, i * 20, 0, 200, -200, 0, i * 20, 200, 0, i * 20);
    }
    for (const radius of [50, 100, 150, 200]) {
      for (let a = 0; a < 96; a++) {
        const [p, q] = [(a / 96) * Math.PI * 2, ((a + 1) / 96) * Math.PI * 2];
        points.push(Math.cos(p) * radius, 0, Math.sin(p) * radius);
        points.push(Math.cos(q) * radius, 0, Math.sin(q) * radius);
      }
    }
    return new THREE.BufferGeometry().setAttribute(
      'position',
      new THREE.Float32BufferAttribute(points, 3),
    );
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <lineSegments ref={ref} geometry={geometry} position={[0, -4.5, 0]}>
      <lineBasicMaterial color={color} transparent opacity={0.1} depthWrite={false} />
    </lineSegments>
  );
}

const STREAKS = 240;

/** Stars that stretch along the direction of travel while the camera is jumping. */
function Streaks() {
  const ref = useRef<THREE.LineSegments>(null);
  const seeds = useMemo(
    () =>
      Array.from({ length: STREAKS }, (_, i) => ({
        angle: i * 2.399963,
        radius: 0.35 + ((i * 7919) % 100) / 42,
        depth: ((i * 104729) % 100) / 100,
      })),
    [],
  );
  const geometry = useMemo(
    () =>
      new THREE.BufferGeometry().setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array(STREAKS * 6), 3),
      ),
    [],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame(({ camera, clock }) => {
    if (!ref.current) return;
    const { rush } = mapCamera;
    ref.current.visible = rush > 0.06;
    if (!ref.current.visible) return;
    ref.current.position.copy(camera.position);
    ref.current.quaternion.copy(camera.quaternion);
    (ref.current.material as THREE.LineBasicMaterial).opacity = Math.min(0.7, rush * 0.9);
    const positions = geometry.attributes.position as THREE.BufferAttribute;
    seeds.forEach(({ angle, radius, depth }, i) => {
      const z = -2 - ((depth + clock.elapsedTime * 1.4) % 1) * 9;
      const [x, y] = [Math.cos(angle) * radius, Math.sin(angle) * radius];
      positions.setXYZ(i * 2, x, y, z);
      positions.setXYZ(i * 2 + 1, x, y, z - rush * 3.2);
    });
    positions.needsUpdate = true;
  });
  return (
    <lineSegments ref={ref} geometry={geometry} frustumCulled={false} visible={false}>
      <lineBasicMaterial color="#cfeaff" transparent depthWrite={false} depthTest={false} />
    </lineSegments>
  );
}

function Backdrop({ theme }: { theme: SceneTheme }) {
  const { core, inner, mid, outer, brightness } = theme.galaxy;
  const spin = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (spin.current) spin.current.rotation.z = Math.sin(clock.elapsedTime * 0.02) * 0.012;
  });
  return (
    <>
      <color attach="background" args={[theme.background]} />
      {/* Drawn before everything else, or the haze of the galaxy washes over the markers. */}
      <group renderOrder={-20}>
        <ProceduralSkybox />
      </group>
      <group renderOrder={-10} ref={spin} rotation={[-Math.PI / 2, 0, 0]} position={[0, -5, 0]}>
        <SpiralGalaxy
          radius={220}
          arms={4}
          twist={1.9}
          dust={0.9}
          brightness={brightness}
          coreColor={core}
          innerColor={inner}
          midColor={mid}
          outerColor={outer}
        />
        <Starfield
          count={3500}
          shape="disc"
          innerRadius={0}
          outerRadius={250}
          thickness={5}
          sizeRange={[1.4, 4.6]}
          opacity={0.75}
          glow={0.5}
        />
      </group>
      {theme.grid && <Grid color={theme.grid} />}
    </>
  );
}

function Lights() {
  return (
    <>
      <ambientLight intensity={0.22} color="#8ea0c8" />
      {/* Same direction the planet shader uses, so ships and planets share one sun. */}
      <directionalLight position={[24, 18, 24]} intensity={2.6} color="#fff1dc" />
      <directionalLight position={[-30, -6, -10]} intensity={0.6} color="#7fb0ff" />
      {/* Drawn here instead of the live map's downloaded lighting file, so nothing is fetched. */}
      <Environment resolution={64} frames={1} environmentIntensity={0.45}>
        <Lightformer form="rect" intensity={2.2} position={[-6, 5, 1]} scale={[7, 3, 1]} />
        <Lightformer form="rect" intensity={0.7} color="#88aaff" position={[6, 1, -5]} scale={6} />
      </Environment>
    </>
  );
}

type Side = 'below' | 'above' | 'right' | 'left';
const SIDES: Side[] = ['below', 'above', 'right', 'left'];

/** Top-left corner of a label on one side of its marker. */
function labelCorner(spot: ScreenSpot, w: number, h: number, side: Side): [number, number] {
  if (side === 'below') return [spot.x - w / 2, spot.y + spot.r * 1.35 + 3];
  if (side === 'above') return [spot.x - w / 2, spot.y - spot.r * 1.4 - 4 - h];
  const gap = spot.r * 1.4 + 7;
  return [side === 'right' ? spot.x + gap : spot.x - gap - w, spot.y - h / 2];
}

/** Moves labels, the selection ring and anything else pinned to the map, once per frame. */
function Projector({
  markers,
  labels,
  reticle,
}: {
  markers: Marker[];
  labels: React.RefObject<Map<string, HTMLElement>>;
  reticle: React.RefObject<HTMLDivElement | null>;
}) {
  const point = useRef(new THREE.Vector3());
  const lastSort = useRef(0);
  const shown = useRef(new Map<string, Side>());
  const ordered = useMemo(() => [...markers].sort((a, b) => b.weight - a.weight), [markers]);

  useFrame(({ camera, clock }) => {
    const { w, h } = mapCamera.size;
    const state = useProto.getState();
    const near = mapCamera.now.close;
    screenSpots.clear();
    for (const m of markers) {
      point.current.set(m.x, 0, m.z).project(camera);
      if (point.current.z > 1) continue;
      const depth = camera.position.distanceTo(point.current.set(m.x, 0, m.z));
      const r = (m.size * h) / (2 * depth * Math.tan((FOV * Math.PI) / 360));
      point.current.project(camera);
      screenSpots.set(m.id, {
        x: ((point.current.x + 1) / 2) * w,
        y: ((1 - point.current.y) / 2) * h,
        r,
      });
    }

    if (state.placement) {
      const at = ghost.point ?? mapCamera.centre();
      point.current.set(at.x, 0, at.z).project(camera);
      screenSpots.set(GHOST_SPOT, {
        x: ((point.current.x + 1) / 2) * w,
        y: ((1 - point.current.y) / 2) * h,
        r: 16,
      });
    }

    const { selection } = state;
    const selectedId = selection?.kind === 'planet' ? selection.systemId : selection?.id;

    // Deciding which labels fit is not needed every frame, and doing it slowly avoids flicker.
    if (clock.elapsedTime - lastSort.current > 0.14) {
      lastSort.current = clock.elapsedTime;
      const taken: Array<[number, number, number, number]> = [];
      const next = new Map<string, Side>();
      const consider = (m: Marker, force: boolean) => {
        const spot = screenSpots.get(m.id);
        const el = labels.current.get(m.id);
        if (!spot || !el || spot.x < -80 || spot.x > w + 80 || spot.y < -40 || spot.y > h + 40)
          return;
        const [lw, lh] = [el.offsetWidth, el.offsetHeight];
        const was = shown.current.get(m.id);
        // The side a name is already on is tried first and made a little easier to keep, so names
        // do not hop about. A side that would cover another marker is the last resort.
        let fallback: { box: [number, number, number, number]; side: Side } | null = null;
        for (const side of was ? [was, ...SIDES.filter((x) => x !== was)] : SIDES) {
          const [x, y] = labelCorner(spot, lw, lh, side);
          const pad = was === side ? -2 : 3;
          const clash = taken.some(
            ([tx, ty, tw, th]) =>
              x < tx + tw + pad && x + lw + pad > tx && y < ty + th + pad && y + lh + pad > ty,
          );
          if (clash && !(force && side === 'below')) continue;
          const slack = was === side ? 5 : 0;
          const covers = [...screenSpots].some(
            ([id, o]) =>
              id !== m.id &&
              o.x + o.r - slack > x &&
              o.x - o.r + slack < x + lw &&
              o.y + o.r - slack > y &&
              o.y - o.r + slack < y + lh,
          );
          if (!covers) {
            fallback = { box: [x, y, lw, lh], side };
            break;
          }
          fallback ??= { box: [x, y, lw, lh], side };
        }
        if (!fallback) return;
        taken.push(fallback.box);
        next.set(m.id, fallback.side);
      };
      if (near < 0.25) {
        const priority = ordered.filter((m) => m.id === selectedId || m.id === state.hoveredId);
        priority.forEach((m) => consider(m, true));
        if (state.layers.labels) {
          for (const m of ordered) {
            if (next.has(m.id)) continue;
            const matched = m.system
              ? systemMatches(m.system, state.query)
              : m.fleet
                ? fleetMatches(m.fleet, state.query)
                : true;
            if (matched) consider(m, false);
          }
        }
      }
      for (const [id, el] of labels.current) el.toggleAttribute('data-shown', next.has(id));
      shown.current = next;
    }

    labelBoxes.clear();
    for (const [id, el] of labels.current) {
      const spot = screenSpots.get(id);
      const side = shown.current.get(id);
      if (!spot || !side) continue;
      const [w0, h0] = [el.offsetWidth, el.offsetHeight];
      const [left, top] = labelCorner(spot, w0, h0, side);
      el.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
      labelBoxes.set(id, { x: left + w0 / 2, y: top, w: w0, h: h0 });
    }

    if (reticle.current) {
      const spot = selectedId ? screenSpots.get(selectedId) : undefined;
      reticle.current.toggleAttribute('data-shown', Boolean(spot) && near < 0.3);
      if (spot) {
        const size = Math.max(30, spot.r * 2.9);
        reticle.current.style.transform = `translate(${spot.x}px, ${spot.y}px) translate(-50%, -50%)`;
        reticle.current.style.width = reticle.current.style.height = `${size}px`;
      }
    }
    for (const listener of frameListeners) listener();
  }, -1);
  return null;
}

/* ── Flying to whatever is chosen ────────────────────────── */

function useFlights(theme: SceneTheme) {
  const selection = useProto((s) => s.selection);
  const altitude = useProto((s) => s.altitude);
  const dataset = useProto((s) => s.dataset);
  const key = selection ? `${selection.kind}:${selection.id}` : '';
  const wasClose = useRef(false);
  const settled = useRef('');

  useEffect(() => {
    mapCamera.style = theme.flight;
    mapCamera.onLeaveClose = () => setAltitude('map');
    const state = useProto.getState();
    const resolved = resolve(state, state.selection);
    const stage = `${dataset}:${theme.background}`;
    const fresh = settled.current !== stage;
    settled.current = stage;
    if (resolved && altitude === 'close') {
      const hero = heroOf(resolved);
      mapCamera.diveTo(hero, hero.radius);
      wasClose.current = true;
      return;
    }
    if (fresh && !resolved) resetView();
    else if (wasClose.current && !fresh) mapCamera.rise();
    else if (resolved && fresh) mapCamera.glideTo(heroOf(resolved));
    // Placing or editing leaves the camera alone; only choosing something to look at moves it.
    else if (resolved && theme.glide && !state.justPlaced) mapCamera.glideTo(heroOf(resolved));
    wasClose.current = false;
  }, [key, altitude, dataset, theme]);
}

/* ── The map itself ──────────────────────────────────────── */

const labelSize = (size: number) => 13 + Math.min(6, Math.max(0, size - 1.2)) * 1.6;
const DRAG_SLOP = 5;
const DOUBLE_MS = 380;

export function MapScene({
  theme,
  placementStyle,
  onPick,
  onEmptyClick,
  onMapMenu,
}: MapSceneProps) {
  const markers = useMarkers();
  const systems = useProto((s) => s.systems);
  const traffic = useProto((s) => s.layers.traffic);
  const placement = useProto((s) => s.placement);
  const role = useProto((s) => s.role);
  const uiHidden = useProto((s) => s.uiHidden);
  const selection = useProto((s) => s.selection);
  const fleets = useProto((s) => s.fleets);
  const resolved = useMemo(
    () => resolve({ systems, fleets, factions: [], year: 0 }, selection),
    [systems, fleets, selection],
  );
  const [lastHero, setLastHero] = useState(resolved);
  // Keep drawing the last planet or fleet while the camera pulls away from it.
  if (resolved && resolved !== lastHero) setLastHero(resolved);

  const surface = useRef<HTMLDivElement>(null);
  const veil = useRef<HTMLDivElement>(null);
  const reticle = useRef<HTMLDivElement>(null);
  const labels = useRef(new Map<string, HTMLElement>());
  useFlights(theme);

  useEffect(() => {
    mapCamera.onCut = () =>
      veil.current?.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 260,
        easing: 'ease-out',
      });
    return () => {
      mapCamera.onCut = null;
    };
  }, []);

  const placing = Boolean(placement);
  useEffect(() => {
    if (!placing) ghost.point = null;
  }, [placing]);

  /* Pointer handling. One place decides between click, pan, turn, pinch and moving a marker. */
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const press = useRef<{
    x: number;
    y: number;
    moved: boolean;
    marker: Marker | null;
    carrying: boolean;
  } | null>(null);
  const lastClick = useRef({ id: '', at: 0 });

  const local = (e: { clientX: number; clientY: number }) => {
    const box = surface.current!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };

  const markerAt = (x: number, y: number): Marker | null => {
    if (mapCamera.goal.close === 1) return null;
    let best: Marker | null = null;
    let bestScore = Infinity;
    for (const m of markers) {
      const spot = screenSpots.get(m.id);
      if (!spot) continue;
      const d = Math.hypot(spot.x - x, spot.y - y);
      const box = labelBoxes.get(m.id);
      const onLabel = box && Math.abs(x - box.x) <= box.w / 2 && y >= box.y && y <= box.y + box.h;
      // The marker itself comes first, then a name, then the margin that makes small ones easy to hit.
      const reach = Math.max(spot.r * 1.15, 13);
      const score =
        d <= spot.r ? d / spot.r : onLabel ? 1.5 : d <= reach ? 2 + d / reach : Infinity;
      if (score < bestScore) [best, bestScore] = [m, score];
    }
    return best;
  };

  const pick = (marker: Marker) => {
    const now = performance.now();
    const double = lastClick.current.id === marker.id && now - lastClick.current.at < DOUBLE_MS;
    lastClick.current = { id: marker.id, at: now };
    if (onPick) return onPick(marker, double);
    const next = marker.system
      ? selectionForSystem(marker.system)
      : ({ kind: 'fleet', id: marker.id } as const);
    select(next, double ? 'close' : 'map');
  };

  const canCarry = (marker: Marker) => {
    if (role !== 'admin' || theme.dragging === 'none' || uiHidden) return false;
    if (theme.dragging === 'any') return true;
    return (
      selection?.id === marker.id ||
      (selection?.kind === 'planet' && selection.systemId === marker.id)
    );
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const at = local(e);
    pointers.current.set(e.pointerId, at);
    surface.current!.setPointerCapture(e.pointerId);
    if (pointers.current.size > 1) {
      press.current = null;
      return;
    }
    press.current = {
      ...at,
      moved: false,
      marker: placement ? null : markerAt(at.x, at.y),
      carrying: false,
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const at = local(e);
    const last = pointers.current.get(e.pointerId);
    if (!last) {
      if (placement && placementStyle === 'pointer') ghost.point = mapCamera.ground(at.x, at.y);
      const over = placement ? null : markerAt(at.x, at.y);
      setHovered(over?.id ?? null);
      surface.current!.dataset.over = over ? (canCarry(over) ? 'carry' : 'marker') : '';
      return;
    }
    if (pointers.current.size === 2) {
      const [other] = [...pointers.current].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
      const before = Math.hypot(last.x - other.x, last.y - other.y);
      const after = Math.hypot(at.x - other.x, at.y - other.y);
      const middle = { x: (at.x + other.x) / 2, y: (at.y + other.y) / 2 };
      if (after > 8 && before > 8) mapCamera.zoom(before / after, middle);
      mapCamera.drag((at.x - last.x) / 2, (at.y - last.y) / 2);
      pointers.current.set(e.pointerId, at);
      return;
    }
    pointers.current.set(e.pointerId, at);
    const p = press.current;
    if (!p) return;
    if (!p.moved) {
      if (Math.hypot(at.x - p.x, at.y - p.y) < DRAG_SLOP) return;
      p.moved = true;
      p.carrying = Boolean(p.marker && canCarry(p.marker));
      surface.current!.dataset.dragging = p.carrying ? 'carry' : 'pan';
    }
    if (p.carrying && p.marker) {
      const point = mapCamera.ground(at.x, at.y);
      if (point) moveTo(p.marker.kind, p.marker.id, point);
      return;
    }
    mapCamera.drag(at.x - last.x, at.y - last.y);
    if (placement && placementStyle === 'pointer') ghost.point = mapCamera.ground(at.x, at.y);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const had = pointers.current.delete(e.pointerId);
    delete surface.current!.dataset.dragging;
    const p = press.current;
    press.current = null;
    if (!had || !p || p.moved || e.type === 'pointercancel') return;
    if (placement) {
      const point = mapCamera.ground(p.x, p.y);
      if (point && placementStyle === 'pointer') placeAt(point);
      if (point && placementStyle === 'pin') ghost.point = point;
      return;
    }
    if (p.marker) return pick(p.marker);
    if (onEmptyClick) return onEmptyClick();
    if (useProto.getState().altitude === 'close') select(null);
  };

  useEffect(() => {
    const el = surface.current;
    if (!el) return;
    // Registered by hand because React's wheel listener cannot stop the page from zooming.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const box = el.getBoundingClientRect();
      const step = e.deltaMode === 1 ? e.deltaY * 18 : e.deltaY;
      mapCamera.zoom(Math.exp(Math.max(-90, Math.min(90, step)) * 0.0022), {
        x: e.clientX - box.left,
        y: e.clientY - box.top,
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const pan: Record<string, [number, number]> = {
      ArrowLeft: [70, 0],
      ArrowRight: [-70, 0],
      ArrowUp: [0, 70],
      ArrowDown: [0, -70],
    };
    if (pan[e.key]) {
      mapCamera.drag(...pan[e.key]);
      if (placement && placementStyle === 'pointer') ghost.point = null;
    } else if (e.key === '+' || e.key === '=') mapCamera.zoom(0.8);
    else if (e.key === '-') mapCamera.zoom(1.25);
    else if (e.key === '0') resetView();
    else if (e.key === 'Enter') {
      if (placement) placeAt(ghost.point ?? mapCamera.centre());
      else {
        const { left, right, top, bottom } = mapCamera.insets;
        const middle = {
          x: (left + mapCamera.size.w - right) / 2,
          y: (top + mapCamera.size.h - bottom) / 2,
        };
        const nearest = markers
          .map((m) => ({ m, spot: screenSpots.get(m.id) }))
          .filter((x) => x.spot)
          .sort(
            (a, b) =>
              Math.hypot(a.spot!.x - middle.x, a.spot!.y - middle.y) -
              Math.hypot(b.spot!.x - middle.x, b.spot!.y - middle.y),
          )[0];
        if (nearest) pick(nearest.m);
      }
    } else return;
    e.preventDefault();
  };

  return (
    <div
      ref={surface}
      className="map-surface"
      data-placing={placement ? '' : undefined}
      tabIndex={0}
      role="application"
      aria-label="Galaxy map. Arrow keys move, plus and minus zoom, zero shows the whole galaxy, Enter opens the nearest place."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={() => setHovered(null)}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => {
        e.preventDefault();
        if (!onMapMenu || useProto.getState().altitude === 'close') return;
        const at = local(e);
        const point = mapCamera.ground(at.x, at.y);
        if (point) {
          onMapMenu({
            clientX: e.clientX,
            clientY: e.clientY,
            point,
            marker: markerAt(at.x, at.y),
          });
        }
      }}
    >
      <Canvas
        className="map-canvas"
        camera={{ fov: FOV, near: 0.1, far: 3200, position: [0, 170, 0.2] }}
        dpr={[1, 2]}
        gl={{
          antialias: true,
          alpha: false,
          preserveDrawingBuffer: true,
          toneMapping: THREE.ACESFilmicToneMapping,
        }}
        style={{ pointerEvents: 'none' }}
      >
        <Backdrop theme={theme} />
        <Lights />
        {markers.map((marker) => (
          <MapMarker key={marker.id} marker={marker} />
        ))}
        {traffic && <Traffic anchors={systems} />}
        {(resolved ?? lastHero) && (
          <Hero key={heroOf((resolved ?? lastHero)!).id} resolved={(resolved ?? lastHero)!} />
        )}
        <Ghost centred={placementStyle === 'centre'} />
        {theme.streaks && <Streaks />}
        <Rig />
        <Projector markers={markers} labels={labels} reticle={reticle} />
      </Canvas>
      <div className="map-overlay" aria-hidden="true">
        <div ref={reticle} className="map-reticle">
          <span />
        </div>
        {markers.map((m) => (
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
            style={{ fontSize: labelSize(m.size), ['--mark' as string]: m.color }}
          >
            {m.name}
            {m.kind === 'fleet' && <small>{m.detail}</small>}
          </div>
        ))}
      </div>
      <div ref={veil} className="map-veil" aria-hidden="true" />
    </div>
  );
}

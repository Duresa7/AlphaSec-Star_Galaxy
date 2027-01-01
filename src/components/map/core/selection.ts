import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { Fleet, Planet, StarSystem } from '@/types';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxySelectionStore } from '@/store/galaxySelectionStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { hasPlanetModel, preloadPlanetModel } from '@/utils/planetModels';
import { getOpenPlanet } from '@/utils/places';

/** What someone has chosen on the map. */
export type Selection =
  { kind: 'system'; id: string; planetId?: string } | { kind: 'fleet'; id: string };

/** The same choice with its data. A system that is really one planet resolves to that planet. */
export type Resolved =
  | { kind: 'system'; system: StarSystem }
  | { kind: 'planet'; system: StarSystem; planet: Planet }
  | { kind: 'fleet'; fleet: Fleet };

const NOTHING = { selectedSystemId: null, selectedPlanetId: null, selectedFleetId: null };

/** The planets with a model of their own that opening this would show. */
function modelledPlanets(selection: Selection): Planet[] {
  const target = resolveSelection(selection);
  if (!target || target.kind === 'fleet') return [];
  const planets = target.kind === 'planet' ? [target.planet] : target.system.planets;
  return planets.filter((p) => hasPlanetModel(p.id));
}

/** Passing over a place says nothing. Staying on it this long does. */
const REST_MS = 100;

/**
 * Loads the model of a place someone rests on, as they are likely to open it next. Only ever one:
 * the others of a system wait until it is chosen. Returns how to call it off.
 */
export function loadSoon(selection: Selection) {
  const timer = window.setTimeout(() => {
    const [planet] = modelledPlanets(selection);
    if (planet) preloadPlanetModel(planet.id);
  }, REST_MS);
  return () => window.clearTimeout(timer);
}

/** Does so for the search result that Enter would open. */
export function useLoadSoon(selection: Selection | undefined) {
  const system = selection?.kind === 'system' ? selection : undefined;
  const id = system?.id;
  const planetId = system?.planetId;
  useEffect(() => (id ? loadSoon({ kind: 'system', id, planetId }) : undefined), [id, planetId]);
}

/**
 * Does so for the marker under the pointer. Returns how to call it off when a button goes down: a
 * click asks for the model by itself, and while the map is dragged, unpacking would hold it up.
 */
export function useLoadHovered() {
  const callOff = useRef<() => void>(undefined);
  // Listens by itself: the whole map would be drawn anew if it followed the pointer.
  useEffect(() => {
    const stop = useGalaxyUIStore.subscribe(({ hoveredId }, before) => {
      if (hoveredId === before.hoveredId) return;
      callOff.current?.();
      callOff.current = hoveredId ? loadSoon({ kind: 'system', id: hoveredId }) : undefined;
    });
    return () => {
      stop();
      callOff.current?.();
    };
  }, []);
  return useCallback(() => callOff.current?.(), []);
}

/** Chooses something without moving, or flies to it when `closeUp` is set. */
export function choose(selection: Selection, closeUp = isCloseUp()) {
  // The models get a head start while the map still shows the marker.
  for (const planet of modelledPlanets(selection)) preloadPlanetModel(planet.id);
  useGalaxySelectionStore.setState(
    selection.kind === 'fleet'
      ? { ...NOTHING, selectedFleetId: selection.id, viewMode: closeUp ? 'fleet' : 'topdown' }
      : {
          ...NOTHING,
          selectedSystemId: selection.id,
          selectedPlanetId: selection.planetId ?? null,
          viewMode: closeUp ? 'system' : 'topdown',
        },
  );
}

export const clearSelection = () =>
  useGalaxySelectionStore.setState({ ...NOTHING, viewMode: 'topdown' });

export const isCloseUp = () => useGalaxySelectionStore.getState().viewMode !== 'topdown';

/** Flies to whatever is chosen. */
export function flyToSelection() {
  const { selectedFleetId, selectedSystemId } = useGalaxySelectionStore.getState();
  if (selectedFleetId) useGalaxySelectionStore.setState({ viewMode: 'fleet' });
  else if (selectedSystemId) useGalaxySelectionStore.setState({ viewMode: 'system' });
}

/** Back to the map, keeping what was chosen. */
export const backToMap = () => useGalaxySelectionStore.setState({ viewMode: 'topdown' });

export function showWholeGalaxy() {
  backToMap();
  useGalaxySelectionStore.getState().requestCameraReset();
}

export const zoomIn = () => useGalaxySelectionStore.getState().requestZoom(-1);
export const zoomOut = () => useGalaxySelectionStore.getState().requestZoom(1);

function resolve(
  systems: StarSystem[],
  fleets: Fleet[],
  systemId: string | null,
  planetId: string | null,
  fleetId: string | null,
): Resolved | null {
  if (fleetId) {
    const fleet = fleets.find((f) => f.id === fleetId);
    return fleet ? { kind: 'fleet', fleet } : null;
  }
  const system = systems.find((s) => s.id === systemId);
  if (!system) return null;
  const planet = getOpenPlanet(system, planetId);
  return planet ? { kind: 'planet', system, planet } : { kind: 'system', system };
}

export function resolveSelection(selection: Selection): Resolved | null {
  const { systems, fleets } = useGalaxyDataStore.getState();
  return selection.kind === 'fleet'
    ? resolve(systems, fleets, null, null, selection.id)
    : resolve(systems, fleets, selection.id, selection.planetId ?? null, null);
}

export function useResolved(): Resolved | null {
  const systems = useGalaxyDataStore((s) => s.systems);
  const fleets = useGalaxyDataStore((s) => s.fleets);
  const systemId = useGalaxySelectionStore((s) => s.selectedSystemId);
  const planetId = useGalaxySelectionStore((s) => s.selectedPlanetId);
  const fleetId = useGalaxySelectionStore((s) => s.selectedFleetId);
  return useMemo(
    () => resolve(systems, fleets, systemId, planetId, fleetId),
    [systems, fleets, systemId, planetId, fleetId],
  );
}

export const useCloseUp = () => useGalaxySelectionStore((s) => s.viewMode !== 'topdown');

/** The id of the marker that stands for this on the map. */
export const markerIdOf = (r: Resolved) => (r.kind === 'fleet' ? r.fleet.id : r.system.id);
export const idOf = (r: Resolved) =>
  r.kind === 'fleet' ? r.fleet.id : r.kind === 'planet' ? r.planet.id : r.system.id;
export const nameOf = (r: Resolved) =>
  r.kind === 'fleet' ? r.fleet.name : r.kind === 'planet' ? r.planet.name : r.system.name;
export const factionOf = (r: Resolved) =>
  r.kind === 'fleet' ? r.fleet.faction : r.kind === 'planet' ? r.planet.faction : r.system.faction;
export const isCustom = (r: Resolved) =>
  Boolean(r.kind === 'fleet' ? r.fleet.isCustom : r.system.isCustom);

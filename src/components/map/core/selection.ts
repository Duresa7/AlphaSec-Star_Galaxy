import { useMemo } from 'react';
import type { Fleet, Planet, StarSystem } from '@/types';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxySelectionStore } from '@/store/galaxySelectionStore';
import { getOpenPlanet } from '@/utils/places';

/** What someone has chosen on the map. */
export type Selection =
  | { kind: 'system'; id: string; planetId?: string }
  | { kind: 'fleet'; id: string };

/** The same choice with its data. A system that is really one planet resolves to that planet. */
export type Resolved =
  | { kind: 'system'; system: StarSystem }
  | { kind: 'planet'; system: StarSystem; planet: Planet }
  | { kind: 'fleet'; fleet: Fleet };

const NOTHING = { selectedSystemId: null, selectedPlanetId: null, selectedFleetId: null };

/** Chooses something without moving, or flies to it when `closeUp` is set. */
export function choose(selection: Selection, closeUp = isCloseUp()) {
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
/** The glossary's word for it. A custom system is always the planet someone made. */
export const wordFor = (r: Resolved) => r.kind;

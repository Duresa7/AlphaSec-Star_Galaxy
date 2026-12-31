import { useMemo } from 'react';
import type { FactionConfig, Fleet, StarSystem } from '@/types';
import {
  DEFAULT_TOPDOWN_FLEET_MARKER_SIZE,
  DEFAULT_TOPDOWN_SYSTEM_MARKER_SIZE,
  TOPDOWN_SYSTEM_MARKER_SIZE_BY_IMPORTANCE,
} from '@/config/topDownMarkerConfig';
import { standingOf } from '@/config/majorPlaces';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { useFactionStore } from '@/store/factionStore';
import { count } from '../core/text';
import { fleetPicture, planetPicture, type MarkerKind, type MarkerPicture } from './markerPictures';

export interface Marker {
  id: string;
  kind: MarkerKind;
  name: string;
  /** Second line of a fleet's label. */
  detail: string;
  color: string;
  size: number;
  x: number;
  z: number;
  custom: boolean;
  /** Higher wins when two labels want the same space. */
  weight: number;
  /** How major a place it is, 0 for all others. */
  standing: number;
  contested: boolean;
  /** Someone gave its planet a look of its own, which it has on every screen. */
  designed: boolean;
  /** What it shows close by. Null for a system without planets. */
  picture: MarkerPicture | null;
  system?: StarSystem;
}

export interface ScreenSpot {
  x: number;
  y: number;
  r: number;
  /** How far from its middle a press still counts. */
  reach: number;
}

/** Where every marker sits on screen right now. Written once a frame, read by the pointer code. */
export const screenSpots = new Map<string, ScreenSpot>();
export const labelBoxes = new Map<string, { x: number; y: number; w: number; h: number }>();

/** The spot of whatever is being placed, in the same map as the markers. */
export const LANDING_SPOT = 'landing';

export const systemMarkerSize = (system: StarSystem) =>
  system.markerSize ??
  TOPDOWN_SYSTEM_MARKER_SIZE_BY_IMPORTANCE[system.importance] ??
  DEFAULT_TOPDOWN_SYSTEM_MARKER_SIZE;

export const fleetMarkerSize = (fleet: Fleet) =>
  fleet.markerSize ?? DEFAULT_TOPDOWN_FLEET_MARKER_SIZE;

/** A planet that is a place of its own passes its controller on to its marker. */
export const markerFaction = (system: StarSystem) =>
  system.planets.length === 1 ? system.planets[0].faction : system.faction;

export function systemMarkerColor(system: StarSystem, factionColor: (id: string) => string) {
  return (
    system.planets[0]?.customColor ||
    (system.isCustom && system.customColor) ||
    factionColor(markerFaction(system))
  );
}

const colorLookup = (factions: FactionConfig[]) => {
  const byId = new Map(factions.map((f) => [f.id, f.markerColor]));
  return (id: string) => byId.get(id) ?? '#808080';
};

export function useMarkers(charted: boolean): Marker[] {
  const systems = useGalaxyDataStore((s) => s.systems);
  const fleets = useGalaxyDataStore((s) => s.fleets);
  const factions = useFactionStore((s) => s.factions);
  const filters = useGalaxyUIStore((s) => s.factionFilters);
  const showFleets = useGalaxyUIStore((s) => s.showFleets);
  return useMemo(() => {
    if (!charted) return [];
    const colorOf = colorLookup(factions);
    const shown = (faction: string) => filters[faction] !== false;
    const markers: Marker[] = systems
      .filter((system) => shown(markerFaction(system)))
      .map((system) => {
        const size = systemMarkerSize(system);
        return {
          id: system.id,
          kind: 'system',
          name: system.name,
          detail: '',
          color: systemMarkerColor(system, colorOf),
          size,
          x: system.position.x,
          z: system.position.z,
          custom: Boolean(system.isCustom),
          weight: size + (system.importance === 'capital' ? 10 : 0),
          standing: standingOf(system),
          contested: markerFaction(system) === 'contested',
          designed: Boolean(system.planets[0]?.appearance),
          picture: system.planets[0] ? planetPicture(system.planets[0]) : null,
          system,
        };
      });
    if (!showFleets) return markers;
    for (const fleet of fleets) {
      if (!shown(fleet.faction)) continue;
      const size = fleetMarkerSize(fleet);
      markers.push({
        id: fleet.id,
        kind: 'fleet',
        name: fleet.name,
        detail: count(fleet.shipCount, 'ship'),
        color: colorOf(fleet.faction),
        size,
        x: fleet.position.x,
        z: fleet.position.z,
        custom: Boolean(fleet.isCustom),
        // After the planets around it, which are what people find their way by.
        weight: size * 1.5,
        standing: 0,
        contested: fleet.faction === 'contested',
        designed: false,
        picture: fleetPicture(fleet),
      });
    }
    return markers;
  }, [systems, fleets, factions, filters, showFleets, charted]);
}

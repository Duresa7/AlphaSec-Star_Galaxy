import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from 'react';
import type { Fleet, ShipModelType } from '@/types';
import { shipCatalog } from '@/data/shipCatalog';
import { useFactionStore } from '@/store/factionStore';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { escortModels } from '@/utils/fleetComposition';
import { useFaction } from '../core/hooks';
import { choose, markerIdOf, type Resolved } from '../core/selection';
import { frameListeners, mapView } from '../scene/mapView';
import { openAtOnce, WIDE } from './direction';
import { pointed } from './shipSpots';

export const useTone = (faction: string) => {
  const { barColor } = useFaction(faction);
  return { ['--tone' as string]: barColor } as CSSProperties;
};

/** True from the moment the camera is nearly there until it leaves. */
export function useArrived(resolved: Resolved) {
  const id = markerIdOf(resolved);
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    const follow = () => {
      const { placeId, remaining } = mapView;
      setArrived(Boolean(placeId?.startsWith(id)) && remaining < 0.25);
    };
    frameListeners.add(follow);
    return () => void frameListeners.delete(follow);
  }, [id]);
  return arrived;
}

export interface RosterEntry {
  key: string;
  name: string;
  shipClass: string;
  quantity: number;
  /** The kind of ship that stands for it in the scene, if any does. */
  type: ShipModelType | null;
  still: string | null;
  leads: boolean;
}

export function useRoster(fleet: Fleet): RosterEntry[] {
  return useMemo(() => {
    const inScene = new Set([
      fleet.modelType,
      ...escortModels(fleet.composition ?? [], fleet.modelType),
    ]);
    return (fleet.composition ?? []).map((e, i) => {
      const ship = shipCatalog.find((s) => s.id === e.catalogId);
      const type = ship && inScene.has(ship.modelType) ? ship.modelType : null;
      return {
        key: `${i}-${e.catalogId}`,
        name: e.name || ship?.name || 'Unnamed ship',
        shipClass: e.shipClass,
        quantity: e.quantity,
        type,
        still: ship?.still ?? null,
        leads: ship?.modelType === fleet.modelType,
      };
    });
  }, [fleet.composition, fleet.modelType]);
}

/** While a readout is pointed at, its ships are marked in the scene. */
export const pointsAt = (type: ShipModelType | null) => ({
  onPointerEnter: () => void (pointed.type = type),
  onPointerLeave: () => void (pointed.type = null),
});

export const count = (n: number) => (Number.isFinite(n) ? n.toLocaleString('en-US') : '?');

/** Sets the colour of a side for what is drawn outside this folder: the builders. */
export function useBuilderTone(view: string, faction: string | null) {
  const color = useFactionStore((s) => s.factions.find((f) => f.id === faction)?.barColor);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.shipView = view;
    if (color) root.style.setProperty('--tone', color);
    return () => {
      delete root.dataset.shipView;
      root.style.removeProperty('--tone');
    };
  }, [view, color]);
}

let opened = false;
/** Opens what the address asks for, once, as soon as it is there. */
export function useOpenAtOnce() {
  const id = openAtOnce();
  const ready = useGalaxyDataStore(
    (s) => s.fleets.some((f) => f.id === id) || s.systems.some((x) => x.id === id),
  );
  useEffect(() => {
    if (!ready || !id || opened) return;
    opened = true;
    const fleet = useGalaxyDataStore.getState().fleets.some((f) => f.id === id);
    choose({ kind: fleet ? 'fleet' : 'system', id }, true);
  }, [ready, id]);
}

const wide = window.matchMedia(WIDE);
/** Room for something on both sides of the ships. */
export const useWide = () =>
  useSyncExternalStore(
    (notify) => {
      wide.addEventListener('change', notify);
      return () => wide.removeEventListener('change', notify);
    },
    () => wide.matches,
  );

import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { mapCamera, type Insets } from '../scene/camera';
import { listChanges, resolve, setUiHidden, undo, useProto } from '../core/store';

function useMedia(query: string) {
  return useSyncExternalStore(
    (notify) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', notify);
      return () => media.removeEventListener('change', notify);
    },
    () => window.matchMedia(query).matches,
  );
}

export const useIsPhone = () => useMedia('(max-width: 760px)');

/** Tells the camera which edges of the screen are covered, so it frames things in what is left. */
export function useInsets({ left, right, top, bottom }: Insets) {
  useLayoutEffect(() => {
    mapCamera.setInsets({ left, right, top, bottom });
  }, [left, right, top, bottom]);
}

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/** Shortcuts every version shares. Escape goes one step back, whatever that is right now. */
export function useMapKeys({ onSearch, onEscape }: { onSearch: () => void; onEscape: () => void }) {
  const latest = useRef({ onSearch, onEscape });
  useEffect(() => {
    latest.current = { onSearch, onEscape };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'k') latest.current.onSearch();
      else if (key === 'escape') latest.current.onEscape();
      else if (typing(e.target)) return;
      else if (mod && key === 'z') {
        if (useProto.getState().role === 'admin') undo();
      } else if (mod || e.altKey) return;
      else if (key === '/') latest.current.onSearch();
      else if (key === 'h') setUiHidden(!useProto.getState().uiHidden);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function useResolved() {
  const systems = useProto((s) => s.systems);
  const fleets = useProto((s) => s.fleets);
  const selection = useProto((s) => s.selection);
  return useMemo(
    () => resolve({ systems, fleets, factions: [], year: 0 }, selection),
    [systems, fleets, selection],
  );
}

export function useChanges() {
  const systems = useProto((s) => s.systems);
  const fleets = useProto((s) => s.fleets);
  const factions = useProto((s) => s.factions);
  const year = useProto((s) => s.year);
  const saved = useProto((s) => s.saved);
  return useMemo(
    () => listChanges({ systems, fleets, factions, year, saved }),
    [systems, fleets, factions, year, saved],
  );
}

export interface FactionStat {
  id: string;
  label: string;
  color: string;
  markerColor: string;
  builtin: boolean;
  planets: number;
  fleets: number;
  ships: number;
}

export function useFactionStats(): FactionStat[] {
  const systems = useProto((s) => s.systems);
  const fleets = useProto((s) => s.fleets);
  const factions = useProto((s) => s.factions);
  return useMemo(() => {
    const stats = new Map(
      factions.map((f) => [
        f.id,
        {
          id: f.id,
          label: f.label,
          color: f.barColor,
          markerColor: f.markerColor,
          builtin: f.isBuiltin,
          planets: 0,
          fleets: 0,
          ships: 0,
        },
      ]),
    );
    for (const system of systems) {
      for (const planet of system.planets) {
        const row = stats.get(planet.faction);
        if (row) row.planets++;
      }
    }
    for (const fleet of fleets) {
      const row = stats.get(fleet.faction);
      if (!row) continue;
      row.fleets++;
      row.ships += fleet.shipCount;
    }
    return [...stats.values()];
  }, [systems, fleets, factions]);
}

export function useFaction(id: string) {
  const factions = useProto((s) => s.factions);
  return (
    factions.find((f) => f.id === id) ?? {
      id,
      label: 'Unknown',
      markerColor: '#808080',
      barColor: '#808080',
      sortOrder: 99,
      isBuiltin: true,
    }
  );
}

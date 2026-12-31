import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useIsPresent } from 'framer-motion';
import type { Planet } from '@/types';
import { useRole } from '@/hooks/useRole';
import { UNKNOWN_ICON } from '@/data/factionIcons';
import { useFactionStore } from '@/store/factionStore';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { whyLocked, type Target } from '@/store/mapLocks';
import { sharesOf } from '@/utils/factionControl';
import { mapView, reframe, type Insets } from '../scene/mapView';
import { lockOf, undo } from './actions';
import { LOOKS, lookFor } from './look';
import { unknownFaction } from './text';

export type LoadState = 'loading' | 'failed' | 'ready';

function useMedia(query: string) {
  const subscribe = useCallback(
    (notify: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', notify);
      return () => media.removeEventListener('change', notify);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

export const useIsPhone = () => useMedia('(max-width: 760px)');

/** The look on screen and the ones there are to choose from, which on a phone leaves out Classic. */
export function useLooks() {
  const phone = useIsPhone();
  const look = useGalaxyUIStore((s) => s.look);
  return {
    look: lookFor(look, phone),
    looks: LOOKS.filter(({ id }) => lookFor(id, phone) === id),
  };
}

/** On phones and tablets the markers stay simple signs. */
export const usePlainMarkers = () => useMedia('(max-width: 760px), (hover: none)');

const onResize = (notify: () => void) => {
  window.addEventListener('resize', notify);
  return () => window.removeEventListener('resize', notify);
};

export const useScreenHeight = () => useSyncExternalStore(onResize, () => window.innerHeight);
export const useScreenWidth = () => useSyncExternalStore(onResize, () => window.innerWidth);

/** Too low for the map and a full set of controls, such as a phone held sideways. */
export const useIsLow = () => useMedia('(max-height: 480px)');

/**
 * Tells the camera which edges of the screen are covered. The picture only shifts when `shift`
 * is set and those edges change. Otherwise it waits until the camera next sets off somewhere, so
 * that hiding the interface or changing its look leaves the galaxy where it was.
 */
export function useInsets({ left, right, top, bottom, lip }: Insets, shift: boolean) {
  const last = useRef('');
  useLayoutEffect(() => {
    mapView.insets = { left, right, top, bottom, lip };
    const edges = [left, right, top, bottom].join();
    if (shift && last.current && last.current !== edges) reframe();
    last.current = edges;
  }, [left, right, top, bottom, lip, shift]);
}

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/** Shortcuts all looks share. Escape goes one step back, whatever that is right now. */
export function useMapKeys(handlers: { onSearch: () => void; onEscape: () => void }) {
  const { isAdmin } = useRole();
  // A look that is fading out no longer answers.
  const present = useIsPresent();
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => {
    if (!present) return;
    const onKey = (e: KeyboardEvent) => {
      const ui = useGalaxyUIStore.getState();
      if (e.defaultPrevented || (ui.builder && isAdmin) || ui.question) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'k') latest.current.onSearch();
      else if (key === 'escape') latest.current.onEscape();
      else if (typing(e.target)) return;
      else if (mod && key === 'z' && !e.shiftKey) {
        if (isAdmin) undo();
      } else if (mod || e.altKey) return;
      else if (key === '/') latest.current.onSearch();
      else if (key === 'h') ui.setUiHidden(!ui.uiHidden);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [present, isAdmin]);
}

const UNKNOWN_COLOR = '#808080';

/** A faction by its ID. One that is not in the list says so instead of passing for another. */
export function useFaction(id: string) {
  return (
    useFactionStore((s) => s.factions.find((f) => f.id === id)) ?? {
      label: unknownFaction(id),
      markerColor: UNKNOWN_COLOR,
      barColor: UNKNOWN_COLOR,
      icon: UNKNOWN_ICON.id,
    }
  );
}

/** Everyone with a share of a planet, including factions that are no longer in the list. */
export function useHolders(planet: Pick<Planet, 'faction' | 'factionControl'>) {
  const factions = useFactionStore((s) => s.factions);
  return sharesOf(planet).map(([id, share]) => {
    const at = factions.findIndex((f) => f.id === id);
    const { label, barColor, icon } = factions[at] ?? {
      label: unknownFaction(id),
      barColor: UNKNOWN_COLOR,
      icon: UNKNOWN_ICON.id,
    };
    return { id, share, label, icon, barColor, order: at < 0 ? factions.length : at };
  });
}

export function useFactionStats() {
  const systems = useGalaxyDataStore((s) => s.systems);
  const fleets = useGalaxyDataStore((s) => s.fleets);
  const factions = useFactionStore((s) => s.factions);
  return useMemo(() => {
    const stats = useGalaxyDataStore.getState().getFactionStats();
    return factions.map((f) => {
      const { planets, fleets, shipUnits } = stats[f.id] ?? { planets: 0, fleets: 0, shipUnits: 0 };
      return { ...f, planets, fleets, ships: shipUnits };
    });
    // The totals are read from the store, which these two are part of.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [systems, fleets, factions]);
}

/** A look opens on a faction form that was being filled in, so nothing seems lost. */
export function isEditingFactions() {
  const { open, edited, requests } = useGalaxyUIStore.getState().factionForms;
  return open !== null && (open in edited || open in requests);
}

export const useHiddenFactions = () =>
  useGalaxyUIStore((s) => Object.values(s.factionFilters).some((shown) => !shown));

/** A save is usually over before this, and then nothing has to be said about it. */
const NOTICEABLE_MS = 600;

/** Why this cannot be changed just now. Null when it can, or will be able to in a moment. */
export function useLockNote(target: Target | undefined) {
  const locked = useGalaxyDataStore((s) => target && lockOf(target, s));
  const [slow, setSlow] = useState(false);
  const isLocked = Boolean(locked);
  useEffect(() => {
    if (!isLocked) return;
    const timer = window.setTimeout(() => setSlow(true), NOTICEABLE_MS);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [isLocked]);
  return locked && (slow || locked.lock === 'checking') ? whyLocked(locked) : null;
}

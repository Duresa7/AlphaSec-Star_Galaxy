import {
  lazy,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { AnimatePresence, motion, useIsPresent } from 'framer-motion';
import type { MapLook } from '@/types';
import { useRole } from '@/hooks/useRole';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { workOwner } from '@/store/unsavedWork';
import { arrive, clearArrival, useArrival, useWaiting } from '@/components/map/arrival/arrival';
import { MapScene } from '@/components/map/scene/MapScene';
import { TITLE } from '@/components/map/core/account';
import { leaveMap, resumeEditing, stopEditing } from '@/components/map/core/actions';
import { OutOfDate, QuestionHost, ToastHost } from '@/components/map/core/overlays';
import { Tooltips } from '@/components/map/core/Tooltips';
import { clearSelection, useCloseUp, useResolved } from '@/components/map/core/selection';
import { startOver } from '@/components/map/scene/mapView';
import { onceDrawn } from '@/components/map/scene/onScreen';
import { useIsPhone, type LoadState } from '@/components/map/core/hooks';
import { lookFor, type LookProps } from '@/components/map/core/look';
import { finishTyping, onceFieldsAreGone } from '@/components/map/core/useDraft';
import { useSharedMap } from '@/components/map/core/useSharedMap';
import { warnAboutUnsavedChanges } from '@/components/map/core/unsaved';
import '@/components/map/core/base.css';

const TOUR_STORAGE_KEY = 'map_tour_completed';
/** The tour of the map before there were several looks, which showed much the same as Classic. */
const OLD_TOUR_STORAGE_KEY = 'onboarding_tour_completed';
const TOUR_DELAY_MS = 800;

// Only the look in use is needed to begin with. The rest follows once the map is there, because an
// update of the site takes the old files away from tabs that are still open.
const parts = {
  classic: () => import('@/components/map/classic/Classic'),
  modern: () => import('@/components/map/modern/Modern'),
  console: () => import('@/components/map/console/Console'),
  builder: () => import('@/components/map/builders/Builder'),
};
const LOOKS = {
  classic: lazy(parts.classic),
  modern: lazy(parts.modern),
  console: lazy(parts.console),
};
const Builder = lazy(parts.builder);
const PARTS_DELAY_MS = 3000;
const LOOK_FADE_MS = 180;

const LOOK_CLASS: Record<MapLook, string> = { classic: 'cls', modern: 'mod', console: 'con' };

warnAboutUnsavedChanges();

function hasSeenTour() {
  const seen = (key: string) => window.localStorage.getItem(key) === 'true';
  const classic = useGalaxyUIStore.getState().look === 'classic';
  return seen(TOUR_STORAGE_KEY) || (classic && seen(OLD_TOUR_STORAGE_KEY));
}

function useLoadState(): LoadState {
  const isLoading = useGalaxyDataStore((s) => s.isLoading);
  const loadError = useGalaxyDataStore((s) => s.loadError);
  // Once the map has been on screen it stays there. A later failure shows in the save bar.
  const [arrived, setArrived] = useState(false);
  if (!arrived && !isLoading && !loadError) setArrived(true);
  return arrived ? 'ready' : loadError ? 'failed' : 'loading';
}

/** One look over the map. Two of them cross for a moment when the look changes. */
function Interface({
  look,
  onDrawn,
  ...props
}: { look: MapLook; onDrawn: () => void } & LookProps) {
  const Look = LOOKS[look];
  const present = useIsPresent();
  // What a look draws first is already in place, so nothing makes an entrance of its own.
  // It goes by the clock: the first look of all has no fade that could say when it is over.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(true), LOOK_FADE_MS);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(onDrawn, [onDrawn]);
  return (
    <motion.div
      className={`map-look ${LOOK_CLASS[look]}`}
      data-settled={settled ? '' : undefined}
      inert={!present}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: LOOK_FADE_MS / 1000, ease: 'linear' }}
    >
      <Look {...props} />
    </motion.div>
  );
}

export function MapPage() {
  useSharedMap();
  const load = useLoadState();
  const { isAdmin } = useRole();
  const chosen = useGalaxyUIStore((s) => s.look);
  const wanted = lookFor(chosen, useIsPhone());
  // The current look stays until the other one has been downloaded.
  const look = useDeferredValue(wanted);
  const builder = useGalaxyUIStore((s) => s.builder);

  // The first view is framed once, under the loading screen, when both the planets and the
  // interface around them are known.
  const [drawn, setDrawn] = useState(false);
  const onDrawn = useCallback(() => setDrawn(true), []);
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    if (!drawn || load === 'loading') return;
    startOver();
    return onceDrawn((map) => {
      arrive(map);
      setArrived(true);
    });
  }, [drawn, load]);
  useWaiting(arrived ? null : 2);
  const covered = useArrival((s) => s.screen !== null);
  // The ending belongs to the map. It does not go on over another page.
  useEffect(
    () => () => {
      if (useArrival.getState().map) clearArrival();
    },
    [],
  );

  useEffect(() => {
    if (load !== 'ready') return;
    const timer = window.setTimeout(() => {
      for (const part of Object.values(parts)) part().catch(() => {});
    }, PARTS_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [load]);

  const [tour, setTour] = useState(false);
  useEffect(() => {
    if (load !== 'ready' || covered || hasSeenTour()) return;
    const timer = window.setTimeout(() => setTour(true), TOUR_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [load, covered]);
  const onTour = useCallback((running: boolean) => {
    if (!running) window.localStorage.setItem(TOUR_STORAGE_KEY, 'true');
    setTour(running);
  }, []);

  // What was open can disappear, through an undo or because someone else deleted it.
  const closeUp = useCloseUp();
  const resolved = useResolved();
  const lost = closeUp && !resolved && load === 'ready';
  useEffect(() => {
    if (lost) clearSelection();
  }, [lost]);

  // Before anything is drawn, so that no form is ever seen by someone who may not use it.
  const wasAdmin = useRef(false);
  useLayoutEffect(() => {
    // What was being typed joins the work that waits, but only that of the same person.
    if (!isAdmin && wasAdmin.current) finishTyping();
    wasAdmin.current = isAdmin;
    if (isAdmin) return;
    stopEditing();
    return resumeEditing;
  }, [isAdmin]);

  // Half-finished work does not follow someone to another page. It waits here, together with what
  // was being typed when the map was taken away. Nobody else gets that, nor who chose to sign out.
  useLayoutEffect(() => {
    const owner = workOwner();
    return () =>
      onceFieldsAreGone(() => {
        if (workOwner() === owner) finishTyping();
        leaveMap();
      });
  }, []);

  return (
    <div className={`map-root ${LOOK_CLASS[look]}`}>
      <h1 className="sr-only">{TITLE} Galaxy Map</h1>
      <MapScene look={look} charted={load === 'ready'} />
      <Suspense fallback={null}>
        <AnimatePresence initial={false}>
          <Interface
            key={look}
            look={look}
            load={load}
            onDrawn={onDrawn}
            onRetry={() => void useGalaxyDataStore.getState().initializeData()}
            tour={tour}
            onTour={onTour}
          />
        </AnimatePresence>
      </Suspense>
      <ToastHost />
      <Tooltips />
      {load === 'ready' && <OutOfDate />}
      <Suspense fallback={null}>
        <AnimatePresence>
          {builder && isAdmin && load === 'ready' && <Builder key="builder" builder={builder} />}
        </AnimatePresence>
      </Suspense>
      <QuestionHost />
    </div>
  );
}

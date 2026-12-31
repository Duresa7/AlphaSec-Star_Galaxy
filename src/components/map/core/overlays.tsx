import { useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';
import { useRole } from '@/hooks/useRole';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { frameListeners, mapView } from '../scene/mapView';
import { switchLook, undoDeletion } from './actions';
import { Dialog } from './Dialog';
import { FactionIcon } from './FactionIcon';
import { IconButton } from './fields';
import { useFaction, useLooks } from './hooks';
import { factionOf, isCloseUp, markerIdOf, nameOf, type Resolved } from './selection';
import { Translation } from './Translation';

const TOAST_MS = 4200;
const TOAST_UNDO_MS = 7000;
/** What a longer message takes to read. */
const MS_PER_LETTER = 110;

export function ToastHost() {
  const toast = useGalaxyUIStore((s) => s.toast);
  const dismiss = useGalaxyUIStore((s) => s.dismissToast);
  const [paused, setPaused] = useState(false);
  const [last, setLast] = useState(toast);
  if (toast && toast !== last) setLast(toast);
  // Only while that very deletion can still be taken back.
  const deletion = last?.undo;
  const canUndo = useGalaxyDataStore((s) => Boolean(deletion && s.canUndoDeletion(deletion)));
  useEffect(() => {
    if (!toast || paused) return;
    const timer = window.setTimeout(
      dismiss,
      Math.max(toast.undo ? TOAST_UNDO_MS : TOAST_MS, toast.message.length * MS_PER_LETTER),
    );
    return () => window.clearTimeout(timer);
  }, [toast, paused, dismiss]);
  return (
    <div
      className="p-toast"
      role="status"
      data-open={toast ? '' : undefined}
      inert={!toast}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
    >
      <span>{last?.message}</span>
      {deletion && canUndo && (
        <button type="button" className="p-link" onClick={() => undoDeletion(deletion)}>
          Undo
        </button>
      )}
      <IconButton label="Dismiss" onClick={dismiss}>
        <X aria-hidden="true" />
      </IconButton>
    </div>
  );
}

/** While nothing new arrives. The bar of unsaved work says so itself when it is more serious. */
export function OutOfDate() {
  const shown = useGalaxyDataStore((s) => s.outOfDate && !s.loadError);
  return (
    <div className="p-stale" role="status" data-open={shown ? '' : undefined}>
      {shown && 'Reconnecting. What you see may be out of date.'}
    </div>
  );
}

/** Asks before something that cannot be taken back. */
export function QuestionHost() {
  const question = useGalaxyUIStore((s) => s.question);
  const setQuestion = useGalaxyUIStore((s) => s.setQuestion);
  return (
    <AnimatePresence>
      {question && (
        <Dialog
          label={question.title}
          className="p-question"
          closeBeside
          onClose={() => setQuestion(null)}
        >
          <h2 className="p-heading">{question.title}</h2>
          <p>{question.body}</p>
          <footer>
            <button
              type="button"
              className="p-button"
              data-autofocus
              onClick={() => setQuestion(null)}
            >
              Go back
            </button>
            <button
              type="button"
              className="p-button p-danger"
              onClick={() => {
                setQuestion(null);
                question.onConfirm();
              }}
            >
              {question.confirm}
            </button>
          </footer>
        </Dialog>
      )}
    </AnimatePresence>
  );
}

/** Share of the view the camera may still have to cross when a title appears. */
const NEARLY_THERE = 0.25;

/** The camera names a planet by its system and itself, and a fleet by itself. */
const isAt = (id: string) => mapView.placeId === id || mapView.placeId?.startsWith(`${id}/`);

/**
 * The name of a planet, system or fleet, shown as the camera reaches it. It follows the camera
 * and not a clock: leave early and it never appears, and it always names the place you are at.
 */
export function ArrivalTitle({ resolved }: { resolved: Resolved | null }) {
  const [arrived, setArrived] = useState<string | null>(null);
  const [shown, setShown] = useState<{ name: string; faction: string } | null>(null);
  const id = resolved ? markerIdOf(resolved) : null;
  const live = useRef(arrived);
  useEffect(() => {
    const follow = () => {
      // Named by the camera, so a place that was left counts as left in the same frame.
      const here =
        id && isCloseUp() && isAt(id) && mapView.remaining < NEARLY_THERE ? mapView.placeId : null;
      if (here === live.current) return;
      live.current = here;
      setArrived(here);
    };
    frameListeners.add(follow);
    return () => void frameListeners.delete(follow);
  }, [id]);

  const name = resolved ? nameOf(resolved) : '';
  const faction = resolved ? factionOf(resolved) : '';
  // While it leaves, it keeps the words it had.
  if (arrived && (shown?.name !== name || shown.faction !== faction)) setShown({ name, faction });
  const sign = useFaction(shown?.faction ?? '');
  return (
    <div className="map-arrival" data-open={arrived ? '' : undefined} aria-hidden="true">
      <strong>{shown?.name}</strong>
      <span>
        <FactionIcon faction={sign} large />
        {sign.label}
      </span>
      {arrived && <Translation key={arrived} />}
    </div>
  );
}

/** Switches the interface over the map. Everything else stays as it is. */
export function LookPicker() {
  const { look, looks } = useLooks();
  const { isAdmin } = useRole();
  return (
    <div className="p-looks" role="group" aria-label="Map style">
      {looks.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          aria-pressed={look === id}
          onClick={() => id !== look && switchLook(id, isAdmin)}
        >
          <i data-look={id} aria-hidden="true" />
          <span>{name}</span>
        </button>
      ))}
    </div>
  );
}

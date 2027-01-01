import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { clearArrival, useArrival } from './arrival';
import { Drawing } from './Drawing';
import { shipsScreen, type Screen } from './screens';
import { Ships } from './Ships';
import './loading.css';

const LATE_MS = 8000;
/** No ending takes this long. A screen that hangs is taken away, so that the map can be used. */
const STUCK_MS = 6000;

function Plain() {
  const ready = useArrival((s) => s.map !== null);
  useEffect(() => {
    if (ready) clearArrival();
  }, [ready]);
  return <div className="ld-plain" />;
}

function Show({ screen, onLeaving }: { screen: Screen; onLeaving: () => void }) {
  // Not every graphics card can draw. The pictures always work.
  const [instead, setInstead] = useState<Screen>();
  const failed = useCallback(() => setInstead(shipsScreen()), []);
  const shown = instead ?? screen;
  if (shown.kind === 'plain') return <Plain />;
  if (shown.kind === 'ships') return <Ships picture={shown.picture} onLeaving={onLeaving} />;
  return <Drawing key={shown.kind} scene={shown.kind} onLeaving={onLeaving} onFailed={failed} />;
}

function Screenful({ screen }: { screen: Screen }) {
  const ready = useArrival((s) => s.map !== null);
  const [late, setLate] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const leave = useCallback(() => {
    setLeaving(true);
    useArrival.setState({ opening: true });
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => setLate(true), LATE_MS);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(clearArrival, STUCK_MS);
    return () => window.clearTimeout(timer);
  }, [ready]);
  // The map comes towards whoever leaves hyperspace.
  useEffect(() => {
    if (!leaving || screen.kind !== 'hyperspace') return;
    const { dataset } = document.documentElement;
    dataset.arriving = '';
    return () => void delete dataset.arriving;
  }, [leaving, screen.kind]);
  return (
    <motion.div
      className="ld-screen"
      role="status"
      aria-label="Loading the galaxy map"
      data-leaving={leaving ? '' : undefined}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
    >
      <Show screen={screen} onLeaving={leave} />
      {late && !ready && <p className="ld-late">Still loading</p>}
    </motion.div>
  );
}

/**
 * The one loading screen on the way to the map. It stands beside the pages, so that it goes on
 * without a break while signing in, opening the page and loading the planets follow each other.
 */
export function LoadingScreen() {
  const screen = useArrival((s) => s.screen);
  const visit = useArrival((s) => s.visit);
  return <AnimatePresence>{screen && <Screenful key={visit} screen={screen} />}</AnimatePresence>;
}

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type ComponentProps,
} from 'react';
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  type HTMLMotionProps,
  type MotionStyle,
} from 'framer-motion';
import { Link } from 'react-router';
import { Command } from 'cmdk';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  Flag,
  Hammer,
  HelpCircle,
  Home,
  Layers,
  LogOut,
  Menu,
  MessageSquareText,
  Move,
  Navigation,
  Rocket,
  Search,
  Settings,
  SlidersHorizontal,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { FleetDraft, Placement, PlanetDraft } from '@/types';
import { useRole } from '@/hooks/useRole';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { leadModel } from '@/utils/fleetComposition';
import { TITLE, useAccount, useViewName } from '../core/account';
import {
  askToStartOver,
  cancelPlacing,
  canPlace,
  isWorkedOn,
  moveLabel,
  newFleetDraft,
  newPlanetDraft,
  remove,
  setDown,
  startMoving,
  startPlacing,
  targetOf,
  undo,
  wholeSystem,
} from '../core/actions';
import {
  kindLabel,
  planetAlert,
  planetFacts,
  planetType,
  systemFacts,
  systemNotables,
} from '../core/describe';
import {
  ControlEditor,
  Facts,
  FleetNameFields,
  FleetShipsFields,
  LookEditor,
  MarkerSizeOf,
  NotablePlacesField,
  PlanetNameFields,
  PlanetRecordField,
  PlanetWorldFields,
  PresetPicker,
  ShipsEditor,
} from '../core/editors';
import { presetOf } from '../core/edits';
import { FactionIcon, FactionSign } from '../core/FactionIcon';
import { FactionManager } from '../core/FactionManager';
import { GalaxyIcon } from '../core/GalaxyIcon';
import { FactionSelect, PanelHeading, Stepper, TextField } from '../core/fields';
import {
  isEditingFactions,
  useFaction,
  useFactionStats,
  useInsets,
  useIsLow,
  useIsPhone,
  useMapKeys,
  useScreenHeight,
  type LoadState,
} from '../core/hooks';
import type { LookProps } from '../core/look';
import { LockNote } from '../core/LockNote';
import { ArrivalTitle, LookPicker } from '../core/overlays';
import { finishTypingFirst, useLoadProblem, useSaving } from '../core/saving';
import { findPlaces, fleetHit, systemHit } from '../core/search';
import {
  backToMap,
  choose,
  clearSelection,
  factionOf,
  flyToSelection,
  idOf,
  isCustom,
  markerIdOf,
  nameOf,
  showWholeGalaxy,
  useCloseUp,
  useResolved,
  zoomIn,
  zoomOut,
  type Resolved,
} from '../core/selection';
import { clamp } from '@/utils/math';
import { count, writtenRecord } from '../core/text';
import { Tour, type TourStep } from '../core/Tour';
import { useMapHandlers } from '../scene/handlers';
import { frameListeners, middlePixel, middleSpot, reframeInPlace } from '../scene/mapView';
import { screenSpots } from '../scene/markers';
import { EdgeTag, Shares, Sign } from '../upclose/parts';
import { closeUpTargets } from '../upclose/targets';
import { useDress } from '../upclose/tone';
import { UpClose } from '../upclose/UpClose';
import { FleetReadout } from './FleetReadout';
import './console.css';

/*
 * Console: you sit at the helm. Everything is worked from one desk along the bottom, by station.
 * The target's readout runs left to right across the desk, and new things are set down by
 * steering the map under a fixed crosshair. The desk folds down until only its raised edge is left,
 * and whatever cannot wait is then said on plates standing on that edge.
 */

type Station = 'target' | 'navigate' | 'factions' | 'display' | 'build' | 'menu';

const FOLDED = 52;
/** What stays free above an open desk on a low screen. */
const LEFT_OPEN = 64;
/** A plate with the gap under it. On a phone its keys go below the words. */
const PLATE = { wide: 68, stacked: 116 };
/** The name of the ship that is pointed out, standing on the edge, with the gap under it. */
const TAG = 40;
/** Half of the crosshair, with its coordinates. */
const SIGHT = 60;

/**
 * How much of the screen the desk takes: a fifth or so, with room for three rows of keys. Making and
 * changing things needs more, and gets it only for as long as it takes.
 */
function deskHeights(screen: number, stacked: boolean) {
  const most = screen - LEFT_OPEN;
  const [open, tall] = stacked
    ? [clamp(screen * 0.3, 240, 280), 404]
    : [clamp(screen * 0.19, 204, 248), clamp(screen * 0.28, 300, 360)];
  return { open: Math.round(Math.min(open, most)), tall: Math.round(Math.min(tall, most)) };
}

/** The part of the desk that stands out into the view. */
const LIP = 24;

const TOUR: TourStep[] = [
  {
    title: 'Take the helm',
    body: 'Drag to steer across the galaxy and scroll to zoom. Everything else is worked from the desk below.',
  },
  {
    target: '[data-tour="stations"]',
    title: 'Stations',
    body: 'Each key puts a different station on the main screen: finding places, factions, what is shown, and the menu.',
  },
  {
    target: '[data-tour="screen"]',
    title: 'Main screen',
    body: 'Choose anything on the map and its readout appears here.',
  },
  {
    target: '[data-tour="helm"]',
    title: 'Helm',
    body: 'Zoom, see the whole galaxy, or approach whatever you have targeted.',
  },
  {
    target: '[data-tour="fold"]',
    title: 'Fold it away',
    body: 'Lowers the desk for a full view of the galaxy. The same key brings it back, and this device remembers how you left it.',
  },
];

export default function Console({ load, onRetry, tour, onTour }: LookProps) {
  const phone = useIsPhone();
  const resolved = useResolved();
  const { isAdmin: admin } = useRole();
  const closeUp = useCloseUp();
  const lost = useGalaxyDataStore((s) => s.loadError !== null);
  const placement = useGalaxyUIStore((s) => s.placement);
  const uiHidden = useGalaxyUIStore((s) => s.uiHidden);
  const setUiHidden = useGalaxyUIStore((s) => s.setUiHidden);
  const setQuery = useGalaxyUIStore((s) => s.setSearchQuery);
  const key = resolved ? idOf(resolved) : '';

  const [station, setStation] = useState<Station>(() =>
    admin && isEditingFactions() ? 'factions' : resolved ? 'target' : 'navigate',
  );
  const [armed, setArmed] = useState(false);
  const [managing, setManaging] = useState(isEditingFactions);

  // Folded or not is up to whoever sits here. Asking for something on the desk, or the tour of it,
  // opens it for as long as that takes. Without a map there is nothing to make room for.
  const low = useIsLow();
  const chosen = useGalaxyUIStore((s) => s.deskFolded);
  const [called, setCalled] = useState<'search' | 'details' | null>(null);
  const folded = (chosen ?? low) && !called && !tour && load !== 'failed';
  const desk = useRef<HTMLElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const toggleDesk = () => {
    setCalled(null);
    useGalaxyUIStore.getState().setDeskFolded(!folded);
  };
  const openDetails = () => {
    setStation('target');
    setCalled('details');
    // Once it is there. The key that was pressed leaves with its plate.
    window.setTimeout(() => desk.current?.querySelector('h2')?.focus({ preventScroll: true }));
  };

  // Locking on to something brings its readout up. Losing it falls back to navigation.
  const [seen, setSeen] = useState(key);
  if (seen !== key) {
    setSeen(key);
    if (key) setStation('target');
    else if (station === 'target') setStation('navigate');
  }

  const go = (next: Station) => {
    if (placement) cancelPlacing({ inSight: next === 'build' });
    if (next !== 'navigate') setQuery('');
    setStation(next);
  };

  /** Back to the form it came from, which still holds the design. */
  const stopPlacing = () => {
    if (placement?.kind !== 'move') setStation('build');
    cancelPlacing({ inSight: true });
  };

  const active: Station = station === 'build' && !admin ? 'navigate' : station;
  const working =
    load === 'ready' &&
    !placement &&
    admin &&
    (active === 'build' ||
      (active === 'target' && armed && Boolean(resolved)) ||
      (active === 'factions' && managing));
  const stacked = phone && !low;
  // On a low screen the plate lies on the edge itself.
  const plate = stacked ? PLATE.stacked : PLATE.wide;
  const strip = useSaving() !== null && (admin || lost) ? plate : 0;
  // Where the list of ships is out of sight, what the line leads to is said on the edge.
  const tagged =
    closeUp && !placement && resolved && resolved.kind !== 'system' && (folded || phone)
      ? resolved
      : null;
  const standing =
    closeUp || placement ? strip + (folded && !low ? plate : 0) + (tagged ? TAG : 0) : 0;
  const { open, tall } = deskHeights(useScreenHeight(), stacked);
  const covered = (folded ? FOLDED : working ? tall : open) + standing;
  useInsets({ left: 0, right: 0, top: phone ? 60 : 56, bottom: covered - LIP, lip: LIP }, false);
  // The galaxy stays where it is while the desk goes up or down, as it does for everything else.
  // What is being looked at up close, or would end up behind the desk, moves over with it.
  const placing = placement !== null;
  const was = useRef({ folded, placing, working });
  useLayoutEffect(() => {
    const before = was.current;
    was.current = { folded, placing, working };
    const moved = before.folded !== folded || before.working !== working;
    if (!moved && before.placing === placing) return;
    const edge = window.innerHeight - covered;
    const spot = !placing && !folded && resolved && screenSpots.get(markerIdOf(resolved));
    const hides = placing ? middlePixel().y + SIGHT > edge : spot && spot.y > edge;
    if (hides || (closeUp && moved)) reframeInPlace();
  }, [folded, closeUp, placing, working, resolved, covered]);
  // The keyboard does not stay behind in what has just been put away.
  useLayoutEffect(() => {
    const at = document.activeElement;
    if (!folded || !desk.current?.contains(at) || !at?.closest('[inert]')) return;
    const next = desk.current.querySelector<HTMLElement>('.con-plate [data-next]');
    (next ?? handle.current)?.focus({ preventScroll: true });
  }, [folded]);

  useMapHandlers({
    dragMarkers: false,
    placing: 'middle',
    onPick: ({ kind, id }, double) => {
      choose({ kind, id }, double);
      setStation('target');
    },
    onEmptyClick: () => {
      if (closeUp) clearSelection();
    },
  });

  useMapKeys({
    onSearch: () => {
      setUiHidden(false);
      go('navigate');
      if (folded) setCalled('search');
      requestAnimationFrame(() =>
        document.querySelector<HTMLInputElement>('.con-find input')?.focus(),
      );
    },
    onEscape: () => {
      if (uiHidden) setUiHidden(false);
      else if (placement) stopPlacing();
      else if (useGalaxyUIStore.getState().searchQuery) setQuery('');
      else if (armed && station === 'target') setArmed(false);
      else if (called) setCalled(null);
      else if (closeUp) backToMap();
      else clearSelection();
    },
  });

  const keys: Array<{ id: Station; label: string; icon: ReactNode; off?: boolean }> = [
    { id: 'target', label: 'Target', icon: <Crosshair aria-hidden="true" />, off: !resolved },
    { id: 'navigate', label: 'Navigate', icon: <Navigation aria-hidden="true" /> },
    { id: 'factions', label: 'Factions', icon: <Flag aria-hidden="true" /> },
    { id: 'display', label: 'Display', icon: <Layers aria-hidden="true" /> },
    ...(admin
      ? [{ id: 'build' as const, label: 'Build', icon: <Hammer aria-hidden="true" /> }]
      : []),
    { id: 'menu', label: 'Menu', icon: <Menu aria-hidden="true" /> },
  ];
  const readout = () => {
    if (load !== 'ready') return <NoSignal load={load} onRetry={onRetry} />;
    if (placement) {
      return <Placing placement={placement} onCancel={stopPlacing} folded={folded} />;
    }
    if (active === 'target' && resolved) {
      return <Target resolved={resolved} armed={armed && admin} onArm={setArmed} />;
    }
    if (active === 'factions') {
      return <Factions admin={admin} managing={managing} onManage={setManaging} />;
    }
    if (active === 'display') return <Display />;
    if (active === 'build') return <Build />;
    if (active === 'menu') return <ShipMenu admin={admin} onTour={() => onTour(true)} />;
    return <Navigate onPick={() => called === 'search' && setCalled(null)} />;
  };
  const readoutKey =
    load !== 'ready'
      ? 'signal'
      : placement
        ? 'placing'
        : active === 'target'
          ? `target:${key}`
          : active;

  if (uiHidden) {
    return (
      <button type="button" className="con-key con-show" onClick={() => setUiHidden(false)}>
        <Eye aria-hidden="true" />
        Show the controls
      </button>
    );
  }
  return (
    <>
      <div className="con-vignette" data-folded={folded ? '' : undefined} aria-hidden="true" />
      <ArrivalTitle resolved={resolved} />
      {placement && <CentreSight />}
      {closeUp && resolved && load === 'ready' && <UpClose resolved={resolved} />}
      <section
        ref={desk}
        className="con-desk"
        aria-label="Control desk"
        data-folded={folded ? '' : undefined}
        data-tall={working ? '' : undefined}
        style={{
          ['--open' as string]: `${open}px`,
          ['--tall' as string]: `${tall}px`,
          ['--folded' as string]: `${FOLDED}px`,
        }}
        // Asked for by keyboard, many times a day, so it is simply there.
        data-instant={called === 'search' ? '' : undefined}
      >
        <Crown admin={admin} folded={folded}>
          {load !== 'failed' && (
            <button
              ref={handle}
              type="button"
              className="con-key con-fold"
              data-tour="fold"
              aria-expanded={!folded}
              aria-label={folded ? 'Open desk' : 'Fold away'}
              onClick={toggleDesk}
            >
              {folded ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
              {folded ? (
                'Open desk'
              ) : (
                <span>
                  Fold<i> away</i>
                </span>
              )}
            </button>
          )}
        </Crown>
        <nav className="con-stations" aria-label="Stations" data-tour="stations" inert={folded}>
          {keys.map((k) => (
            <button
              key={k.id}
              type="button"
              className="con-key"
              aria-pressed={active === k.id && !placement}
              disabled={k.off || load !== 'ready'}
              onClick={() => go(k.id)}
            >
              {k.icon}
              {k.label}
            </button>
          ))}
        </nav>
        <div className="con-screen" data-tour="screen" inert={folded}>
          <Projection id={readoutKey}>{readout()}</Projection>
        </div>
        <div className="con-helm" data-tour="helm" role="group" aria-label="Helm" inert={folded}>
          <button
            type="button"
            className="con-key con-approach"
            disabled={!resolved || Boolean(placement)}
            data-lit={resolved && !closeUp ? '' : undefined}
            onClick={closeUp ? backToMap : flyToSelection}
          >
            {closeUp ? <ArrowLeft aria-hidden="true" /> : <Rocket aria-hidden="true" />}
            {closeUp ? 'Back to map' : 'Approach'}
          </button>
          <button type="button" className="con-key con-zoom" onClick={zoomIn}>
            <ZoomIn aria-hidden="true" />
            Zoom in
          </button>
          <button type="button" className="con-key con-zoom" onClick={zoomOut}>
            <ZoomOut aria-hidden="true" />
            Zoom out
          </button>
          <button type="button" className="con-key con-wide" onClick={showWholeGalaxy}>
            <GalaxyIcon />
            Whole galaxy
          </button>
        </div>
        <div className="con-plates">
          {tagged && load === 'ready' && <Tag resolved={tagged} />}
          <AnimatePresence>
            {folded && load === 'ready' && placement && (
              <Plate key="placing" className="con-plate">
                <PlacingPlate placement={placement} onCancel={stopPlacing} />
              </Plate>
            )}
            {folded && load === 'ready' && !placement && resolved && (
              <TargetPlate
                key="target"
                resolved={resolved}
                closeUp={closeUp}
                onDetails={openDetails}
              />
            )}
          </AnimatePresence>
          {(admin || lost) && load === 'ready' && <Commit />}
        </div>
      </section>
      {tour && load === 'ready' && <Tour steps={TOUR} onClose={() => onTour(false)} />}
    </>
  );
}

/* ── Above the desk ──────────────────────────────────────── */

/** The raised middle of the desk: what this is, and what year it shows. */
function Crown({
  admin,
  folded,
  children,
}: {
  admin: boolean;
  folded: boolean;
  children: ReactNode;
}) {
  const year = useGalaxyDataStore((s) => s.currentYear);
  const setYear = useGalaxyDataStore((s) => s.setCurrentYear);
  const view = useViewName();
  return (
    <header className="con-crown">
      <b>{TITLE}</b>
      <span>{view}</span>
      <span className="con-year">
        <span>Year</span>
        {admin && !folded ? (
          <Stepper label="Year" value={year} min={-99999} onChange={setYear} />
        ) : (
          <b>{year}</b>
        )}
        <span>ATC</span>
      </span>
      {children}
    </header>
  );
}

/** Fixed crosshair with the coordinates under it, for setting things down. */
function CentreSight() {
  const text = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const update = () => {
      const { x, z } = middleSpot();
      if (text.current) {
        text.current.textContent = `${Math.round(x)} across, ${Math.round(-z)} up`;
      }
      if (box.current) {
        const { x: left, y: top } = middlePixel();
        box.current.style.transform = `translate(${left}px, ${top}px)`;
      }
    };
    frameListeners.add(update);
    return () => void frameListeners.delete(update);
  }, []);
  return (
    <div ref={box} className="con-sight" aria-hidden="true">
      <i />
      <span ref={text} />
    </div>
  );
}

/** Swaps what the main screen shows. New readouts are drawn upward, like a projector warming up. */
function Projection({ id, children }: { id: string; children: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.div
        key={id}
        className="con-projection"
        initial={{ opacity: 0, clipPath: reduce ? 'inset(0 0 0 0)' : 'inset(100% 0 0 0)' }}
        animate={{ opacity: 1, clipPath: 'inset(0% 0 0 0)' }}
        exit={{ opacity: 0, transition: { duration: 0.1 } }}
        transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

/** Columns side by side. When some are off to the right, a key says so and brings them in. */
function Columns({
  children,
  className = '',
  scrollKey,
  ...rest
}: {
  children: ReactNode;
  scrollKey?: string;
} & ComponentProps<'div'>) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const left = el.scrollLeft > 8;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 8;
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener('scroll', measure, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', measure);
    };
  }, [scrollKey]);
  const page = (direction: 1 | -1) =>
    ref.current?.scrollBy({
      left: direction * ref.current.clientWidth * 0.7,
      behavior: reduce ? 'auto' : 'smooth',
    });
  return (
    <>
      <div ref={ref} className={`con-cols ${className}`} data-window="" {...rest}>
        {children}
      </div>
      {more.left && (
        <button
          type="button"
          className="con-key con-page"
          data-side="left"
          onClick={() => page(-1)}
        >
          <ArrowLeft aria-hidden="true" />
          Back
        </button>
      )}
      {more.right && (
        <button
          type="button"
          className="con-key con-page"
          data-side="right"
          onClick={() => page(1)}
        >
          More
          <ArrowRight aria-hidden="true" />
        </button>
      )}
    </>
  );
}

function Column({
  title,
  children,
  wide,
  className = '',
}: {
  title?: string;
  children: ReactNode;
  wide?: boolean;
  className?: string;
}) {
  return (
    <section className={`con-col ${className}`} data-wide={wide ? '' : undefined}>
      {title && <h3>{title}</h3>}
      {children}
    </section>
  );
}

/* ── On the edge of the desk ─────────────────────────────── */

/** A strip of metal standing on the desk. It rises out of the edge and goes with the desk. */
function Plate({ children, ...rest }: HTMLMotionProps<'div'>) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={{ opacity: 0, transform: `translateY(${reduce ? 0 : 12}px)` }}
      animate={{ opacity: 1, transform: 'translateY(0px)' }}
      exit={{ opacity: 0, transition: { duration: 0.12 } }}
      transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

/** What is targeted while the desk is folded, and the way to all there is to know about it. */
function TargetPlate({
  resolved,
  closeUp,
  onDetails,
}: {
  resolved: Resolved;
  closeUp: boolean;
  onDetails: () => void;
}) {
  const faction = useFaction(factionOf(resolved));
  const { style } = useDress(factionOf(resolved));
  return (
    <Plate className="up con-plate" style={style as MotionStyle}>
      <p role="status">
        <b>{nameOf(resolved)}</b>
        <small>
          <FactionIcon faction={faction} /> {faction.label}
        </small>
      </p>
      <button type="button" className="con-key" onClick={closeUp ? backToMap : flyToSelection}>
        {closeUp ? <ArrowLeft aria-hidden="true" /> : <Rocket aria-hidden="true" />}
        {closeUp ? 'Back to map' : 'Approach'}
      </button>
      <button type="button" className="con-key" data-next="" onClick={onDetails}>
        <ChevronUp aria-hidden="true" />
        Details
      </button>
    </Plate>
  );
}

const Tag = ({ resolved }: ComponentProps<typeof EdgeTag>) => (
  <div className="up" {...useDress(factionOf(resolved))}>
    <EdgeTag resolved={resolved} />
  </div>
);

function PlacingPlate({ placement, onCancel }: { placement: Placement; onCancel: () => void }) {
  return (
    <>
      <p role="status">
        <b>Position {placedName(placement)}</b>
        <small>Drag the map until the crosshair is where you want it.</small>
      </p>
      <button
        type="button"
        className="con-key"
        data-lit=""
        data-next=""
        autoFocus
        data-autofocus
        onClick={() => void setDown()}
      >
        <Crosshair aria-hidden="true" />
        Set it down here
      </button>
      <button type="button" className="con-key" onClick={onCancel}>
        Cancel
      </button>
    </>
  );
}

/* ── Saving ──────────────────────────────────────────────── */

/** A strip clipped to the front edge of the desk while there is unsaved work. */
function Commit() {
  const saving = useSaving();
  return (
    <AnimatePresence>
      {saving && (
        <Plate
          className="con-commit"
          {...finishTypingFirst}
          data-tone={saving.tone}
          role={saving.tone === 'warn' || saving.tone === 'bad' ? 'alert' : 'status'}
        >
          <i aria-hidden="true" />
          <p>
            <b>{saving.title}</b> {saving.detail}
          </p>
          {saving.canUndo && (
            <button type="button" className="con-key" disabled={saving.busy} onClick={undo}>
              <Undo2 aria-hidden="true" />
              Undo
            </button>
          )}
          {saving.actions.map((action) => (
            <button
              key={action.label}
              type="button"
              className="con-key"
              data-lit={action.primary ? '' : undefined}
              disabled={saving.busy}
              onClick={action.run}
            >
              {action.label}
            </button>
          ))}
        </Plate>
      )}
    </AnimatePresence>
  );
}

function NoSignal({ load, onRetry }: { load: LoadState; onRetry: () => void }) {
  const problem = useLoadProblem();
  if (load === 'loading') return null;
  return (
    <div className="con-notice" role="alert">
      <h2 className="p-heading">The map could not load</h2>
      <p>{problem}</p>
      <button type="button" className="con-key" data-lit="" autoFocus onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

/* ── Stations ────────────────────────────────────────────── */

function Navigate({ onPick }: { onPick: () => void }) {
  const query = useGalaxyUIStore((s) => s.searchQuery);
  const setQuery = useGalaxyUIStore((s) => s.setSearchQuery);
  const systems = useGalaxyDataStore((s) => s.systems);
  const fleets = useGalaxyDataStore((s) => s.fleets);
  const { isAdmin: admin } = useRole();
  const searching = query.trim().length > 1;
  const hits = useMemo(() => {
    if (searching) return findPlaces(query, systems, fleets);
    // Before typing: the capitals and the largest fleets are where most journeys start.
    const capitals = systems.filter((s) => s.importance === 'capital');
    const largest = [...fleets].sort((a, b) => b.shipCount - a.shipCount).slice(0, 5);
    return [...capitals.map(systemHit), ...largest.map(fleetHit)];
  }, [systems, fleets, query, searching]);
  // The filter belongs to this station, so it goes when the station does.
  useEffect(() => () => setQuery(''), [setQuery]);
  return (
    <Command
      className="con-find"
      shouldFilter={false}
      vimBindings={false}
      loop
      label="Find a planet or fleet"
    >
      <div className="con-find-side">
        <div className="con-input">
          <Search aria-hidden="true" />
          <Command.Input
            value={query}
            onValueChange={setQuery}
            placeholder="Planet, system or fleet"
          />
        </div>
        <p>
          {searching
            ? `${count(hits.length, 'match', 'matches')} for “${query.trim()}”`
            : hits.length
              ? 'Capitals and the largest fleets are listed until you type.'
              : admin
                ? 'The galaxy is empty. Use the Build key to add the first planet or fleet.'
                : 'Nothing has been charted yet.'}
        </p>
      </div>
      <Command.List className="con-hits">
        {hits.map((hit) => (
          <Command.Item
            key={hit.key}
            value={hit.key}
            onSelect={() => {
              setQuery('');
              choose(hit.selection, true);
              onPick();
            }}
          >
            <FactionSign id={hit.faction} />
            <span>
              {hit.name}
              <small>{hit.detail}</small>
            </span>
          </Command.Item>
        ))}
      </Command.List>
    </Command>
  );
}

function Factions({
  admin,
  managing,
  onManage,
}: {
  admin: boolean;
  managing: boolean;
  onManage: (on: boolean) => void;
}) {
  const stats = useFactionStats();
  const filters = useGalaxyUIStore((s) => s.factionFilters);
  const { toggleFactionFilter, showOnlyFaction, showAllFactions } = useGalaxyUIStore.getState();
  if (managing && admin) {
    return (
      <Columns className="con-manage">
        <Column>
          <PanelHeading focusKey="manage">Manage factions</PanelHeading>
          <p>Edit a name or colour, add a faction, or delete one you made.</p>
          <button type="button" className="con-key" onClick={() => onManage(false)}>
            <ArrowLeft aria-hidden="true" />
            Done
          </button>
        </Column>
        <Column wide>
          <FactionManager />
        </Column>
      </Columns>
    );
  }
  return (
    <div className="con-switchboard">
      <ul>
        {stats.map((f) => {
          const on = filters[f.id] !== false;
          return (
            <li key={f.id}>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                className="con-toggle"
                style={{ ['--lamp' as string]: f.barColor }}
                onClick={() => toggleFactionFilter(f.id)}
              >
                <i aria-hidden="true" />
                <FactionIcon faction={f} />
                <span>
                  {f.label}
                  <small>
                    {f.planets + f.fleets
                      ? `${count(f.planets, 'planet')}, ${count(f.fleets, 'fleet')}, ${count(f.ships, 'ship')}`
                      : 'Nothing yet'}
                  </small>
                </span>
              </button>
              <button
                type="button"
                className="con-only"
                aria-label={`Show only ${f.label}`}
                onClick={() => showOnlyFaction(f.id)}
              >
                Only
              </button>
            </li>
          );
        })}
      </ul>
      <div className="con-side">
        <button type="button" className="con-key" onClick={showAllFactions}>
          Show all
        </button>
        {admin && (
          <button type="button" className="con-key" onClick={() => onManage(true)}>
            Manage
          </button>
        )}
      </div>
    </div>
  );
}

function Display() {
  const ui = useGalaxyUIStore();
  const { setUiHidden } = ui;
  const layers: Array<[string, string, boolean, () => void]> = [
    ['Fleets', 'Every fleet marker', ui.showFleets, ui.toggleFleets],
    ['Names', 'Names of planets and fleets', ui.showLabels, ui.toggleLabels],
    [
      'Civilian traffic',
      'Freighters moving between systems',
      ui.showCivilianTraffic,
      ui.toggleCivilianTraffic,
    ],
  ];
  return (
    <div className="con-switchboard">
      <ul className="con-big">
        {layers.map(([label, detail, on, toggle]) => (
          <li key={label}>
            <button
              type="button"
              role="switch"
              aria-checked={on}
              className="con-toggle"
              onClick={toggle}
            >
              <i aria-hidden="true" />
              <span>
                {label}
                <small>{detail}</small>
              </span>
            </button>
          </li>
        ))}
        <li>
          <button type="button" className="con-toggle" onClick={() => setUiHidden(true)}>
            <EyeOff aria-hidden="true" />
            <span>
              Hide everything
              <small>Only the map. Press H to bring it back</small>
            </span>
          </button>
        </li>
      </ul>
      <div className="con-note">
        <h3>Map style</h3>
        <LookPicker />
      </div>
    </div>
  );
}

function ShipMenu({ admin, onTour }: { admin: boolean; onTour: () => void }) {
  const account = useAccount();
  return (
    <div className="con-switchboard">
      <ul className="con-big">
        <li>
          <Link to="/" className="con-toggle">
            <Home aria-hidden="true" />
            <span>
              AlphaSec
              <small>Back to the main site</small>
            </span>
          </Link>
        </li>
        <Action icon={<Download aria-hidden="true" />} onClick={account.download}>
          Download map
          <small>Save this view as a picture</small>
        </Action>
        <Action icon={<HelpCircle aria-hidden="true" />} onClick={onTour}>
          Replay tour
          <small>A short walk around the desk</small>
        </Action>
        <Action icon={<MessageSquareText aria-hidden="true" />} onClick={account.openFeedback}>
          Send feedback
          <small>Tell us what to fix</small>
        </Action>
        {admin && (
          <Action icon={<Settings aria-hidden="true" />} onClick={account.openAdmin}>
            Admin page
            <small>Users and history</small>
          </Action>
        )}
        <Action icon={<LogOut aria-hidden="true" />} onClick={account.signOut}>
          Sign out
          <small>{account.name}</small>
        </Action>
      </ul>
    </div>
  );
}

function Action({
  icon,
  onClick,
  children,
}: {
  icon: ReactNode;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <li>
      <button type="button" className="con-toggle" onClick={onClick}>
        {icon}
        <span>{children}</span>
      </button>
    </li>
  );
}

/* ── Building ────────────────────────────────────────────── */

function Build() {
  // Kept with the rest of the unfinished work, so it is here again after a look elsewhere.
  const drafts = useGalaxyUIStore((s) => s.drafts);
  const { setDrafts, setBuilder } = useGalaxyUIStore.getState();
  const [empty] = useState(() => ({ planet: newPlanetDraft(), fleet: newFleetDraft() }));
  const { kind } = drafts;
  const planet = drafts.planet ?? empty.planet;
  const fleet = drafts.fleet ?? empty.fleet;
  const setPlanet = (next: PlanetDraft) => setDrafts({ planet: next });
  const setFleet = (next: FleetDraft) => setDrafts({ fleet: next });
  const thing = kind === 'planet' ? { kind, draft: planet } : { kind, draft: fleet };
  const { draft } = thing;
  const ready = canPlace(draft);
  const steer = () => {
    if (ready) startPlacing(thing);
  };
  return (
    <form
      className="con-cols"
      onSubmit={(e) => {
        e.preventDefault();
        steer();
      }}
    >
      <Column title="Build">
        <div className="con-pair" role="group" aria-label="What to build">
          <button
            type="button"
            className="con-key"
            aria-pressed={kind === 'planet'}
            onClick={() => setDrafts({ kind: 'planet' })}
          >
            Planet
          </button>
          <button
            type="button"
            className="con-key"
            aria-pressed={kind === 'fleet'}
            onClick={() => setDrafts({ kind: 'fleet' })}
          >
            Fleet
          </button>
        </div>
        <TextField
          key={kind}
          label="Name"
          live
          value={draft.name}
          maxLength={30}
          autoFocus
          onChange={(name) =>
            kind === 'planet' ? setPlanet({ ...planet, name }) : setFleet({ ...fleet, name })
          }
        />
        <FactionSelect
          value={draft.faction}
          onChange={(faction) =>
            kind === 'planet' ? setPlanet({ ...planet, faction }) : setFleet({ ...fleet, faction })
          }
        />
      </Column>
      <Column title={kind === 'planet' ? 'Kind of world' : 'Ships'} wide>
        {kind === 'planet' ? (
          <PresetPicker
            activeId={presetOf(planet.appearance)}
            onPick={(p) =>
              setPlanet({
                ...planet,
                type: p.planetType,
                appearance: { ...p.appearance, seed: planet.appearance.seed },
              })
            }
          />
        ) : (
          <ShipsEditor
            entries={fleet.composition}
            onChange={(change) => {
              const composition = change(fleet.composition);
              const modelType = leadModel(composition, fleet.faction);
              setFleet({ ...fleet, composition, modelType });
            }}
          />
        )}
      </Column>
      <Column title="Position">
        <p>Next you steer the map until the crosshair is where it belongs.</p>
        <button
          type="submit"
          className="con-key con-tall"
          data-lit={ready ? '' : undefined}
          disabled={!ready}
        >
          <Crosshair aria-hidden="true" />
          Choose position
        </button>
        {!ready && (
          <p className="p-hint">
            {draft.name.trim() ? 'Add at least one ship.' : 'It needs a name first.'}
          </p>
        )}
        <button type="button" className="con-key" onClick={() => setBuilder(thing)}>
          <SlidersHorizontal aria-hidden="true" />
          {kind === 'planet' ? 'Planet builder' : 'Fleet builder'}
        </button>
        {isWorkedOn(thing) && (
          <button type="button" className="p-link" onClick={() => askToStartOver(thing)}>
            Start over
          </button>
        )}
      </Column>
    </form>
  );
}

const placedName = (placement: Placement) =>
  placement.kind === 'move' ? placement.name : placement.draft.name;

function Placing({
  placement,
  onCancel,
  folded,
}: {
  placement: Placement;
  onCancel: () => void;
  /** Then the plate on the desk asks the same, and gets the keyboard. */
  folded: boolean;
}) {
  return (
    <div className="con-notice" role="status">
      <h2 className="p-heading">Position {placedName(placement)}</h2>
      <p>Drag the map, or use the arrow keys, until the crosshair is where you want it.</p>
      <div className="con-row">
        <button
          type="button"
          className="con-key con-tall"
          data-lit=""
          autoFocus={!folded}
          data-autofocus={folded ? undefined : ''}
          onClick={() => void setDown()}
        >
          <Crosshair aria-hidden="true" />
          Set it down here
        </button>
        <button type="button" className="con-key con-tall" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/* ── Target ──────────────────────────────────────────────── */

function Target({
  resolved,
  armed,
  onArm,
}: {
  resolved: Resolved;
  armed: boolean;
  onArm: (on: boolean) => void;
}) {
  const { isAdmin: admin } = useRole();
  const faction = useFaction(factionOf(resolved));
  const kind = kindLabel(resolved);
  return (
    <Columns
      scrollKey={`${idOf(resolved)}${armed}`}
      className="up con-target"
      {...useDress(factionOf(resolved))}
    >
      <Column className="con-who">
        <Sign faction={factionOf(resolved)} />
        <div className="con-who-name">
          <PanelHeading focusKey={idOf(resolved)}>{nameOf(resolved)}</PanelHeading>
          <p className="con-id">
            <FactionIcon faction={faction} />
            <span>
              {faction.label}, {kind.charAt(0).toLowerCase() + kind.slice(1)}
            </span>
          </p>
          {resolved.kind === 'planet' && resolved.system.planets.length > 1 && (
            <button
              type="button"
              className="p-link"
              onClick={() => choose({ kind: 'system', id: resolved.system.id })}
            >
              {resolved.system.name} system
            </button>
          )}
        </div>
        {admin && (
          <div className="con-row">
            <button
              type="button"
              role="switch"
              aria-checked={armed}
              className="con-toggle con-arm"
              onClick={() => onArm(!armed)}
            >
              <i aria-hidden="true" />
              <span>Edit</span>
            </button>
            <button type="button" className="con-key" onClick={() => startMoving(resolved)}>
              <Move aria-hidden="true" />
              {moveLabel(resolved)}
            </button>
          </div>
        )}
        <LockNote target={targetOf(resolved)} />
      </Column>
      {armed ? <EditColumns resolved={resolved} /> : <ReadColumns resolved={resolved} />}
    </Columns>
  );
}

function ReadColumns({ resolved }: { resolved: Resolved }) {
  if (resolved.kind === 'fleet') return <FleetReadout fleet={resolved.fleet} />;
  if (resolved.kind === 'system') {
    const { system } = resolved;
    const notable = systemNotables(system);
    return (
      <>
        <Column title="System">
          <Facts facts={systemFacts(system)} />
          <p>{writtenRecord(system.description)}</p>
        </Column>
        <Column title={count(system.planets.length, 'planet')} wide>
          <ul className="con-planets">
            {system.planets.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="con-toggle"
                  onClick={() => choose({ kind: 'system', id: system.id, planetId: p.id })}
                >
                  <span>
                    {p.name}
                    <small>{planetType(p)}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Column>
        <Column title="Points of interest">
          <List items={notable} />
        </Column>
      </>
    );
  }
  const { planet, system } = resolved;
  const alert = planetAlert(planet);
  return (
    <>
      <Column title="Who controls it">
        <Shares planet={planet} targets={closeUpTargets} />
      </Column>
      <Column title="The world" wide>
        {alert && <p className="con-alert">{alert}</p>}
        <Facts facts={planetFacts(planet, system)} />
      </Column>
      <Column title="Planetary record" wide>
        <p className="con-record">
          {writtenRecord(planet.description) || 'Nothing has been written yet.'}
        </p>
        <h3>Points of interest</h3>
        <List items={planet.notable ?? []} />
      </Column>
    </>
  );
}

const List = ({ items }: { items: string[] }) =>
  items.length ? (
    <ul className="con-list">
      {items.map((t, i) => (
        <li key={`${i}-${t}`}>{t}</li>
      ))}
    </ul>
  ) : (
    <p className="p-empty">None recorded.</p>
  );

function EditColumns({ resolved }: { resolved: Resolved }) {
  const whole = wholeSystem(resolved);
  const marker = (
    <Column title="On the map">
      <MarkerSizeOf resolved={resolved} />
      {isCustom(resolved) && (
        <button type="button" className="con-key con-delete" onClick={() => remove(resolved)}>
          <Trash2 aria-hidden="true" />
          Delete {whole ? `the ${whole}` : resolved.kind}
        </button>
      )}
    </Column>
  );
  if (resolved.kind === 'fleet') {
    return (
      <>
        {resolved.fleet.isCustom && (
          <>
            <Column title="Command">
              <FleetNameFields fleet={resolved.fleet} />
            </Column>
            <Column title="Ships" wide>
              <FleetShipsFields fleet={resolved.fleet} />
            </Column>
          </>
        )}
        {marker}
      </>
    );
  }
  if (resolved.kind === 'system') {
    return marker;
  }
  const { planet, system } = resolved;
  return (
    <>
      <Column title="Who controls it">
        <ControlEditor planet={planet} />
      </Column>
      <Column title="Record" wide>
        <PlanetRecordField planet={planet} />
        <NotablePlacesField planet={planet} />
      </Column>
      <Column title="The world" wide>
        <PlanetNameFields planet={planet} system={system} />
        <PlanetWorldFields planet={planet} />
      </Column>
      <Column title="Look" wide>
        <LookEditor planet={planet} system={system} />
      </Column>
      {marker}
    </>
  );
}

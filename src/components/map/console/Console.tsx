import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Link } from 'react-router';
import { Command } from 'cmdk';
import {
  ArrowLeft,
  ArrowRight,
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
  MessageSquareText,
  Minus,
  Move,
  Navigation,
  Plus,
  Radar,
  Rocket,
  Search,
  Settings,
  Ship,
  SlidersHorizontal,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { FleetDraft, Placement, PlanetDraft } from '@/types';
import { useRole } from '@/hooks/useRole';
import { useFactionStore } from '@/store/factionStore';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { leadModel } from '@/utils/fleetComposition';
import { TITLE, useAccount, useViewName } from '../core/account';
import {
  askToStartOver,
  cancelPlacing,
  canPlace,
  moveLabel,
  isWorkedOn,
  newFleetDraft,
  newPlanetDraft,
  remove,
  setDown,
  startMoving,
  startPlacing,
  undo,
  wholeSystem,
} from '../core/actions';
import {
  fleetFacts,
  kindLabel,
  planetAlert,
  planetFacts,
  planetType,
  strength,
  systemFacts,
  systemNotables,
} from '../core/describe';
import {
  ControlBars,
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
  ShipList,
  ShipsEditor,
} from '../core/editors';
import { presetOf } from '../core/edits';
import { FactionManager } from '../core/FactionManager';
import { Dot, FactionSelect, PanelHeading, Stepper, TextField } from '../core/fields';
import {
  isEditingFactions,
  useFaction,
  useFactionStats,
  useInsets,
  useIsPhone,
  useMapKeys,
  type LoadState,
} from '../core/hooks';
import type { LookProps } from '../core/look';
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
  nameOf,
  showWholeGalaxy,
  useCloseUp,
  useResolved,
  zoomIn,
  zoomOut,
  type Resolved,
} from '../core/selection';
import { count, writtenRecord } from '../core/text';
import { Tour, type TourStep } from '../core/Tour';
import { useMapHandlers } from '../scene/handlers';
import { frameListeners, middlePixel, middleSpot } from '../scene/mapView';
import './console.css';

/*
 * Console: you sit at the helm. Everything is worked from one desk along the bottom, by station.
 * The target's readout runs left to right across the desk, and new things are set down by
 * steering the map under a fixed crosshair.
 */

type Station = 'target' | 'navigate' | 'factions' | 'display' | 'build' | 'ship';

const DESK = 318;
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
    body: 'Each key puts a different station on the main screen: finding places, factions, the display and the ship itself.',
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

  useInsets(
    { left: 0, right: 0, top: phone ? 60 : 56, bottom: (phone ? 404 : DESK) - LIP, lip: LIP },
    false,
  );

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
      requestAnimationFrame(() =>
        document.querySelector<HTMLInputElement>('.con-find input')?.focus(),
      );
    },
    onEscape: () => {
      if (uiHidden) setUiHidden(false);
      else if (placement) stopPlacing();
      else if (useGalaxyUIStore.getState().searchQuery) setQuery('');
      else if (armed && station === 'target') setArmed(false);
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
    { id: 'ship', label: 'Ship', icon: <Ship aria-hidden="true" /> },
  ];
  const active: Station = station === 'build' && !admin ? 'navigate' : station;

  const readout = () => {
    if (load !== 'ready') return <NoSignal load={load} onRetry={onRetry} />;
    if (placement) return <Placing placement={placement} onCancel={stopPlacing} />;
    if (active === 'target' && resolved) {
      return <Target resolved={resolved} armed={armed && admin} onArm={setArmed} />;
    }
    if (active === 'factions') return <Factions admin={admin} />;
    if (active === 'display') return <Display admin={admin} />;
    if (active === 'build') return <Build />;
    if (active === 'ship') return <ShipSystems admin={admin} onTour={() => onTour(true)} />;
    return <Navigate />;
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
        Show the desk
      </button>
    );
  }
  return (
    <>
      <div className="con-vignette" aria-hidden="true" />
      <ArrivalTitle resolved={resolved} />
      {placement && <CentreSight />}
      <section className="con-desk" aria-label="Control desk">
        <Crown admin={admin} />
        <nav className="con-stations" aria-label="Stations" data-tour="stations">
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
        <div className="con-screen" data-tour="screen">
          <Projection id={readoutKey}>{readout()}</Projection>
        </div>
        <div className="con-helm" data-tour="helm" role="group" aria-label="Helm">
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
          <button type="button" className="con-key" aria-label="Zoom in" onClick={zoomIn}>
            <Plus aria-hidden="true" />
          </button>
          <button type="button" className="con-key" aria-label="Zoom out" onClick={zoomOut}>
            <Minus aria-hidden="true" />
          </button>
          <button type="button" className="con-key con-wide" onClick={showWholeGalaxy}>
            <Radar aria-hidden="true" />
            Whole galaxy
          </button>
        </div>
        {(admin || lost) && load === 'ready' && <Commit />}
      </section>
      {tour && load === 'ready' && <Tour steps={TOUR} onClose={() => onTour(false)} />}
    </>
  );
}

/* ── Above the desk ──────────────────────────────────────── */

/** The raised middle of the desk: what this is, and what year it shows. */
function Crown({ admin }: { admin: boolean }) {
  const year = useGalaxyDataStore((s) => s.currentYear);
  const setYear = useGalaxyDataStore((s) => s.setCurrentYear);
  const view = useViewName();
  return (
    <header className="con-crown">
      <b>{TITLE}</b>
      <span>{view}</span>
      <span className="con-year">
        {admin ? (
          <Stepper label="Year" value={year} min={-99999} onChange={setYear} />
        ) : (
          <b>{year}</b>
        )}
        ATC
      </span>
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
}: {
  children: ReactNode;
  className?: string;
  scrollKey?: string;
}) {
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
      <div ref={ref} className={`con-cols ${className}`}>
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
}: {
  title?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <section className="con-col" data-wide={wide ? '' : undefined}>
      {title && <h3>{title}</h3>}
      {children}
    </section>
  );
}

/* ── Saving ──────────────────────────────────────────────── */

/** A strip clipped to the front edge of the desk while there is unsaved work. */
function Commit() {
  const saving = useSaving();
  const reduce = useReducedMotion();
  return (
    <AnimatePresence>
      {saving && (
        <motion.div
          className="con-commit"
          {...finishTypingFirst}
          data-tone={saving.tone}
          role={saving.tone === 'warn' || saving.tone === 'bad' ? 'alert' : 'status'}
          initial={{ opacity: 0, transform: `translate(-50%, ${reduce ? 0 : 12}px)` }}
          animate={{ opacity: 1, transform: 'translate(-50%, 0px)' }}
          exit={{ opacity: 0, transition: { duration: 0.12 } }}
          transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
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
        </motion.div>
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

function Navigate() {
  const query = useGalaxyUIStore((s) => s.searchQuery);
  const setQuery = useGalaxyUIStore((s) => s.setSearchQuery);
  const systems = useGalaxyDataStore((s) => s.systems);
  const fleets = useGalaxyDataStore((s) => s.fleets);
  const factions = useFactionStore((s) => s.factions);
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
            }}
          >
            <Dot color={factions.find((f) => f.id === hit.faction)?.barColor ?? '#808080'} />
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

function Factions({ admin }: { admin: boolean }) {
  const [managing, setManaging] = useState(isEditingFactions);
  const stats = useFactionStats();
  const filters = useGalaxyUIStore((s) => s.factionFilters);
  const { toggleFactionFilter, showOnlyFaction, showAllFactions } = useGalaxyUIStore.getState();
  if (managing && admin) {
    return (
      <Columns className="con-manage">
        <Column>
          <PanelHeading focusKey="manage">Manage factions</PanelHeading>
          <p>Edit a name or colour, add a faction, or delete one you made.</p>
          <button type="button" className="con-key" onClick={() => setManaging(false)}>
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
          <button type="button" className="con-key" onClick={() => setManaging(true)}>
            Manage
          </button>
        )}
      </div>
    </div>
  );
}

function Display({ admin }: { admin: boolean }) {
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
              Hide the desk
              <small>Press H to bring it back</small>
            </span>
          </button>
        </li>
      </ul>
      <div className="con-note">
        <h3>Map style</h3>
        <LookPicker />
        <p>
          The year is on the raised part of the desk
          {admin ? ', where you can change it' : ''}.
        </p>
      </div>
    </div>
  );
}

function ShipSystems({ admin, onTour }: { admin: boolean; onTour: () => void }) {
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
            onChange={(composition) =>
              setFleet({
                ...fleet,
                composition,
                modelType: leadModel(composition, fleet.faction),
              })
            }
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

function Placing({ placement, onCancel }: { placement: Placement; onCancel: () => void }) {
  const name = placement.kind === 'move' ? placement.name : placement.draft.name;
  return (
    <div className="con-notice" role="status">
      <h2 className="p-heading">Position {name}</h2>
      <p>Drag the map, or use the arrow keys, until the crosshair is where you want it.</p>
      <div className="con-row">
        <button
          type="button"
          className="con-key con-tall"
          data-lit=""
          autoFocus
          data-autofocus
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
  const alert = resolved.kind === 'planet' ? planetAlert(resolved.planet) : null;
  return (
    <Columns scrollKey={`${idOf(resolved)}${armed}`}>
      <Column>
        <PanelHeading focusKey={idOf(resolved)}>{nameOf(resolved)}</PanelHeading>
        <p className="con-id">
          <Dot color={faction.barColor} />
          <span>{faction.label}</span>
        </p>
        <p>{kind}</p>
        {alert && <p className="con-alert">{alert}</p>}
        {resolved.kind === 'planet' && resolved.system.planets.length > 1 && (
          <button
            type="button"
            className="p-link"
            onClick={() => choose({ kind: 'system', id: resolved.system.id })}
          >
            {resolved.system.name} system
          </button>
        )}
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
      </Column>
      {armed ? <EditColumns resolved={resolved} /> : <ReadColumns resolved={resolved} />}
    </Columns>
  );
}

function ReadColumns({ resolved }: { resolved: Resolved }) {
  if (resolved.kind === 'fleet') {
    const { fleet } = resolved;
    const power = strength(fleet);
    return (
      <>
        <Column title="Command" wide>
          <Facts facts={fleetFacts(fleet)} />
        </Column>
        <Column title="Strength">
          <div
            className="con-meter"
            role="img"
            aria-label={`${power.label}, ${power.filled} of ${power.total}`}
          >
            {Array.from({ length: power.total }, (_, i) => (
              <span key={i} data-on={i < power.filled ? '' : undefined} />
            ))}
          </div>
          <p>{power.label}</p>
        </Column>
        <Column title="Ships" wide>
          <ShipList fleet={fleet} />
        </Column>
      </>
    );
  }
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
  return (
    <>
      <Column title="Who controls it">
        <ControlBars planet={planet} />
      </Column>
      <Column title="The world" wide>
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

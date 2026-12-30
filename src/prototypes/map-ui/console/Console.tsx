import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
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
  Undo2,
} from 'lucide-react';
import {
  cancelPlacement,
  discardAll,
  patchSystem,
  placeAt,
  removeSelected,
  retryLoad,
  saveAll,
  select,
  setAltitude,
  setQuery,
  settleConflict,
  setUiHidden,
  setYear,
  showAllFactions,
  showOnlyFaction,
  startPlacement,
  toggleFaction,
  toggleLayer,
  undo,
  useProto,
  type LayerId,
  type Placement,
  type Resolved,
} from '../core/store';
import { search, type SearchHit } from '../core/search';
import { mapCamera, reducedMotion } from '../scene/camera';
import { MapScene } from '../scene/MapScene';
import { SCENES } from '../scene/theme';
import { frameListeners, resetView, zoomIn, zoomOut } from '../scene/mapApi';
import {
  ControlBars,
  ControlEditor,
  DeleteButton,
  Dot,
  FactionManager,
  FactionSelect,
  LookEditor,
  PanelHeading,
  PresetPicker,
  ShipList,
  ShipsEditor,
  Stepper,
  TextArea,
  TextField,
  ToastHost,
} from '../shared/parts';
import {
  Facts,
  FleetNameFields,
  FleetShipsFields,
  MarkerSizeOf,
  PlanetNameFields,
  PlanetRecordFields,
  PlanetWorldFields,
} from '../shared/details';
import {
  factionOf,
  fleetFacts,
  isCustom,
  moveTarget,
  nameOf,
  planetFacts,
  systemFacts,
} from '../shared/describe';
import {
  useChanges,
  useFaction,
  useFactionStats,
  useInsets,
  useIsPhone,
  useMapKeys,
  useResolved,
} from '../shared/hooks';
import { count, planetAlert, planetType, strength, systemNotables } from '../shared/text';
import { newFleetDraft, newPlanetDraft } from '../shared/drafts';
import { Tour, type TourStep } from '../shared/Tour';
import { download, openAdmin, openFeedback, signOut, TITLE, useViewName } from '../shared/site';
import { SignedOut } from '../shared/SignedOut';
import './console.css';

/*
 * Console: you sit at the helm. Everything is worked from one desk along the bottom, by station.
 * The target's readout runs left to right across the desk, and new things are set down by
 * steering the map under a fixed crosshair.
 */

type Station = 'target' | 'navigate' | 'factions' | 'display' | 'build' | 'ship';

const DESK = 318;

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

export function Console() {
  const phone = useIsPhone();
  const resolved = useResolved();
  const admin = useProto((s) => s.role === 'admin');
  const altitude = useProto((s) => s.altitude);
  const placement = useProto((s) => s.placement);
  const uiHidden = useProto((s) => s.uiHidden);
  const justPlaced = useProto((s) => s.justPlaced);
  const loadState = useProto((s) => s.loadState);
  const key = resolved ? targetKey(resolved) : '';

  const [station, setStation] = useState<Station>(resolved ? 'target' : 'navigate');
  const [armed, setArmed] = useState(false);
  const [touring, setTouring] = useState(false);

  // Locking on to something brings its readout up; losing it falls back to navigation.
  const [seen, setSeen] = useState(key);
  if (seen !== key) {
    setSeen(key);
    if (key) {
      setStation('target');
      if (justPlaced) setArmed(true);
    } else if (station === 'target') setStation('navigate');
  }

  const go = (next: Station) => {
    if (placement) cancelPlacement();
    if (next !== 'navigate') setQuery('');
    setStation(next);
  };

  useInsets(
    uiHidden
      ? { left: 0, right: 0, top: 0, bottom: 0 }
      : { left: 0, right: 0, top: phone ? 60 : 56, bottom: phone ? 380 : DESK - 24 },
  );

  useMapKeys({
    onSearch: () => {
      setUiHidden(false);
      go('navigate');
      requestAnimationFrame(() =>
        document.querySelector<HTMLInputElement>('.con-find input')?.focus(),
      );
    },
    onEscape: () => {
      const { query } = useProto.getState();
      if (uiHidden) setUiHidden(false);
      else if (placement) cancelPlacement();
      else if (query) setQuery('');
      else if (armed && station === 'target') setArmed(false);
      else if (altitude === 'close') setAltitude('map');
      else if (resolved) select(null);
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

  const screen =
    loadState !== 'ready' ? (
      <NoSignal />
    ) : placement ? (
      <Placing placement={placement} />
    ) : active === 'target' && resolved ? (
      <Target resolved={resolved} armed={armed && admin} onArm={setArmed} />
    ) : active === 'factions' ? (
      <Factions admin={admin} />
    ) : active === 'display' ? (
      <Display admin={admin} />
    ) : active === 'build' ? (
      <Build />
    ) : active === 'ship' ? (
      <ShipSystems admin={admin} onTour={() => setTouring(true)} />
    ) : (
      <Navigate />
    );
  const screenKey = placement
    ? 'placing'
    : loadState !== 'ready'
      ? 'signal'
      : active === 'target'
        ? `target:${key}`
        : active;

  return (
    <div className="proto-map con">
      <h1 className="sr-only">{TITLE} Galaxy Map</h1>
      <MapScene theme={SCENES.console} placementStyle="centre" />
      <div className="con-vignette" aria-hidden="true" />
      {!uiHidden && resolved && !placement && <Callout resolved={resolved} />}
      {placement && !uiHidden && <CentreSight />}
      {uiHidden ? (
        <button type="button" className="con-key con-show" onClick={() => setUiHidden(false)}>
          <Eye aria-hidden="true" />
          Show the desk
        </button>
      ) : (
        <section className="con-desk" aria-label="Control desk">
          <Crown admin={admin} />
          <nav className="con-stations" aria-label="Stations" data-tour="stations">
            {keys.map((k) => (
              <button
                key={k.id}
                type="button"
                className="con-key"
                aria-pressed={active === k.id && !placement}
                disabled={k.off || loadState !== 'ready'}
                onClick={() => go(k.id)}
              >
                {k.icon}
                {k.label}
              </button>
            ))}
          </nav>
          <div className="con-screen" data-tour="screen">
            <Projection id={screenKey}>{screen}</Projection>
          </div>
          <div className="con-helm" data-tour="helm" role="group" aria-label="Helm">
            <button
              type="button"
              className="con-key con-approach"
              disabled={!resolved || Boolean(placement)}
              data-lit={resolved && altitude === 'map' ? '' : undefined}
              onClick={() => setAltitude(altitude === 'close' ? 'map' : 'close')}
            >
              {altitude === 'close' ? (
                <ArrowLeft aria-hidden="true" />
              ) : (
                <Rocket aria-hidden="true" />
              )}
              {altitude === 'close' ? 'Back to map' : 'Approach'}
            </button>
            <button type="button" className="con-key" aria-label="Zoom in" onClick={zoomIn}>
              <Plus aria-hidden="true" />
            </button>
            <button type="button" className="con-key" aria-label="Zoom out" onClick={zoomOut}>
              <Minus aria-hidden="true" />
            </button>
            <button
              type="button"
              className="con-key con-wide"
              onClick={() => {
                if (altitude === 'close') setAltitude('map');
                resetView();
              }}
            >
              <Radar aria-hidden="true" />
              Whole galaxy
            </button>
          </div>
          {admin && loadState === 'ready' && <Commit />}
        </section>
      )}
      <ToastHost />
      {touring && <Tour steps={TOUR} onClose={() => setTouring(false)} />}
      <SignedOut />
    </div>
  );
}

const targetKey = (r: Resolved) =>
  r.kind === 'fleet' ? r.fleet.id : r.kind === 'planet' ? r.planet.id : r.system.id;

/* ── Above the desk ──────────────────────────────────────── */

/** The raised middle of the desk: what this is, and what year it shows. */
function Crown({ admin }: { admin: boolean }) {
  const year = useProto((s) => s.year);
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

/** Name plate for the target, projected over the view when you are close to it. */
function Callout({ resolved }: { resolved: Resolved }) {
  const faction = useFaction(factionOf(resolved));
  const close = useProto((s) => s.altitude === 'close');
  return (
    <div className="con-callout" data-open={close ? '' : undefined} aria-hidden="true">
      <strong>{nameOf(resolved)}</strong>
      <span>
        <Dot color={faction.barColor} />
        {faction.label}
      </span>
    </div>
  );
}

/** Fixed crosshair with the coordinates under it, for setting things down. */
function CentreSight() {
  const text = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const update = () => {
      const { x, z } = mapCamera.centre();
      if (text.current) {
        text.current.textContent = `${Math.round(x)} across, ${Math.round(-z)} up`;
      }
      if (box.current) {
        const { w, h } = mapCamera.size;
        box.current.style.transform = `translate(${w / 2 + mapCamera.now.ox}px, ${h / 2 + mapCamera.now.oy}px)`;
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
        transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }}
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
      behavior: reducedMotion() ? 'auto' : 'smooth',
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

function Commit() {
  const changes = useChanges();
  const saveState = useProto((s) => s.saveState);
  const conflict = useProto((s) => s.conflict);
  const canUndo = useProto((s) => s.history.length > 0);
  if (conflict) {
    return (
      <div className="con-commit" data-tone="warn" role="alert">
        <i aria-hidden="true" />
        <p>
          <b>
            {conflict.by} {conflict.theirs ? 'also changed' : 'deleted'} {conflict.name}
          </b>{' '}
          {conflict.theirs
            ? `Their ${conflict.detail} differs from yours.`
            : 'Yours still exists here.'}
        </p>
        <button type="button" className="con-key" onClick={() => settleConflict('mine')}>
          {conflict.theirs ? 'Keep mine' : 'Keep it'}
        </button>
        <button type="button" className="con-key" onClick={() => settleConflict('theirs')}>
          {conflict.theirs ? 'Use theirs' : 'Let it go'}
        </button>
      </div>
    );
  }
  if (!changes.length) return null;
  const failed = saveState === 'failed';
  const saving = saveState === 'saving';
  return (
    <div
      className="con-commit"
      data-tone={failed ? 'bad' : saving ? 'busy' : undefined}
      aria-live="polite"
    >
      <i aria-hidden="true" />
      <p>
        <b>
          {failed
            ? 'Could not save'
            : saving
              ? 'Saving your changes'
              : count(changes.length, 'unsaved change')}
        </b>{' '}
        {failed
          ? 'Nothing is lost. Try again when the connection is back.'
          : changes.map((c) => `${c.name}: ${c.summary}`).join('. ')}
      </p>
      {canUndo && (
        <button type="button" className="con-key" disabled={saving} onClick={undo}>
          <Undo2 aria-hidden="true" />
          Undo
        </button>
      )}
      <button type="button" className="con-key" disabled={saving} onClick={discardAll}>
        Discard
      </button>
      <button
        type="button"
        className="con-key"
        data-lit=""
        disabled={saving}
        onClick={() => void saveAll()}
      >
        {saving ? 'Saving…' : failed ? 'Try again' : 'Save'}
      </button>
    </div>
  );
}

function NoSignal() {
  const loading = useProto((s) => s.loadState === 'loading');
  return (
    <div className="con-notice" role="status">
      <h2 className="p-heading">{loading ? 'Loading the galaxy' : 'The map could not load'}</h2>
      <p>
        {loading
          ? 'Fetching planets, fleets and factions.'
          : 'The galaxy records did not answer. Nothing you saved is lost.'}
      </p>
      {!loading && (
        <button type="button" className="con-key" data-lit="" onClick={() => void retryLoad()}>
          Try again
        </button>
      )}
    </div>
  );
}

/* ── Stations ────────────────────────────────────────────── */

function Navigate() {
  const query = useProto((s) => s.query);
  const systems = useProto((s) => s.systems);
  const fleets = useProto((s) => s.fleets);
  const factions = useProto((s) => s.factions);
  const admin = useProto((s) => s.role === 'admin');
  const searching = Boolean(query.trim());
  const hits = useMemo<SearchHit[]>(() => {
    if (searching) return search({ systems, fleets }, query, 24);
    // Before typing: the capitals and the largest fleets are where most journeys start.
    const capitals = systems
      .filter((s) => s.importance === 'capital')
      .flatMap((s) => search({ systems: [s], fleets: [] }, s.name, 1));
    const largest = [...fleets].sort((a, b) => b.shipCount - a.shipCount).slice(0, 5);
    return [
      ...capitals,
      ...largest.flatMap((f) => search({ systems: [], fleets: [f] }, f.name, 1)),
    ];
  }, [systems, fleets, query, searching]);
  // The filter belongs to this station, so it goes when the station does.
  useEffect(() => () => setQuery(''), []);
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
              select(hit.selection, 'close');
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
  const [managing, setManaging] = useState(false);
  const stats = useFactionStats();
  const hidden = useProto((s) => s.hiddenFactions);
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
          const on = !hidden[f.id];
          return (
            <li key={f.id}>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                className="con-toggle"
                style={{ ['--lamp' as string]: f.color }}
                onClick={() => toggleFaction(f.id)}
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

const LAYERS: Array<[LayerId, string, string]> = [
  ['fleets', 'Fleets', 'Every fleet marker'],
  ['labels', 'Names', 'Names of planets and fleets'],
  ['traffic', 'Civilian traffic', 'Freighters moving between systems'],
];

function Display({ admin }: { admin: boolean }) {
  const layers = useProto((s) => s.layers);
  return (
    <div className="con-switchboard">
      <ul className="con-big">
        {LAYERS.map(([id, label, detail]) => (
          <li key={id}>
            <button
              type="button"
              role="switch"
              aria-checked={layers[id]}
              className="con-toggle"
              onClick={() => toggleLayer(id)}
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
      <p className="con-note">
        The map shows the Old Republic Era. The year is on the raised part of the desk
        {admin ? ', where you can change it' : ''}.
      </p>
    </div>
  );
}

function ShipSystems({ admin, onTour }: { admin: boolean; onTour: () => void }) {
  const name = useProto((s) => s.accountName);
  const view = useViewName();
  return (
    <div className="con-switchboard">
      <ul className="con-big">
        <li>
          <a href="/" className="con-toggle">
            <Home aria-hidden="true" />
            <span>
              AlphaSec
              <small>Back to the main site</small>
            </span>
          </a>
        </li>
        <Action icon={<Download aria-hidden="true" />} onClick={() => download(view)}>
          Download map
          <small>Save this view as a picture</small>
        </Action>
        <Action icon={<HelpCircle aria-hidden="true" />} onClick={onTour}>
          Replay tour
          <small>A short walk around the desk</small>
        </Action>
        <Action icon={<MessageSquareText aria-hidden="true" />} onClick={openFeedback}>
          Send feedback
          <small>Tell us what to fix</small>
        </Action>
        {admin && (
          <Action icon={<Settings aria-hidden="true" />} onClick={openAdmin}>
            Admin page
            <small>Users and history</small>
          </Action>
        )}
        <Action icon={<LogOut aria-hidden="true" />} onClick={signOut}>
          Sign out
          <small>{name}</small>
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
  const [kind, setKind] = useState<'planet' | 'fleet'>('planet');
  const [planet, setPlanet] = useState(newPlanetDraft);
  const [fleet, setFleet] = useState(newFleetDraft);
  const [preset, setPreset] = useState<string | null>('terran');
  const draft = kind === 'planet' ? planet : fleet;
  const ready = Boolean(draft.name.trim());
  const steer = () => {
    if (!ready) return;
    startPlacement(kind === 'planet' ? { kind, draft: planet } : { kind, draft: fleet });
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
            onClick={() => setKind('planet')}
          >
            Planet
          </button>
          <button
            type="button"
            className="con-key"
            aria-pressed={kind === 'fleet'}
            onClick={() => setKind('fleet')}
          >
            Fleet
          </button>
        </div>
        <TextField
          key={kind}
          label="Name"
          value={draft.name}
          maxLength={kind === 'planet' ? 30 : 60}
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
            activeId={preset}
            onPick={(p) => {
              setPreset(p.id);
              setPlanet({
                ...planet,
                type: p.planetType,
                appearance: { ...p.appearance, seed: planet.appearance.seed },
              });
            }}
          />
        ) : (
          <ShipsEditor
            entries={fleet.composition}
            onChange={(composition) =>
              setFleet({
                ...fleet,
                composition,
                modelType: composition.find((e) => e.modelType)?.modelType ?? fleet.modelType,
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
        {!ready && <p className="p-hint">It needs a name first.</p>}
      </Column>
    </form>
  );
}

function Placing({ placement }: { placement: Placement }) {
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
          onClick={() => placeAt(mapCamera.centre())}
        >
          <Crosshair aria-hidden="true" />
          Set it down here
        </button>
        <button type="button" className="con-key con-tall" onClick={cancelPlacement}>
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
  const admin = useProto((s) => s.role === 'admin');
  const faction = useFaction(factionOf(resolved));
  const kind =
    resolved.kind === 'planet'
      ? planetType(resolved.planet)
      : resolved.kind === 'fleet'
        ? 'Fleet'
        : 'System';
  const alert = resolved.kind === 'planet' ? planetAlert(resolved.planet) : null;
  return (
    <Columns scrollKey={`${targetKey(resolved)}${armed}`}>
      <Column>
        <PanelHeading focusKey={targetKey(resolved)}>{nameOf(resolved)}</PanelHeading>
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
            onClick={() => select({ kind: 'system', id: resolved.system.id })}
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
            <button
              type="button"
              className="con-key"
              onClick={() => startPlacement(moveTarget(resolved))}
            >
              <Move aria-hidden="true" />
              Move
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
        <Column title="Command">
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
          <p>{system.description}</p>
        </Column>
        <Column title={count(system.planets.length, 'planet')} wide>
          <ul className="con-planets">
            {system.planets.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="con-toggle"
                  onClick={() => select({ kind: 'planet', id: p.id, systemId: system.id })}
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
        <p className="con-record">{planet.description || 'Nothing has been written yet.'}</p>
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
  const marker = (
    <Column title="On the map">
      <MarkerSizeOf resolved={resolved} />
      {isCustom(resolved) && (
        <DeleteButton
          what={
            resolved.kind === 'fleet' ? 'fleet' : resolved.kind === 'planet' ? 'planet' : 'system'
          }
          onDelete={() => removeSelected(resolved)}
        />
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
    return (
      <>
        <Column title="System" wide>
          <TextArea
            label="Description"
            value={resolved.system.description}
            onChange={(description) => patchSystem(resolved.system.id, { description })}
          />
        </Column>
        {marker}
      </>
    );
  }
  const { planet, system } = resolved;
  return (
    <>
      <Column title="Who controls it">
        <ControlEditor planet={planet} />
      </Column>
      <Column title="Record" wide>
        <PlanetRecordFields planet={planet} />
      </Column>
      <Column title="The world" wide>
        <PlanetNameFields planet={planet} system={system} />
        <PlanetWorldFields planet={planet} />
      </Column>
      <Column title="Look" wide>
        <LookEditor planet={planet} />
      </Column>
      {marker}
    </>
  );
}

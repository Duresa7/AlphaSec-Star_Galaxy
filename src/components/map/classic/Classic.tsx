import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import * as Popover from '@radix-ui/react-popover';
import {
  ArrowLeft,
  Clock,
  Download,
  Eye,
  EyeOff,
  Globe,
  Globe2,
  HelpCircle,
  MessageSquareText,
  Minus,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Settings,
  SlidersHorizontal,
} from 'lucide-react';
import type { NewKind, Placement } from '@/types';
import { useRole } from '@/hooks/useRole';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { TITLE, useAccount, useViewName } from '../core/account';
import {
  askToStartOver,
  buildPlaced,
  cancelPlacing,
  canPlace,
  isWorkedOn,
  newThing,
  setDown,
} from '../core/actions';
import { FactionManager } from '../core/FactionManager';
import { IconButton, Stepper } from '../core/fields';
import {
  isEditingFactions,
  useFactionStats,
  useHiddenFactions,
  useInsets,
  useMapKeys,
  type LoadState,
} from '../core/hooks';
import type { LookProps } from '../core/look';
import { useLoadProblem, useSaving } from '../core/saving';
import { findPlaces, type SearchHit } from '../core/search';
import {
  backToMap,
  choose,
  clearSelection,
  markerIdOf,
  showWholeGalaxy,
  useCloseUp,
  useLoadSoon,
  useResolved,
  zoomIn,
  zoomOut,
} from '../core/selection';
import { count } from '../core/text';
import { Tour, type TourStep } from '../core/Tour';
import { useMapHandlers } from '../scene/handlers';
import { screenSpots } from '../scene/markers';
import { CollapsedPanel, InfoPanel } from './InfoPanel';
import { NewLooks } from './NewLooks';
import { Unsaved } from './Unsaved';
import './classic.css';

/*
 * Classic: the map as it was before there were several looks, for everyone who knows it. Every
 * button and panel is where it used to be. What is under them is shared with the other looks.
 */

const TOUR: TourStep[] = [
  {
    title: 'Welcome, Commander',
    body: 'Drag to move, scroll to zoom. Click a planet or fleet to see it, double-click to fly there.',
  },
  {
    target: '[data-tour="rail"]',
    title: 'Command Modules',
    body: 'Search the map, compare factions, or see the year.',
  },
  {
    target: '[data-tour="controls"]',
    title: 'Map Controls',
    body: 'Show or hide factions, fleets and labels.',
  },
  {
    target: '[data-tour="zoom"]',
    title: 'Zoom Controls',
    body: 'Zoom in, zoom out, or see the whole galaxy again.',
  },
];

/** The info panel with its margins. */
const PANEL = 512;

type Module = 'search' | 'overview' | 'timeline' | 'controls';

const RAIL: Array<{ id: Module; label: string; icon: ReactNode }> = [
  { id: 'search', label: 'Search', icon: <Search aria-hidden="true" /> },
  { id: 'overview', label: 'Galaxy Overview', icon: <Globe2 aria-hidden="true" /> },
  { id: 'timeline', label: 'Timeline', icon: <Clock aria-hidden="true" /> },
];

export default function Classic({ load, onRetry, tour, onTour }: LookProps) {
  const resolved = useResolved();
  const { isAdmin: admin } = useRole();
  const closeUp = useCloseUp();
  const account = useAccount();
  const placement = useGalaxyUIStore((s) => s.placement);
  const uiHidden = useGalaxyUIStore((s) => s.uiHidden);
  const setUiHidden = useGalaxyUIStore((s) => s.setUiHidden);
  const setQuery = useGalaxyUIStore((s) => s.setSearchQuery);
  const saving = useSaving() !== null;
  const lost = useGalaxyDataStore((s) => s.loadError !== null);

  const [module, setModule] = useState<Module | null>(() =>
    admin && isEditingFactions() ? 'controls' : null,
  );
  const [collapsed, setCollapsed] = useState(false);

  const open = (next: Module | null) => {
    // What is searched for dims the rest of the map, so it goes with its field.
    if (next !== 'search') setQuery('');
    setModule(next);
  };
  const toggle = (id: Module) => open(module === id ? null : id);

  // While something is being placed, nothing lies over the map that does not have to.
  const [wasPlacing, setWasPlacing] = useState(placement !== null);
  if (wasPlacing !== (placement !== null)) {
    setWasPlacing(placement !== null);
    if (placement) setModule(null);
  }

  const described = placement ? null : resolved;
  const panel = described !== null && !collapsed;

  // On the map the galaxy stays where it is, unless the panel would hide what it describes.
  const pinnedId = resolved ? markerIdOf(resolved) : '';
  const [covered, setCovered] = useState(false);
  useLayoutEffect(() => {
    const spot = screenSpots.get(pinnedId);
    setCovered(panel && Boolean(spot && spot.x > window.innerWidth - PANEL));
  }, [panel, pinnedId]);
  useInsets(
    { left: 0, right: panel && (closeUp || covered) ? PANEL : 0, top: 100, bottom: 84 },
    !closeUp,
  );

  useMapHandlers({
    dragMarkers: true,
    placing: 'drop',
    onPick: ({ kind, id }, double) => choose({ kind, id }, double),
    onEmptyClick: () => {
      if (closeUp) clearSelection();
    },
    onDrop: () => {
      if (isReady(placement)) void setDown();
    },
  });

  useMapKeys({
    onSearch: () => {
      setUiHidden(false);
      open('search');
      document.querySelector<HTMLInputElement>('.cls-search input')?.focus();
    },
    onEscape: () => {
      if (uiHidden) setUiHidden(false);
      else if (placement) cancelPlacing();
      else if (module) open(null);
      else if (closeUp) backToMap();
      else clearSelection();
    },
  });

  const ready = load === 'ready';
  const shown = ready && !uiHidden;
  return (
    <>
      <div className="cls-corner">
        <Expander
          label={uiHidden ? 'Show UI' : 'Hide UI'}
          icon={uiHidden ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
          onClick={() => setUiHidden(!uiHidden)}
        />
        {!uiHidden && (
          <>
            {ready && (
              <Expander
                label="Download Map"
                icon={<Download aria-hidden="true" />}
                onClick={account.download}
              />
            )}
            <Expander
              label="Feedback"
              icon={<MessageSquareText aria-hidden="true" />}
              onClick={account.openFeedback}
            />
            {ready && (
              <Expander
                label="Replay Tour"
                icon={<HelpCircle aria-hidden="true" />}
                onClick={() => {
                  open(null);
                  onTour(true);
                }}
              />
            )}
          </>
        )}
      </div>

      {!uiHidden && (
        <>
          <Title />
          <div className="cls-account">
            {described && collapsed && (
              <CollapsedPanel resolved={described} onOpen={() => setCollapsed(false)} />
            )}
            <div className="cls-shell">
              <span title={account.name}>{account.name}</span>
              <button type="button" onClick={account.openSettings}>
                Settings
              </button>
              <button type="button" onClick={account.signOut}>
                Sign Out
              </button>
            </div>
          </div>
          <Link to="/" className="cls-button cls-home">
            <ArrowLeft aria-hidden="true" />
            AlphaSec
          </Link>
          {admin && (
            <Link to="/admin" className="cls-button cls-admin">
              <Settings aria-hidden="true" />
              Admin
            </Link>
          )}
          {!ready && <LoadCard load={load} onRetry={onRetry} />}
        </>
      )}

      {shown && (
        <>
          <nav className="cls-rail" aria-label="Command modules" data-tour="rail">
            {RAIL.map(({ id, label, icon }) => (
              <button
                key={id}
                type="button"
                aria-label={label}
                aria-expanded={module === id}
                onClick={() => toggle(id)}
              >
                {icon}
                <span aria-hidden="true">{label}</span>
              </button>
            ))}
          </nav>
          {module === 'search' && <SearchPanel onDone={() => open(null)} />}
          {module === 'overview' && <Overview />}
          {module === 'timeline' && <Timeline admin={admin} />}
          {module === 'controls' && <Controls admin={admin} />}

          <div className="cls-bar">
            <Expander
              label="Map Controls"
              large
              active={module === 'controls'}
              data-tour="controls"
              icon={<SlidersHorizontal aria-hidden="true" />}
              onClick={() => toggle('controls')}
            />
            {admin && (
              <>
                <CreateButton kind="planet" onOpen={() => open(null)} />
                <CreateButton kind="fleet" onOpen={() => open(null)} />
              </>
            )}
          </div>
          {placement && <PlacementNotice placement={placement} />}
          <EmptyHint admin={admin} />

          <div
            className="cls-zoom"
            role="group"
            aria-label="Zoom"
            data-tour="zoom"
            data-beside={panel ? '' : undefined}
          >
            <IconButton className="cls-button" label="Zoom in" onClick={zoomIn}>
              <Plus aria-hidden="true" />
            </IconButton>
            <IconButton className="cls-button" label="Zoom out" onClick={zoomOut}>
              <Minus aria-hidden="true" />
            </IconButton>
            <IconButton className="cls-button" label="Whole galaxy" onClick={showWholeGalaxy}>
              <RefreshCw aria-hidden="true" />
            </IconButton>
          </div>
          {closeUp && (
            <button type="button" className="cls-button cls-back" onClick={backToMap}>
              <ArrowLeft aria-hidden="true" />
              Galaxy Map
            </button>
          )}

          <div className="cls-side" data-saving={(admin || lost) && saving ? '' : undefined}>
            {panel && described && (
              <InfoPanel
                resolved={described}
                onCollapse={() => setCollapsed(true)}
                onClose={clearSelection}
              />
            )}
            {(admin || lost) && <Unsaved />}
          </div>

          <NewLooks quiet={tour || module !== null || placement !== null} />
        </>
      )}
      {tour && shown && <Tour steps={TOUR} onClose={() => onTour(false)} />}
    </>
  );
}

const isReady = (placement: Placement | null) =>
  placement !== null && (placement.kind === 'move' || canPlace(placement.draft));

/* ── Around the edges ────────────────────────────────────── */

/** A round button that says what it is once it is pointed at. */
function Expander({
  label,
  icon,
  large,
  active,
  ...rest
}: {
  label: string;
  icon: ReactNode;
  large?: boolean;
  active?: boolean;
} & Omit<React.ComponentProps<'button'>, 'children' | 'className'>) {
  return (
    <button
      type="button"
      className="cls-expander"
      data-large={large ? '' : undefined}
      aria-expanded={active}
      {...rest}
    >
      {icon}
      <span>
        <b>{label}</b>
      </span>
    </button>
  );
}

function Title() {
  const view = useViewName();
  return (
    <div className="cls-title" aria-hidden="true">
      <strong>{TITLE}</strong>
      <span>{view}</span>
    </div>
  );
}

function LoadCard({ load, onRetry }: { load: LoadState; onRetry: () => void }) {
  const problem = useLoadProblem();
  if (load === 'loading') return null;
  return (
    <div className="cls-panel cls-middle" role="alert">
      <h2 className="cls-label">The map could not load</h2>
      <p>{problem}</p>
      <button type="button" className="cls-button" autoFocus onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

function EmptyHint({ admin }: { admin: boolean }) {
  const empty = useGalaxyDataStore((s) => s.systems.length + s.fleets.length === 0);
  const placing = useGalaxyUIStore((s) => s.placement !== null);
  if (!empty || placing) return null;
  return (
    <div className="cls-panel cls-middle">
      <h2 className="cls-label">Nothing charted yet</h2>
      <p>
        {admin
          ? 'Use the buttons below to create the first planet or fleet.'
          : 'Planets and fleets will appear here once they are added.'}
      </p>
    </div>
  );
}

/* ── The three modules of the rail ───────────────────────── */

function PanelLabel({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <h2 className="cls-label cls-head">
      {icon}
      {children}
    </h2>
  );
}

const HIT_BADGE: Record<SearchHit['kind'], string> = { system: 'LOC', planet: 'PLN', fleet: 'FLT' };

function SearchPanel({ onDone }: { onDone: () => void }) {
  const systems = useGalaxyDataStore((s) => s.systems);
  const fleets = useGalaxyDataStore((s) => s.fleets);
  const query = useGalaxyUIStore((s) => s.searchQuery);
  const setQuery = useGalaxyUIStore((s) => s.setSearchQuery);
  const hits = findPlaces(query, systems, fleets);
  useLoadSoon(hits[0]?.selection);
  const go = ({ selection }: SearchHit) => {
    onDone();
    // Nothing can be put down where this leads.
    if (useGalaxyUIStore.getState().placement) cancelPlacing();
    choose(selection, true);
  };
  return (
    <form
      className="cls-module cls-search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (hits.length) go(hits[0]);
      }}
    >
      <div className="cls-panel">
        <PanelLabel icon={<Search aria-hidden="true" />}>Search Nav</PanelLabel>
        <div className="cls-search-field">
          <Search aria-hidden="true" />
          <input
            type="text"
            className="p-input"
            aria-label="Search"
            placeholder="System, planet, fleet..."
            value={query}
            autoFocus
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>
      {query.trim().length > 1 && (
        <div className="cls-panel cls-hits">
          {hits.map((hit) => (
            <button key={hit.key} type="button" onClick={() => go(hit)}>
              <i data-kind={hit.kind} aria-hidden="true">
                {HIT_BADGE[hit.kind]}
              </i>
              <span>
                {hit.name}
                <small>{hit.detail}</small>
              </span>
            </button>
          ))}
          {!hits.length && <p>Nothing matches “{query.trim()}”.</p>}
        </div>
      )}
    </form>
  );
}

function Overview() {
  const stats = useFactionStats();
  return (
    <section className="cls-module cls-panel" aria-label="Galaxy Overview">
      <PanelLabel icon={<Globe2 aria-hidden="true" />}>Galaxy Overview</PanelLabel>
      <ul className="cls-overview">
        {stats
          .filter((f) => f.planets + f.fleets + f.ships > 0)
          .map((f) => (
            <li key={f.id} style={{ ['--tone' as string]: f.barColor }}>
              <i aria-hidden="true" />
              <span className="cls-tone">{f.label}</span>
              {(
                [
                  [f.planets, 'PLN', 'planets'],
                  [f.fleets, 'FLTS', 'fleets'],
                  [f.ships, 'SHIPS', 'ships'],
                ] as const
              ).map(([value, short, word]) => (
                <span key={word} className="cls-metric">
                  {value}
                  <abbr title={word}>{short}</abbr>
                </span>
              ))}
            </li>
          ))}
      </ul>
    </section>
  );
}

function Timeline({ admin }: { admin: boolean }) {
  const year = useGalaxyDataStore((s) => s.currentYear);
  const setYear = useGalaxyDataStore((s) => s.setCurrentYear);
  return (
    <section className="cls-module cls-panel" aria-label="Timeline">
      <PanelLabel icon={<Clock aria-hidden="true" />}>Timeline</PanelLabel>
      <p>Old Republic Era</p>
      <div className="cls-year">
        <span>Current Year</span>
        {admin ? (
          <Stepper label="Year" value={year} min={-99999} onChange={setYear} />
        ) : (
          <b>{year}</b>
        )}
        <small>ATC</small>
      </div>
    </section>
  );
}

/* ── Map controls ────────────────────────────────────────── */

function Filter({
  on,
  tone,
  onClick,
  children,
}: {
  on: boolean;
  tone: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="cls-filter"
      aria-pressed={on}
      style={{ ['--tone' as string]: tone }}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Controls({ admin }: { admin: boolean }) {
  const [managing, setManaging] = useState(isEditingFactions);
  const stats = useFactionStats();
  const ui = useGalaxyUIStore();
  const someHidden = useHiddenFactions();
  return (
    <section className="cls-panel cls-controls" aria-label="Map Controls">
      <PanelLabel icon={<SlidersHorizontal aria-hidden="true" />}>Map Controls</PanelLabel>
      {admin && (
        <div className="cls-tabs">
          <button type="button" aria-pressed={!managing} onClick={() => setManaging(false)}>
            Filters
          </button>
          <button type="button" aria-pressed={managing} onClick={() => setManaging(true)}>
            Manage Factions
          </button>
        </div>
      )}
      {admin && managing ? (
        <FactionManager addLabel="Create Faction" />
      ) : (
        <>
          <h3 className="cls-small">
            Factions
            {someHidden && (
              <button type="button" className="cls-link" onClick={ui.showAllFactions}>
                Show all factions
              </button>
            )}
          </h3>
          <div className="cls-filters">
            {stats.map((f) => (
              <Filter
                key={f.id}
                on={ui.factionFilters[f.id] !== false}
                tone={f.barColor}
                onClick={() => ui.toggleFactionFilter(f.id)}
              >
                {f.label}
              </Filter>
            ))}
          </div>
          <hr className="cls-divider" />
          <h3 className="cls-small">Layers</h3>
          <div className="cls-filters">
            <Filter on={ui.showFleets} tone="#dc143c" onClick={ui.toggleFleets}>
              Fleets
            </Filter>
            <Filter on={ui.showLabels} tone="#c8aa6e" onClick={ui.toggleLabels}>
              Labels
            </Filter>
            <Filter on={ui.showCivilianTraffic} tone="#00f0ff" onClick={ui.toggleCivilianTraffic}>
              Civilian Traffic
            </Filter>
          </div>
        </>
      )}
    </section>
  );
}

/* ── Making something ────────────────────────────────────── */

const CREATE = {
  planet: {
    label: 'Create Planet',
    title: 'Custom Planets',
    action: 'Design Planet',
    icon: <Globe aria-hidden="true" />,
  },
  fleet: {
    label: 'Create Fleet',
    title: 'Custom Fleets',
    action: 'Design Fleet',
    icon: <Rocket aria-hidden="true" />,
  },
} satisfies Record<NewKind, { label: string; title: string; action: string; icon: ReactNode }>;

function CreateButton({ kind, onOpen }: { kind: NewKind; onOpen: () => void }) {
  const { label, title, action, icon } = CREATE[kind];
  const [open, setOpen] = useState(false);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const placed = useGalaxyDataStore((s) =>
    kind === 'planet'
      ? s.systems.filter((system) => system.isCustom).length
      : s.fleets.filter((fleet) => fleet.isCustom).length,
  );
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (next) onOpen();
        setOpen(next);
      }}
    >
      <Popover.Trigger asChild>
        <Expander
          ref={(el) => setRoot(el?.closest<HTMLElement>('.map-root') ?? null)}
          label={label}
          large
          active={open}
          icon={icon}
        />
      </Popover.Trigger>
      <Popover.Portal container={root}>
        <Popover.Content
          className="cls-panel cls-create"
          side="top"
          sideOffset={16}
          collisionPadding={12}
          aria-label={title}
        >
          <PanelLabel icon={icon}>{title}</PanelLabel>
          <Kept kind={kind} />
          <button
            type="button"
            className="cls-button"
            onClick={() => {
              setOpen(false);
              const { placement, setPlacement, setBuilder } = useGalaxyUIStore.getState();
              // Moving something and making something do not go together.
              if (placement?.kind === 'move') setPlacement(null);
              setBuilder(newThing(kind));
            }}
          >
            <Plus aria-hidden="true" />
            {action}
          </button>
          {placed > 0 && <p>{count(placed, `custom ${kind}`)} placed</p>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** What was begun and not placed yet, which is where the builder goes on. */
function Kept({ kind }: { kind: NewKind }) {
  useGalaxyUIStore((s) => s.drafts);
  const thing = newThing(kind);
  if (!isWorkedOn(thing)) return null;
  return (
    <p>
      {thing.draft.name.trim() || `Your ${kind}`} is not placed yet.{' '}
      <button type="button" className="cls-link" onClick={() => askToStartOver(thing)}>
        Start over
      </button>
    </p>
  );
}

function PlacementNotice({ placement }: { placement: Placement }) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const at = document.activeElement;
    if (!at || at === document.body) cancel.current?.focus();
  }, []);
  const ready = isReady(placement);
  return (
    <div className="cls-panel cls-notice" role="status">
      <p>
        {placement.kind === 'move'
          ? `Click on the map to move ${placement.name}`
          : ready
            ? `Click on the map to place your ${placement.kind}`
            : `Your ${placement.kind} needs a name first`}
      </p>
      {placement.kind !== 'move' && (
        <button type="button" className="cls-link" onClick={buildPlaced}>
          {CREATE[placement.kind].action}
        </button>
      )}
      <button ref={cancel} type="button" className="cls-link" onClick={() => cancelPlacing()}>
        Cancel
      </button>
    </div>
  );
}

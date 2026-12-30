import { useMemo, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import * as Popover from '@radix-ui/react-popover';
import { Command } from 'cmdk';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  HelpCircle,
  LogOut,
  Maximize2,
  MessageSquareText,
  Minus,
  MoreHorizontal,
  Move,
  Plus,
  RefreshCw,
  Search,
  Settings,
  X,
} from 'lucide-react';
import {
  cancelPlacement,
  discardAll,
  removeSelected,
  retryLoad,
  saveAll,
  select,
  setAltitude,
  setQuery,
  settleConflict,
  setUiHidden,
  setYear,
  startPlacement,
  toggleFaction,
  toggleLayer,
  undo,
  useProto,
  type FleetDraft,
  type PlanetDraft,
  type Resolved,
} from '../core/store';
import { search } from '../core/search';
import { MapScene } from '../scene/MapScene';
import { SCENES } from '../scene/theme';
import { resetView, zoomIn, zoomOut } from '../scene/mapApi';
import {
  ControlBars,
  ControlEditor,
  DeleteButton,
  Dot,
  FactionManager,
  FactionSelect,
  IconButton,
  LookEditor,
  PanelHeading,
  PresetPicker,
  ShipList,
  ShipsEditor,
  Stepper,
  Switch,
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
  type FactionStat,
} from '../shared/hooks';
import { count, planetAlert, planetType, strength, systemNotables } from '../shared/text';
import { newFleetDraft, newPlanetDraft } from '../shared/drafts';
import { Sheet } from '../shared/Sheet';
import { Tour, type TourStep } from '../shared/Tour';
import { download, openAdmin, openFeedback, signOut, TITLE, useViewName } from '../shared/site';
import { SignedOut } from '../shared/SignedOut';
import { patchSystem } from '../core/store';
import './calm.css';

/*
 * Calm: one sidebar holds everything. It works like pages in a book: the galaxy, then a place,
 * then its form. Going a page deeper takes the camera deeper, and Back undoes both.
 */

const SIDEBAR = 392;

type Page = 'home' | 'factions' | 'planet' | 'fleet';

const TOUR: TourStep[] = [
  {
    title: 'Welcome, Commander',
    body: 'This is a live chart of the Old Republic. Drag to move around it and scroll to zoom.',
  },
  {
    target: '[data-tour="search"]',
    title: 'Find anything',
    body: 'Type the name of a planet, system or fleet. Press the slash key to jump here.',
  },
  {
    target: '[data-tour="factions"]',
    title: 'Who holds what',
    body: 'Every faction with its planets and fleets. The eye hides a faction on the map, and the name opens its list.',
  },
  {
    target: '[data-tour="add"]',
    title: 'Add to the galaxy',
    body: 'Name a planet or fleet, then click the map where it belongs.',
  },
  {
    target: '[data-tour="zoom"]',
    title: 'Zoom',
    body: 'Zoom in and out, or bring the whole galaxy back into view.',
  },
];

export function Calm() {
  const phone = useIsPhone();
  const reduce = useReducedMotion();
  const resolved = useResolved();
  const role = useProto((s) => s.role);
  const query = useProto((s) => s.query);
  const altitude = useProto((s) => s.altitude);
  const placement = useProto((s) => s.placement);
  const uiHidden = useProto((s) => s.uiHidden);
  const justPlaced = useProto((s) => s.justPlaced);
  const loadState = useProto((s) => s.loadState);
  const admin = role === 'admin';

  const [page, setPage] = useState<Page>('home');
  const [editing, setEditing] = useState(false);
  const [touring, setTouring] = useState(false);
  const [planetDraft, setPlanetDraft] = useState(newPlanetDraft);
  const [fleetDraft, setFleetDraft] = useState(newFleetDraft);
  const [snap, setSnap] = useState(1);

  // Something just set down on the map opens ready to fill in.
  const [seenPlaced, setSeenPlaced] = useState(justPlaced);
  if (justPlaced !== seenPlaced) {
    setSeenPlaced(justPlaced);
    if (justPlaced) {
      setPage('home');
      setEditing(true);
      setPlanetDraft(newPlanetDraft());
      setFleetDraft(newFleetDraft());
    }
  }

  const height = window.innerHeight;
  const heights = [124, Math.round(height * 0.5), height - 84];
  useInsets(
    uiHidden
      ? { left: 0, right: 0, top: 0, bottom: 0 }
      : phone
        ? { left: 0, right: 0, top: 70, bottom: heights[Math.min(snap, 1)] }
        : { left: SIDEBAR, right: 0, top: 64, bottom: 0 },
  );

  const showing = placement
    ? 'placing'
    : query.trim()
      ? 'search'
      : page !== 'home'
        ? page
        : resolved
          ? `${resolved.kind}:${nameKey(resolved)}`
          : 'home';
  const depth = showing === 'home' ? 0 : showing === 'placing' ? 3 : editing && resolved ? 2 : 1;
  const [trail, setTrail] = useState({ showing, depth, direction: 1 });
  if (trail.showing !== showing || trail.depth !== depth) {
    setTrail({ showing, depth, direction: depth >= trail.depth ? 1 : -1 });
  }

  const back = () => {
    if (placement) return cancelPlacement();
    if (query) return setQuery('');
    if (page !== 'home') return setPage('home');
    if (editing) return setEditing(false);
    if (altitude === 'close') return setAltitude('map');
    select(null);
  };

  useMapKeys({
    onSearch: () => {
      setUiHidden(false);
      document.querySelector<HTMLInputElement>('.calm-search input')?.focus();
    },
    onEscape: () => (uiHidden ? setUiHidden(false) : back()),
  });

  const body =
    loadState !== 'ready' ? (
      <LoadProblem />
    ) : showing === 'placing' ? (
      <Placing />
    ) : showing === 'search' ? null : showing === 'factions' ? (
      <PageFrame title="Factions" onBack={back} backTo="Galaxy">
        <FactionManager />
      </PageFrame>
    ) : showing === 'planet' ? (
      <NewPlanet draft={planetDraft} onChange={setPlanetDraft} onBack={back} />
    ) : showing === 'fleet' ? (
      <NewFleet draft={fleetDraft} onChange={setFleetDraft} onBack={back} />
    ) : resolved ? (
      <Details
        resolved={resolved}
        editing={editing && admin}
        onEdit={setEditing}
        onBack={back}
        backTo={altitude === 'close' ? 'Back to the map' : 'Galaxy'}
      />
    ) : (
      <Home admin={admin} onPage={setPage} />
    );

  const sidebar = (
    <>
      <header className="calm-head">
        <a href="/" className="calm-site">
          <ArrowLeft aria-hidden="true" />
          AlphaSec
        </a>
        <span>Galaxy Map</span>
        <Menu onTour={() => setTouring(true)} />
      </header>
      <SearchBox
        onOpen={() => {
          if (snap === 0) setSnap(1);
          setPage('home');
        }}
      >
        <div className="calm-scroll">
          <AnimatePresence mode="popLayout" initial={false} custom={trail.direction}>
            <motion.div
              key={`${showing}:${depth === 2}`}
              className="calm-page"
              custom={trail.direction}
              variants={{
                enter: (d: number) => ({ opacity: 0, x: reduce ? 0 : d * 28 }),
                rest: {
                  opacity: 1,
                  x: 0,
                  transition: { duration: 0.32, ease: [0.23, 1, 0.32, 1] },
                },
                leave: (d: number) => ({
                  opacity: 0,
                  x: reduce ? 0 : d * -20,
                  transition: { duration: 0.14, ease: [0.23, 1, 0.32, 1] },
                }),
              }}
              initial={showing === 'search' ? false : 'enter'}
              animate="rest"
              exit="leave"
            >
              {body}
            </motion.div>
          </AnimatePresence>
        </div>
      </SearchBox>
      {admin && loadState === 'ready' && <SaveBar />}
    </>
  );

  return (
    <div className="proto-map calm">
      <h1 className="sr-only">{TITLE} Galaxy Map</h1>
      {!uiHidden &&
        (phone ? (
          <Sheet
            className="calm-sheet"
            label="Map controls"
            heights={heights}
            snap={resolved && snap === 0 && !placement ? 1 : placement ? 0 : snap}
            onSnap={setSnap}
          >
            {sidebar}
          </Sheet>
        ) : (
          <aside className="calm-side" aria-label="Map controls">
            {sidebar}
          </aside>
        ))}
      <MapScene theme={SCENES.calm} placementStyle="pointer" />
      {uiHidden ? (
        <button type="button" className="p-button calm-show" onClick={() => setUiHidden(false)}>
          <Eye aria-hidden="true" />
          Show interface
        </button>
      ) : (
        !phone && (
          <div className="calm-zoom" data-tour="zoom" role="group" aria-label="Zoom">
            <IconButton label="Zoom in" onClick={zoomIn}>
              <Plus aria-hidden="true" />
            </IconButton>
            <IconButton label="Zoom out" onClick={zoomOut}>
              <Minus aria-hidden="true" />
            </IconButton>
            <IconButton
              label="Show the whole galaxy"
              onClick={() => {
                if (altitude === 'close') setAltitude('map');
                resetView();
              }}
            >
              <RefreshCw aria-hidden="true" />
            </IconButton>
          </div>
        )
      )}
      <ToastHost />
      {touring && <Tour steps={TOUR} onClose={() => setTouring(false)} />}
      <SignedOut />
    </div>
  );
}

const nameKey = (r: Resolved) =>
  r.kind === 'fleet' ? r.fleet.id : r.kind === 'planet' ? r.planet.id : r.system.id;

/* ── Frame pieces ────────────────────────────────────────── */

function PageFrame({
  title,
  backTo,
  onBack,
  children,
}: {
  title: string;
  backTo: string;
  onBack: () => void;
  children: ReactNode;
}) {
  return (
    <>
      <button type="button" className="calm-back" onClick={onBack}>
        <ArrowLeft aria-hidden="true" />
        {backTo}
      </button>
      <PanelHeading focusKey={title}>{title}</PanelHeading>
      {children}
    </>
  );
}

function Menu({ onTour }: { onTour: () => void }) {
  const [open, setOpen] = useState(false);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const name = useProto((s) => s.accountName);
  const admin = useProto((s) => s.role === 'admin');
  const view = useViewName();
  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <IconButton
          label="Account and more"
          ref={(el: HTMLButtonElement | null) =>
            setRoot(el?.closest<HTMLElement>('.proto-map') ?? null)
          }
        >
          <MoreHorizontal aria-hidden="true" />
        </IconButton>
      </Popover.Trigger>
      <Popover.Portal container={root}>
        <Popover.Content className="calm-menu" align="end" sideOffset={6} collisionPadding={12}>
          <p>
            Signed in as <b>{name}</b>
          </p>
          <button type="button" onClick={run(() => download(view))}>
            <Download aria-hidden="true" /> Download map
          </button>
          <button type="button" onClick={run(() => setUiHidden(true))}>
            <EyeOff aria-hidden="true" /> Hide interface <kbd>H</kbd>
          </button>
          <button type="button" onClick={run(onTour)}>
            <HelpCircle aria-hidden="true" /> Replay tour
          </button>
          <button type="button" onClick={run(openFeedback)}>
            <MessageSquareText aria-hidden="true" /> Send feedback
          </button>
          {admin && (
            <button type="button" onClick={run(openAdmin)}>
              <Settings aria-hidden="true" /> Admin page
            </button>
          )}
          <button type="button" onClick={run(signOut)}>
            <LogOut aria-hidden="true" /> Sign out
          </button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function SearchBox({ onOpen, children }: { onOpen: () => void; children: ReactNode }) {
  const query = useProto((s) => s.query);
  const systems = useProto((s) => s.systems);
  const fleets = useProto((s) => s.fleets);
  const factions = useProto((s) => s.factions);
  const hits = useMemo(() => search({ systems, fleets }, query, 30), [systems, fleets, query]);
  const active = Boolean(query.trim());
  // Only the field and its results sit inside Command: it claims Enter and the arrow keys for
  // everything it contains, which would break the forms below.
  return (
    <>
      <Command
        data-active={active ? '' : undefined}
        className="calm-command"
        shouldFilter={false}
        vimBindings={false}
        loop
        label="Search the galaxy"
      >
        <div className="calm-search" data-tour="search">
          <Search aria-hidden="true" />
          <Command.Input
            value={query}
            onValueChange={(v) => {
              onOpen();
              cancelPlacement();
              setQuery(v);
            }}
            onFocus={onOpen}
            placeholder="Search planets and fleets"
          />
          {active ? (
            <IconButton label="Clear search" onClick={() => setQuery('')}>
              <X aria-hidden="true" />
            </IconButton>
          ) : (
            <kbd>/</kbd>
          )}
        </div>
        {active && (
          <Command.List className="calm-scroll calm-hits">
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
            {hits.length === 0 && (
              <p className="calm-none">
                Nothing is called “{query.trim()}”. Check the spelling, or try a shorter part of the
                name.
              </p>
            )}
          </Command.List>
        )}
      </Command>
      {!active && children}
    </>
  );
}

function SaveBar() {
  const changes = useChanges();
  const saveState = useProto((s) => s.saveState);
  const conflict = useProto((s) => s.conflict);
  const canUndo = useProto((s) => s.history.length > 0);
  if (conflict) {
    return (
      <footer className="calm-save" data-tone="warn" role="alert">
        <p>
          <b>
            {conflict.by} {conflict.theirs ? 'also changed' : 'deleted'} {conflict.name}
          </b>
          {conflict.theirs
            ? `They saved a new ${conflict.detail} while you were editing.`
            : 'It is gone from the map unless you keep yours.'}
        </p>
        <div>
          <button
            type="button"
            className="p-button p-primary"
            onClick={() => settleConflict('mine')}
          >
            {conflict.theirs ? 'Keep mine' : 'Keep it'}
          </button>
          <button type="button" className="p-button" onClick={() => settleConflict('theirs')}>
            {conflict.theirs ? 'Use theirs' : 'Let it go'}
          </button>
        </div>
      </footer>
    );
  }
  if (changes.length === 0) return null;
  const failed = saveState === 'failed';
  const saving = saveState === 'saving';
  return (
    <footer className="calm-save" data-tone={failed ? 'bad' : undefined} aria-live="polite">
      <p>
        <b>
          {failed
            ? 'Could not save'
            : saving
              ? 'Saving your changes'
              : count(changes.length, 'unsaved change')}
        </b>
        {failed
          ? 'Your changes are still here. Check your connection and try again.'
          : changes
              .slice(0, 2)
              .map((c) => `${c.name}: ${c.summary}`)
              .join('. ')}
      </p>
      <div>
        <button
          type="button"
          className="p-button p-primary"
          disabled={saving}
          onClick={() => void saveAll()}
        >
          {saving ? 'Saving…' : failed ? 'Try again' : 'Save'}
        </button>
        <button type="button" className="p-button" disabled={saving} onClick={discardAll}>
          Discard
        </button>
        {canUndo && (
          <button type="button" className="p-button" disabled={saving} onClick={undo}>
            Undo last
          </button>
        )}
      </div>
    </footer>
  );
}

function LoadProblem() {
  const loading = useProto((s) => s.loadState === 'loading');
  return (
    <div className="calm-problem" role="status">
      <h2 className="p-heading">{loading ? 'Loading the galaxy' : 'The map could not load'}</h2>
      <p>
        {loading
          ? 'Fetching planets, fleets and factions.'
          : 'We could not reach the galaxy records. Nothing you saved is lost.'}
      </p>
      {!loading && (
        <button type="button" className="p-button p-primary" onClick={() => void retryLoad()}>
          Try again
        </button>
      )}
    </div>
  );
}

/* ── Home ────────────────────────────────────────────────── */

function Home({ admin, onPage }: { admin: boolean; onPage: (p: Page) => void }) {
  const stats = useFactionStats();
  const year = useProto((s) => s.year);
  const layers = useProto((s) => s.layers);
  const empty = useProto((s) => s.systems.length + s.fleets.length === 0);
  const present = stats.filter((f) => f.planets + f.fleets > 0);
  const absent = stats.filter((f) => f.planets + f.fleets === 0);
  return (
    <>
      <div className="calm-year">
        <span>Old Republic Era</span>
        {admin ? (
          <>
            <Stepper label="Year" value={year} min={-99999} onChange={setYear} />
            <span>ATC</span>
          </>
        ) : (
          <b>{year} ATC</b>
        )}
      </div>
      {admin && (
        <div className="calm-add" data-tour="add">
          <button type="button" className="p-button" onClick={() => onPage('planet')}>
            <Plus aria-hidden="true" /> New planet
          </button>
          <button type="button" className="p-button" onClick={() => onPage('fleet')}>
            <Plus aria-hidden="true" /> New fleet
          </button>
        </div>
      )}
      <section data-tour="factions">
        <div className="calm-section">
          <h2>Factions</h2>
          {admin && (
            <button type="button" className="p-link" onClick={() => onPage('factions')}>
              Manage
            </button>
          )}
        </div>
        {empty && (
          <p className="p-empty calm-pad">
            {admin
              ? 'The galaxy is empty. Add the first planet or fleet above.'
              : 'Nothing has been charted yet.'}
          </p>
        )}
        <ul className="calm-factions">
          {[...present, ...absent].map((f) => (
            <FactionRow key={f.id} faction={f} />
          ))}
        </ul>
      </section>
      <section>
        <div className="calm-section">
          <h2>Show on the map</h2>
        </div>
        <Switch checked={layers.fleets} onChange={() => toggleLayer('fleets')}>
          Fleets
        </Switch>
        <Switch checked={layers.labels} onChange={() => toggleLayer('labels')}>
          Names
        </Switch>
        <Switch checked={layers.traffic} onChange={() => toggleLayer('traffic')}>
          Civilian traffic
        </Switch>
      </section>
    </>
  );
}

function FactionRow({ faction: f }: { faction: FactionStat }) {
  const [open, setOpen] = useState(false);
  const hidden = useProto((s) => Boolean(s.hiddenFactions[f.id]));
  const systems = useProto((s) => s.systems);
  const fleets = useProto((s) => s.fleets);
  const anything = f.planets + f.fleets > 0;
  const places = open
    ? [
        ...systems.flatMap((system) =>
          system.planets
            .filter((p) => p.faction === f.id)
            .map((p) => ({
              id: p.id,
              name: p.name,
              kind: 'Planet',
              go: { kind: 'planet', id: p.id, systemId: system.id } as const,
            })),
        ),
        ...fleets
          .filter((fleet) => fleet.faction === f.id)
          .map((fleet) => ({
            id: fleet.id,
            name: fleet.name,
            kind: 'Fleet',
            go: { kind: 'fleet', id: fleet.id } as const,
          })),
      ]
    : [];
  return (
    <li data-hidden={hidden ? '' : undefined}>
      <div>
        <button
          type="button"
          className="calm-faction"
          aria-expanded={open}
          disabled={!anything}
          onClick={() => setOpen(!open)}
        >
          <Dot color={f.color} />
          <span>
            {f.label}
            <small>
              {anything
                ? [
                    f.planets && count(f.planets, 'planet'),
                    f.fleets && count(f.fleets, 'fleet'),
                    f.ships && count(f.ships, 'ship'),
                  ]
                    .filter(Boolean)
                    .join(', ')
                : 'Nothing yet'}
            </small>
          </span>
          {anything &&
            (open ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />)}
        </button>
        <IconButton
          label={hidden ? `Show ${f.label} on the map` : `Hide ${f.label} on the map`}
          aria-pressed={!hidden}
          onClick={() => toggleFaction(f.id)}
        >
          {hidden ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </IconButton>
      </div>
      {open && (
        <ul className="calm-places">
          {places.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => select(p.go, 'map')}>
                <span>{p.name}</span>
                <small>{p.kind}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/* ── Creating ────────────────────────────────────────────── */

function NewPlanet({
  draft,
  onChange,
  onBack,
}: {
  draft: PlanetDraft;
  onChange: (d: PlanetDraft) => void;
  onBack: () => void;
}) {
  const [preset, setPreset] = useState<string | null>('terran');
  return (
    <PageFrame title="New planet" backTo="Galaxy" onBack={onBack}>
      <form
        className="calm-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.name.trim()) startPlacement({ kind: 'planet', draft });
        }}
      >
        <TextField
          label="Name"
          value={draft.name}
          maxLength={30}
          autoFocus
          onChange={(name) => onChange({ ...draft, name })}
        />
        <FactionSelect
          value={draft.faction}
          onChange={(faction) => onChange({ ...draft, faction })}
        />
        <div className="p-field">
          <span className="calm-label">Kind of world</span>
          <PresetPicker
            activeId={preset}
            onPick={(p) => {
              setPreset(p.id);
              onChange({
                ...draft,
                type: p.planetType,
                appearance: { ...p.appearance, seed: draft.appearance.seed },
              });
            }}
          />
        </div>
        <button type="submit" className="p-button p-primary" disabled={!draft.name.trim()}>
          Choose a place on the map
        </button>
        <p className="p-hint">Everything else can be filled in once it is on the map.</p>
      </form>
    </PageFrame>
  );
}

function NewFleet({
  draft,
  onChange,
  onBack,
}: {
  draft: FleetDraft;
  onChange: (d: FleetDraft) => void;
  onBack: () => void;
}) {
  return (
    <PageFrame title="New fleet" backTo="Galaxy" onBack={onBack}>
      <form
        className="calm-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.name.trim()) startPlacement({ kind: 'fleet', draft });
        }}
      >
        <TextField
          label="Name"
          value={draft.name}
          maxLength={60}
          autoFocus
          onChange={(name) => onChange({ ...draft, name })}
        />
        <TextField
          label="Commander, if known"
          value={draft.commander}
          onChange={(commander) => onChange({ ...draft, commander })}
        />
        <FactionSelect
          value={draft.faction}
          onChange={(faction) => onChange({ ...draft, faction })}
        />
        <button type="submit" className="p-button p-primary" disabled={!draft.name.trim()}>
          Choose a place on the map
        </button>
      </form>
      <div className="calm-section">
        <h2>Ships</h2>
      </div>
      <ShipsEditor
        entries={draft.composition}
        onChange={(composition) =>
          onChange({
            ...draft,
            composition,
            modelType: composition.find((e) => e.modelType)?.modelType ?? draft.modelType,
          })
        }
      />
    </PageFrame>
  );
}

function Placing() {
  const placement = useProto((s) => s.placement);
  if (!placement) return null;
  const name = placement.kind === 'move' ? placement.name : placement.draft.name;
  return (
    <div className="calm-problem" role="status">
      <h2 className="p-heading">Where should {name} go?</h2>
      <p>Click the map to set it down. You can still drag to move around and scroll to zoom.</p>
      <button type="button" className="p-button" onClick={cancelPlacement}>
        Cancel <kbd>Esc</kbd>
      </button>
    </div>
  );
}

/* ── A place or a fleet ──────────────────────────────────── */

function Details({
  resolved,
  editing,
  onEdit,
  onBack,
  backTo,
}: {
  resolved: Resolved;
  editing: boolean;
  onEdit: (on: boolean) => void;
  onBack: () => void;
  backTo: string;
}) {
  const admin = useProto((s) => s.role === 'admin');
  const altitude = useProto((s) => s.altitude);
  const faction = useFaction(factionOf(resolved));
  const name = nameOf(resolved);
  const siblings =
    resolved.kind === 'planet' && resolved.system.planets.length > 1 ? resolved.system : null;
  const subtitle =
    resolved.kind === 'planet'
      ? planetType(resolved.planet)
      : resolved.kind === 'fleet'
        ? strength(resolved.fleet).label
        : count(resolved.system.planets.length, 'planet');
  return (
    <>
      <button type="button" className="calm-back" onClick={onBack}>
        <ArrowLeft aria-hidden="true" />
        {editing ? 'Done editing' : backTo}
      </button>
      <header className="calm-title">
        <PanelHeading focusKey={nameKey(resolved)}>{name}</PanelHeading>
        <p>
          <Dot color={faction.barColor} />
          <span>
            {faction.label}, {subtitle.charAt(0).toLowerCase() + subtitle.slice(1)}
          </span>
        </p>
      </header>
      <div className="calm-actions">
        <button
          type="button"
          className="p-button"
          onClick={() => setAltitude(altitude === 'close' ? 'map' : 'close')}
        >
          <Maximize2 aria-hidden="true" />
          {altitude === 'close' ? 'See it on the map' : 'Look closer'}
        </button>
        {admin && (
          <button
            type="button"
            className={editing ? 'p-button p-primary' : 'p-button'}
            onClick={() => onEdit(!editing)}
          >
            {editing ? 'Done' : 'Edit'}
          </button>
        )}
      </div>
      {siblings && (
        <button
          type="button"
          className="p-link"
          onClick={() => select({ kind: 'system', id: siblings.id })}
        >
          Part of the {siblings.name} system
        </button>
      )}
      {editing ? <EditForm resolved={resolved} /> : <ReadView resolved={resolved} />}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="calm-block">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function Record({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  if (!text) return <p className="p-empty">Nothing has been written about this place yet.</p>;
  const long = text.length > 280;
  return (
    <div>
      <p className="calm-record" data-clamp={long && !open ? '' : undefined}>
        {text}
      </p>
      {long && (
        <button type="button" className="p-link" onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Read all of it'}
        </button>
      )}
    </div>
  );
}

function Places({ items }: { items: string[] }) {
  const [open, setOpen] = useState(false);
  const shown = open ? items : items.slice(0, 6);
  return (
    <>
      <ul className="calm-poi">
        {shown.map((p, i) => (
          <li key={`${i}-${p}`}>{p}</li>
        ))}
      </ul>
      {items.length > 6 && (
        <button type="button" className="p-link" onClick={() => setOpen(!open)}>
          {open ? 'Show fewer' : `Show all ${items.length}`}
        </button>
      )}
    </>
  );
}

function ReadView({ resolved }: { resolved: Resolved }) {
  if (resolved.kind === 'fleet') {
    const { fleet } = resolved;
    const power = strength(fleet);
    return (
      <>
        <Facts facts={fleetFacts(fleet)} />
        <Section title="Strength">
          <div
            className="calm-strength"
            role="img"
            aria-label={`${power.label}, ${power.filled} of ${power.total}`}
          >
            {Array.from({ length: power.total }, (_, i) => (
              <span key={i} data-on={i < power.filled ? '' : undefined} />
            ))}
          </div>
        </Section>
        <Section title="Ships">
          <ShipList fleet={fleet} />
        </Section>
      </>
    );
  }
  if (resolved.kind === 'system') {
    const { system } = resolved;
    const notable = systemNotables(system);
    return (
      <>
        <Record text={system.description} />
        <Facts facts={systemFacts(system)} />
        <Section title="Planets">
          {system.planets.length === 0 && <p className="p-empty">No planets charted here.</p>}
          <ul className="calm-places calm-flush">
            {system.planets.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => select({ kind: 'planet', id: p.id, systemId: system.id })}
                >
                  <span>{p.name}</span>
                  <small>{planetType(p)}</small>
                </button>
              </li>
            ))}
          </ul>
        </Section>
        {notable.length > 0 && (
          <Section title="Points of interest">
            <Places items={notable} />
          </Section>
        )}
      </>
    );
  }
  const { planet, system } = resolved;
  const alert = planetAlert(planet);
  return (
    <>
      {alert && <p className="calm-alert">{alert}</p>}
      <Record text={planet.description} />
      <Section title="Who controls it">
        <ControlBars planet={planet} />
      </Section>
      <Section title="The world">
        <Facts facts={planetFacts(planet, system)} />
      </Section>
      <Section title="Points of interest">
        {planet.notable?.length ? (
          <Places items={planet.notable} />
        ) : (
          <p className="p-empty">None recorded.</p>
        )}
      </Section>
    </>
  );
}

function EditForm({ resolved }: { resolved: Resolved }) {
  const altitude = useProto((s) => s.altitude);
  const place = (
    <Section title="On the map">
      <MarkerSizeOf resolved={resolved} />
      <button
        type="button"
        className="p-button"
        onClick={() => startPlacement(moveTarget(resolved))}
      >
        <Move aria-hidden="true" /> Move it
      </button>
      {altitude === 'map' && (
        <p className="p-hint">You can also drag its marker while this form is open.</p>
      )}
    </Section>
  );
  const remove = isCustom(resolved) && (
    <DeleteButton
      what={resolved.kind === 'fleet' ? 'fleet' : resolved.kind === 'planet' ? 'planet' : 'system'}
      onDelete={() => removeSelected(resolved)}
    />
  );
  if (resolved.kind === 'fleet') {
    return (
      <div className="calm-form">
        {resolved.fleet.isCustom && <FleetNameFields fleet={resolved.fleet} />}
        {resolved.fleet.isCustom && (
          <Section title="Ships">
            <FleetShipsFields fleet={resolved.fleet} />
          </Section>
        )}
        {place}
        {remove}
      </div>
    );
  }
  if (resolved.kind === 'system') {
    return (
      <div className="calm-form">
        <TextArea
          label="Description"
          value={resolved.system.description}
          onChange={(description) => patchSystem(resolved.system.id, { description })}
        />
        {place}
        {remove}
      </div>
    );
  }
  const { planet, system } = resolved;
  return (
    <div className="calm-form">
      <PlanetNameFields planet={planet} system={system} />
      <PlanetRecordFields planet={planet} />
      <Section title="Who controls it">
        <ControlEditor planet={planet} />
      </Section>
      <Section title="The world">
        <PlanetWorldFields planet={planet} />
      </Section>
      <Section title="Look">
        <LookEditor planet={planet} />
      </Section>
      {place}
      {remove}
    </div>
  );
}

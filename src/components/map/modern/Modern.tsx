import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Link } from 'react-router';
import * as Popover from '@radix-ui/react-popover';
import { Command } from 'cmdk';
import {
  ArrowLeft,
  CalendarDays,
  Download,
  Earth,
  Eye,
  EyeOff,
  Flag,
  HelpCircle,
  Home,
  Layers,
  LogOut,
  Maximize2,
  Menu,
  MessageSquareText,
  Minus,
  Move,
  PanelsTopLeft,
  Plus,
  Rocket,
  Search,
  Settings,
  Settings2,
  SlidersHorizontal,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type { Fleet, FleetDraft, Placement, Planet, PlanetDraft, StarSystem } from '@/types';
import { shipCatalog } from '@/data/shipCatalog';
import { useRole } from '@/hooks/useRole';
import { useFactionStore } from '@/store/factionStore';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { addCatalogShip, shipTotal } from '@/utils/fleetComposition';
import { TITLE, useAccount } from '../core/account';
import {
  askToStartOver,
  buildPlaced,
  cancelPlacing,
  canPlace,
  moveLabel,
  isWorkedOn,
  newThing,
  remove,
  setDown,
  startMoving,
  startPlacing,
  switchLook,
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
  summary,
  systemFacts,
  systemNotables,
} from '../core/describe';
import {
  ControlBars,
  ControlEditor,
  Facts,
  FleetShipsFields,
  LeadShipSelect,
  LookEditor,
  MarkerSizeOf,
  NotablePlacesField,
  PlanetWorldFields,
  PresetPicker,
  ShipList,
} from '../core/editors';
import { editFleet, editPlanet, presetOf } from '../core/edits';
import { FactionIcon, FactionSign } from '../core/FactionIcon';
import { FactionManager } from '../core/FactionManager';
import { GalaxyIcon } from '../core/GalaxyIcon';
import { FactionSelect, IconButton, PanelHeading, Stepper, Switch } from '../core/fields';
import {
  isEditingFactions,
  useFaction,
  useFactionStats,
  useHiddenFactions,
  useInsets,
  useIsPhone,
  useMapKeys,
  type LoadState,
} from '../core/hooks';
import { otherLook, type LookProps } from '../core/look';
import { ArrivalTitle, LookPicker } from '../core/overlays';
import {
  changeName,
  changeSummary,
  finishTypingFirst,
  useLoadProblem,
  useSaving,
} from '../core/saving';
import { findPlaces } from '../core/search';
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
  resolveSelection,
  showWholeGalaxy,
  useCloseUp,
  useResolved,
  zoomIn,
  zoomOut,
  type Resolved,
  type Selection,
} from '../core/selection';
import { Sheet } from '../core/Sheet';
import { count, writtenRecord } from '../core/text';
import { Tour, type TourStep } from '../core/Tour';
import { useDraft } from '../core/useDraft';
import { useMapHandlers } from '../scene/handlers';
import { frameListeners, mapView, middleSpot } from '../scene/mapView';
import { LANDING_SPOT, screenSpots, type Marker } from '../scene/markers';
import { stagedInsets, useDirection } from '../prototype/direction';
import './modern.css';

// Prototype: three directions for the ship view. See prototype/README.md.
const ShipView = import.meta.env.DEV ? lazy(() => import('../prototype/ShipView')) : null;

/*
 * Modern: the map is the interface. One small bar finds or does anything by typing, and everything
 * else appears on the thing you touch: a card beside a marker, a menu where you right-click.
 */

const TOUR: TourStep[] = [
  {
    title: 'The map comes first',
    body: 'Drag to move, scroll to zoom, and click any planet or fleet for a quick look. Double-click to fly there.',
  },
  {
    target: '[data-tour="command"]',
    title: 'Find it or do it',
    body: 'Type a place to go there, or an action such as “hide fleets” or “download”. Press Control and K from anywhere.',
  },
  {
    target: '[data-tour="layers"]',
    title: 'Choose what is shown',
    body: 'Factions with their totals, plus fleets, names and civilian traffic.',
  },
  {
    target: '[data-tour="zoom"]',
    title: 'Closer, further, everything',
    body: 'Zoom in and out here. The button with the galaxy brings all of it back into view.',
  },
  {
    target: '[data-tour="add"]',
    title: 'Add something',
    body: 'Start here, or right-click the map exactly where a planet or fleet belongs.',
  },
];

type Panel = 'none' | 'inspector' | 'factions';

const selectionOf = (marker: Marker): Selection => ({ kind: marker.kind, id: marker.id });

export default function Modern({ load, onRetry, tour, onTour }: LookProps) {
  const phone = useIsPhone();
  const resolved = useResolved();
  const { isAdmin: admin } = useRole();
  const closeUp = useCloseUp();
  const placement = useGalaxyUIStore((s) => s.placement);
  const uiHidden = useGalaxyUIStore((s) => s.uiHidden);
  const setUiHidden = useGalaxyUIStore((s) => s.setUiHidden);
  const setQuery = useGalaxyUIStore((s) => s.setSearchQuery);

  const [panel, setPanel] = useState<Panel>(() =>
    admin && isEditingFactions() ? 'factions' : closeUp && resolved ? 'inspector' : 'none',
  );
  const [palette, setPalette] = useState(false);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    point: { x: number; z: number };
    marker: Marker | null;
  } | null>(null);
  const [snap, setSnap] = useState(0);
  // Coming back from a place leaves its marker ringed. Its card stays away until asked for.
  const [quiet, setQuiet] = useState(false);

  // Flying somewhere always brings the full panel along, and coming back takes it away again.
  const [wasCloseUp, setWasCloseUp] = useState(closeUp);
  if (wasCloseUp !== closeUp) {
    setWasCloseUp(closeUp);
    setPanel(closeUp ? 'inspector' : 'none');
    setQuiet(!closeUp);
  }
  // With nothing left to describe, the next click starts again from the small card.
  if (panel === 'inspector' && !resolved) setPanel('none');
  const inspecting = panel === 'inspector' && Boolean(resolved) && !placement;
  const managing = panel === 'factions' && admin && !placement;
  const tallPanel = inspecting || managing;
  const card = Boolean(resolved) && !quiet && !tallPanel && !placement && !closeUp;

  // On the map, opening the panel only shifts the view if the panel would hide what it describes.
  const pinnedId = resolved ? markerIdOf(resolved) : '';
  const [covered, setCovered] = useState(false);
  useLayoutEffect(() => {
    const spot = screenSpots.get(pinnedId);
    setCovered(inspecting && Boolean(spot && spot.x > window.innerWidth - 470));
  }, [inspecting, pinnedId]);

  const height = window.innerHeight;
  const heights = tallPanel ? [Math.round(height * 0.52), height - 84] : [250];
  const beside = !phone && inspecting && (closeUp || covered);
  const direction = useDirection();
  const staged =
    ShipView && direction !== 'today' && closeUp && inspecting && resolved?.kind !== 'system'
      ? direction
      : null;
  useInsets(
    phone
      ? { left: 0, right: 0, top: 70, bottom: closeUp ? heights[0] : 90 }
      : staged
        ? stagedInsets(staged)
        : { left: 0, right: beside ? 432 : 0, top: 64, bottom: 90 },
    !closeUp,
  );

  const closePalette = () => {
    setPalette(false);
    setQuery('');
  };
  const closeDetails = () => {
    setPanel('none');
    clearSelection();
  };

  useMapKeys({
    onSearch: () => {
      setUiHidden(false);
      setMenu(null);
      if (palette) closePalette();
      else setPalette(true);
    },
    onEscape: () => {
      if (uiHidden) setUiHidden(false);
      else if (menu) setMenu(null);
      else if (palette) closePalette();
      else if (placement) cancelPlacing();
      else if (managing) setPanel(closeUp ? 'inspector' : 'none');
      else if (closeUp) backToMap();
      else if (inspecting) setPanel('none');
      else clearSelection();
    },
  });

  useMapHandlers({
    dragMarkers: true,
    placing: 'pin',
    onPick: (marker, double) => {
      setMenu(null);
      setQuiet(false);
      choose(selectionOf(marker), double);
    },
    onEmptyClick: () => {
      if (menu) setMenu(null);
      else if (palette) closePalette();
      else closeDetails();
    },
    onMenu: uiHidden ? undefined : setMenu,
  });

  const begin = (kind: 'planet' | 'fleet', point: { x: number; z: number } | null) => {
    setMenu(null);
    closePalette();
    setQuiet(false);
    startPlacing(newThing(kind), point ?? middleSpot());
  };

  const inspector = inspecting && resolved && (
    <Inspector
      resolved={resolved}
      onBack={() => {
        setPanel('none');
        backToMap();
      }}
      onClose={closeDetails}
    />
  );
  const factionsPanel = managing && (
    <>
      <PanelTop onClose={() => setPanel(closeUp ? 'inspector' : 'none')}>
        <PanelHeading focusKey="factions">Factions</PanelHeading>
      </PanelTop>
      <div className="mod-body">
        <FactionManager />
      </div>
    </>
  );

  if (uiHidden) {
    return (
      <button type="button" className="p-button mod-show" onClick={() => setUiHidden(false)}>
        <Eye aria-hidden="true" />
        Show interface
      </button>
    );
  }
  return (
    <>
      <Link to="/" className="mod-back">
        <ArrowLeft aria-hidden="true" />
        Main site
      </Link>
      <MapTitle shown={!closeUp} />
      {(!staged || staged === 'datapad') && <ArrivalTitle resolved={resolved} />}
      {ShipView && load === 'ready' && (
        <Suspense fallback={null}>
          <ShipView
            staged={staged}
            resolved={resolved}
            sheet={phone ? { heights, snap, onSnap: setSnap } : null}
            onBack={() => {
              setPanel('none');
              backToMap();
            }}
            onClose={closeDetails}
          />
        </Suspense>
      )}
      {load !== 'ready' ? (
        <LoadCard load={load} onRetry={onRetry} />
      ) : (
        <>
          {phone ? (
            (card || (tallPanel && !staged)) && (
              <Sheet
                key={card ? 'card' : 'panel'}
                className="mod-sheet"
                label="Details"
                heights={heights}
                snap={Math.min(snap, heights.length - 1)}
                onSnap={setSnap}
                onDismiss={closeDetails}
              >
                {card && resolved ? (
                  <QuickLook resolved={resolved} onOpen={() => setPanel('inspector')} />
                ) : (
                  inspector || factionsPanel
                )}
              </Sheet>
            )
          ) : (
            <>
              {card && resolved && (
                <Pinned id={markerIdOf(resolved)} className="mod-card">
                  <QuickLook resolved={resolved} onOpen={() => setPanel('inspector')} />
                </Pinned>
              )}
              <AnimatePresence initial={false}>
                {tallPanel && !staged && (
                  <SidePanel key="side">{inspector || factionsPanel}</SidePanel>
                )}
              </AnimatePresence>
            </>
          )}
          {!placement && !palette && <EmptyHint admin={admin} />}
          {placement && (
            <Pinned id={LANDING_SPOT} className="mod-card mod-composer" phone={phone}>
              <Composer placement={placement} />
            </Pinned>
          )}
          {menu && (
            <MapMenu
              {...menu}
              admin={admin}
              onClose={() => setMenu(null)}
              onBegin={begin}
              onOpen={(fly) => {
                if (!menu.marker) return;
                setQuiet(false);
                choose(selectionOf(menu.marker), fly);
                if (!fly) setPanel('inspector');
                setMenu(null);
              }}
            />
          )}
          <ZoomControls />
          <Bar
            admin={admin}
            phone={phone}
            palette={palette}
            onPalette={(open) => (open ? setPalette(true) : closePalette())}
            onBegin={begin}
            onFactions={() => {
              closePalette();
              setPanel('factions');
            }}
            onTour={() => {
              closePalette();
              onTour(true);
            }}
          />
        </>
      )}
      {tour && load === 'ready' && <Tour steps={TOUR} onClose={() => onTour(false)} />}
    </>
  );
}

/** What this is and which year it shows. Up close it steps back: there, the place is the title. */
function MapTitle({ shown }: { shown: boolean }) {
  const year = useGalaxyDataStore((s) => s.currentYear);
  return (
    <div className="mod-title-bar" data-open={shown ? '' : undefined} aria-hidden={!shown}>
      <strong>{TITLE}</strong>
      <span>Galaxy Map, {year} ATC</span>
    </div>
  );
}

/** Kept apart from the bar and from adding things, and in one place whatever else is open. */
function ZoomControls() {
  return (
    <div className="mod-zoom" role="group" aria-label="Zoom" data-tour="zoom" data-tips="right">
      <div>
        <IconButton label="Zoom in" onClick={zoomIn}>
          <Plus aria-hidden="true" />
        </IconButton>
        <IconButton label="Zoom out" onClick={zoomOut}>
          <Minus aria-hidden="true" />
        </IconButton>
      </div>
      <button
        type="button"
        className="mod-whole"
        aria-label="Whole galaxy"
        onClick={showWholeGalaxy}
      >
        <GalaxyIcon />
        <span>
          <i>Whole </i>galaxy
        </span>
      </button>
    </div>
  );
}

function EmptyHint({ admin }: { admin: boolean }) {
  const empty = useGalaxyDataStore((s) => s.systems.length + s.fleets.length === 0);
  if (!empty) return null;
  return (
    <div className="mod-card mod-load">
      <h2 className="p-heading">Nothing charted yet</h2>
      <p>
        {admin
          ? 'Right-click anywhere on the map to add the first planet or fleet, or use Add in the bar.'
          : 'Planets and fleets will appear here once they are added.'}
      </p>
    </div>
  );
}

function LoadCard({ load, onRetry }: { load: LoadState; onRetry: () => void }) {
  const problem = useLoadProblem();
  if (load === 'loading') return null;
  return (
    <div className="mod-card mod-load" role="alert">
      <h2 className="p-heading">The map could not load</h2>
      <p>{problem}</p>
      <button type="button" className="p-button p-primary" autoFocus onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

/* ── Attached to the map ─────────────────────────────────── */

/** A card that stays beside a marker while the map moves, and flips sides near an edge. */
function Pinned({
  id,
  className,
  phone,
  children,
}: {
  id: string;
  className: string;
  phone?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (phone) return;
    let side = 1;
    const dock = document.querySelector<HTMLElement>('.mod-dock');
    const follow = () => {
      const el = ref.current;
      const spot = screenSpots.get(id);
      if (!el || !spot) return;
      const { width: w, height: h } = mapView;
      const [cw, ch] = [el.offsetWidth, el.offsetHeight];
      const reach = Math.max(spot.r * 1.6, 18) + 12;
      if (side === 1 && spot.x + reach + cw > w - 12) side = -1;
      else if (side === -1 && spot.x - reach - cw < 12) side = 1;
      const x = side === 1 ? spot.x + reach : spot.x - reach - cw;
      // Clear of the bar, and of unsaved changes on top of it.
      const floor = dock ? dock.offsetTop - 12 : h;
      const y = Math.min(floor - ch, Math.max(72, spot.y - 44));
      el.style.transform = `translate(${Math.round(Math.min(w - cw - 12, Math.max(12, x)))}px, ${Math.round(y)}px)`;
      el.style.setProperty('--from', side === 1 ? '0%' : '100%');
      el.style.opacity = '1';
    };
    follow();
    frameListeners.add(follow);
    return () => void frameListeners.delete(follow);
  }, [id, phone]);
  return (
    <div
      ref={ref}
      className="mod-pinned"
      data-phone={phone ? '' : undefined}
      style={phone ? undefined : { opacity: 0 }}
    >
      <div key={id} className={className}>
        {children}
      </div>
    </div>
  );
}

function QuickLook({ resolved, onOpen }: { resolved: Resolved; onOpen: () => void }) {
  const faction = useFaction(factionOf(resolved));
  const kind = kindLabel(resolved);
  const text = summary(resolved);
  return (
    <div className="mod-quick">
      <header>
        <h2>{nameOf(resolved)}</h2>
        <IconButton label="Close" onClick={clearSelection}>
          <X aria-hidden="true" />
        </IconButton>
      </header>
      <p className="mod-by">
        <FactionIcon faction={faction} />
        <span>
          {faction.label}, {kind.charAt(0).toLowerCase() + kind.slice(1)}
        </span>
      </p>
      {text && <p className="mod-summary">{text}</p>}
      <footer>
        <button type="button" className="p-button p-primary" onClick={onOpen}>
          Open
        </button>
        <button type="button" className="p-button" onClick={flyToSelection}>
          <Maximize2 aria-hidden="true" /> Fly there
        </button>
      </footer>
    </div>
  );
}

/** The first step of making something: only what it needs to exist. The rest is edited in place. */
function Composer({ placement }: { placement: Placement }) {
  if (placement.kind === 'move') {
    return (
      <div className="mod-quick">
        <h2>Move {placement.name}</h2>
        <p>Click the map where it should go.</p>
        <footer>
          <button type="button" className="p-button p-primary" onClick={() => void setDown()}>
            Move here
          </button>
          <button type="button" className="p-button" onClick={() => cancelPlacing()}>
            Cancel
          </button>
        </footer>
      </div>
    );
  }
  return <NewThingCard placement={placement} />;
}

function NewThingCard({ placement }: { placement: Exclude<Placement, { kind: 'move' }> }) {
  const setPlacement = useGalaxyUIStore((s) => s.setPlacement);
  const name = useRef<HTMLInputElement>(null);
  // One that was kept comes back with its name, ready to be typed over.
  useEffect(() => name.current?.select(), [placement.kind]);
  const { draft } = placement;
  const edit = (patch: Partial<PlanetDraft> | Partial<FleetDraft>) =>
    setPlacement({ ...placement, draft: { ...draft, ...patch } } as Placement);
  const ready = canPlace(draft);
  return (
    <form
      className="mod-quick"
      aria-label={`New ${placement.kind}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void setDown();
      }}
    >
      <input
        ref={name}
        className="mod-name"
        aria-label={`Name of the new ${placement.kind}`}
        placeholder={`Name this ${placement.kind}`}
        value={draft.name}
        maxLength={30}
        autoFocus
        onChange={(e) => edit({ name: e.target.value })}
      />
      <FactionSelect value={draft.faction} onChange={(faction) => edit({ faction })} />
      {placement.kind === 'planet' ? (
        <PresetPicker
          activeId={presetOf(placement.draft.appearance)}
          onPick={(preset) =>
            edit({
              type: preset.planetType,
              appearance: { ...preset.appearance, seed: placement.draft.appearance.seed },
            })
          }
        />
      ) : (
        <FirstShips draft={placement.draft} onChange={edit} />
      )}
      <button type="button" className="p-button" onClick={buildPlaced}>
        <Settings2 aria-hidden="true" />
        {placement.kind === 'planet' ? 'Open planet builder' : 'Open fleet builder'}
      </button>
      <p className="p-hint">
        Click the map to move it somewhere else.{' '}
        {isWorkedOn(placement) && (
          <button type="button" className="p-link" onClick={() => askToStartOver(placement)}>
            Start over
          </button>
        )}
      </p>
      <footer>
        <button type="submit" className="p-button p-primary" disabled={!ready}>
          Create here
        </button>
        <button type="button" className="p-button" onClick={() => cancelPlacing()}>
          Cancel
        </button>
      </footer>
    </form>
  );
}

/** One kind of ship and how many. A fleet with a longer list is left to its builder. */
function FirstShips({
  draft,
  onChange,
}: {
  draft: FleetDraft;
  onChange: (patch: Partial<FleetDraft>) => void;
}) {
  const [first, ...others] = draft.composition;
  if (others.length || first?.isCustomEntry) {
    return <p>{count(shipTotal(draft.composition, 0), 'ship')} from the fleet builder</p>;
  }
  const ship = shipCatalog.find((s) => s.id === first?.catalogId) ?? shipCatalog[0];
  const set = (next: typeof ship, quantity: number) =>
    onChange({ modelType: next.modelType, composition: addCatalogShip([], next, quantity) });
  return (
    <div className="p-inline">
      <select
        className="p-input"
        aria-label="Main ship"
        value={ship.id}
        onChange={(e) => {
          const next = shipCatalog.find((s) => s.id === e.target.value);
          if (next) set(next, first?.quantity ?? 10);
        }}
      >
        {shipCatalog.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      <Stepper
        label="How many ships"
        value={first?.quantity ?? 1}
        min={1}
        onChange={(quantity) => set(ship, quantity)}
      />
    </div>
  );
}

function MapMenu({
  x,
  y,
  point,
  marker,
  admin,
  onClose,
  onBegin,
  onOpen,
}: {
  x: number;
  y: number;
  point: { x: number; z: number };
  marker: Marker | null;
  admin: boolean;
  onClose: () => void;
  onBegin: (kind: 'planet' | 'fleet', point: { x: number; z: number }) => void;
  onOpen: (fly: boolean) => void;
}) {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const target = marker && resolveSelection(selectionOf(marker));
  const whole = target && wholeSystem(target);
  return (
    <Popover.Root open onOpenChange={(open) => !open && onClose()}>
      <Popover.Anchor asChild>
        <span
          ref={(el) => setRoot(el?.closest<HTMLElement>('.map-root') ?? null)}
          className="mod-point"
          style={{ left: x, top: y }}
        />
      </Popover.Anchor>
      <Popover.Portal container={root}>
        <Popover.Content
          className="mod-menu"
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={12}
          aria-label={marker ? marker.name : 'This spot'}
          // What the menu opens takes the focus; handing it back here would steal it.
          onCloseAutoFocus={(e) => e.preventDefault()}
        >
          {marker ? (
            <>
              <p>{marker.name}</p>
              <button type="button" onClick={() => onOpen(false)}>
                <Eye aria-hidden="true" /> Open details
              </button>
              <button type="button" onClick={() => onOpen(true)}>
                <Maximize2 aria-hidden="true" /> Fly there
              </button>
              {admin && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (target) startMoving(target);
                  }}
                >
                  <Move aria-hidden="true" /> Move
                </button>
              )}
              {admin && marker.custom && (
                <button
                  type="button"
                  className="p-danger"
                  onClick={() => {
                    onClose();
                    if (target) remove(target);
                  }}
                >
                  <Trash2 aria-hidden="true" /> {whole ? `Delete the ${whole}` : 'Delete'}
                </button>
              )}
            </>
          ) : (
            <>
              {admin && (
                <>
                  <button type="button" onClick={() => onBegin('planet', point)}>
                    <Earth aria-hidden="true" /> New planet here
                  </button>
                  <button type="button" onClick={() => onBegin('fleet', point)}>
                    <Rocket aria-hidden="true" /> New fleet here
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  showWholeGalaxy();
                }}
              >
                <GalaxyIcon /> Whole galaxy
              </button>
            </>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/* ── The bar ─────────────────────────────────────────────── */

function Bar({
  admin,
  phone,
  palette,
  onPalette,
  onBegin,
  onFactions,
  onTour,
}: {
  admin: boolean;
  phone: boolean;
  palette: boolean;
  onPalette: (open: boolean) => void;
  onBegin: (kind: 'planet' | 'fleet', point: null) => void;
  onFactions: () => void;
  onTour: () => void;
}) {
  const account = useAccount();
  const year = useGalaxyDataStore((s) => s.currentYear);
  const setYear = useGalaxyDataStore((s) => s.setCurrentYear);
  const allLayers = useGalaxyUIStore((s) => s.showFleets && s.showLabels && s.showCivilianTraffic);
  const setUiHidden = useGalaxyUIStore((s) => s.setUiHidden);
  const placing = useGalaxyUIStore((s) => s.placement !== null);
  const lost = useGalaxyDataStore((s) => s.loadError !== null);
  const filtered = useHiddenFactions() || !allLayers;
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!palette) return;
    const outside = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onPalette(false);
    };
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [palette, onPalette]);

  const accountMenu = (
    <Pop
      label="Menu"
      trigger={
        <>
          <Menu aria-hidden="true" />
          <span>Menu</span>
        </>
      }
    >
      {(close) => (
        <div className="mod-actions">
          <p>
            Signed in as <b>{account.name}</b>
          </p>
          {(
            [
              ['Download map', <Download key="i" aria-hidden="true" />, account.download],
              ['Hide interface', <EyeOff key="i" aria-hidden="true" />, () => setUiHidden(true)],
              ['Replay tour', <HelpCircle key="i" aria-hidden="true" />, onTour],
              [
                'Send feedback',
                <MessageSquareText key="i" aria-hidden="true" />,
                account.openFeedback,
              ],
              ...(admin
                ? [
                    [
                      'Admin page',
                      <Settings key="i" aria-hidden="true" />,
                      account.openAdmin,
                    ] as const,
                  ]
                : []),
              ['Sign out', <LogOut key="i" aria-hidden="true" />, account.signOut],
            ] as const
          ).map(([label, icon, action]) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                close();
                action();
              }}
            >
              {icon} {label}
            </button>
          ))}
          <hr />
          <p>Map style</p>
          <LookPicker />
        </div>
      )}
    </Pop>
  );

  return (
    <div className="mod-dock" ref={ref}>
      {(admin || lost) && !palette && !placing && <Changes phone={phone} />}
      {palette && (
        <Palette
          admin={admin}
          onClose={() => onPalette(false)}
          onBegin={onBegin}
          onFactions={onFactions}
          onTour={onTour}
        />
      )}
      <div className="mod-bar">
        <button
          type="button"
          className="mod-command"
          data-tour="command"
          aria-expanded={palette}
          onClick={() => onPalette(!palette)}
        >
          <Search aria-hidden="true" />
          <span>{phone ? 'Search' : 'Search or do anything'}</span>
          {!phone && <kbd>{/Mac|iP/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}</kbd>}
        </button>
        <span data-tour="layers">
          <Pop
            label="Filters"
            badge={filtered}
            trigger={
              <>
                <SlidersHorizontal aria-hidden="true" />
                <span>Filters</span>
              </>
            }
            wide
          >
            {(close) => (
              <Shown
                admin={admin}
                onManage={() => {
                  close();
                  onFactions();
                }}
              />
            )}
          </Pop>
        </span>
        {!phone && admin && (
          <Pop
            label={`Year ${year} ATC`}
            trigger={
              <>
                <CalendarDays aria-hidden="true" />
                <span>Year</span>
              </>
            }
          >
            {() => (
              <div className="mod-year">
                <p>Old Republic Era</p>
                <Stepper label="Year" value={year} min={-99999} onChange={setYear} />
              </div>
            )}
          </Pop>
        )}
        {admin && (
          <span data-tour="add">
            <Pop
              label="Add a planet or fleet"
              trigger={
                <>
                  <Plus aria-hidden="true" />
                  <span>Add</span>
                </>
              }
            >
              {(close) => (
                <div className="mod-actions">
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      onBegin('planet', null);
                    }}
                  >
                    <Earth aria-hidden="true" /> New planet
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      onBegin('fleet', null);
                    }}
                  >
                    <Rocket aria-hidden="true" /> New fleet
                  </button>
                  {!phone && <p>Or right-click the map where it belongs.</p>}
                </div>
              )}
            </Pop>
          </span>
        )}
        {accountMenu}
      </div>
    </div>
  );
}

function Pop({
  label,
  trigger,
  badge,
  wide,
  children,
}: {
  label: string;
  trigger: ReactNode;
  badge?: boolean;
  wide?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const acted = useRef(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        ref={(el) => setRoot(el?.closest<HTMLElement>('.map-root') ?? null)}
        className="mod-trigger"
        aria-label={badge ? `${label}, some are hidden` : label}
        data-badge={badge ? '' : undefined}
      >
        {trigger}
      </Popover.Trigger>
      <Popover.Portal container={root}>
        <Popover.Content
          className="mod-menu"
          data-wide={wide ? '' : undefined}
          side="top"
          sideOffset={14}
          collisionPadding={12}
          aria-label={label}
          onCloseAutoFocus={(e) => {
            if (acted.current) e.preventDefault();
            acted.current = false;
          }}
        >
          {children(() => {
            acted.current = true;
            setOpen(false);
          })}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Shown({ admin, onManage }: { admin: boolean; onManage: () => void }) {
  const phone = useIsPhone();
  const year = useGalaxyDataStore((s) => s.currentYear);
  const setYear = useGalaxyDataStore((s) => s.setCurrentYear);
  const stats = useFactionStats();
  const ui = useGalaxyUIStore();
  const someHidden = useHiddenFactions();
  return (
    <div className="mod-shown">
      {stats.map((f) => (
        <Switch
          key={f.id}
          checked={ui.factionFilters[f.id] !== false}
          onChange={() => ui.toggleFactionFilter(f.id)}
        >
          <FactionIcon faction={f} />
          <span>
            {f.label}
            <small>
              {f.planets + f.fleets
                ? `${count(f.planets, 'planet')}, ${count(f.fleets, 'fleet')}, ${count(f.ships, 'ship')}`
                : 'Nothing yet'}
            </small>
          </span>
        </Switch>
      ))}
      <div className="p-inline">
        {someHidden && (
          <button type="button" className="p-link" onClick={ui.showAllFactions}>
            Show all factions
          </button>
        )}
        {admin && (
          <button type="button" className="p-link" onClick={onManage}>
            Manage factions
          </button>
        )}
      </div>
      <hr />
      <Switch checked={ui.showFleets} onChange={ui.toggleFleets}>
        Fleets
      </Switch>
      <Switch checked={ui.showLabels} onChange={ui.toggleLabels}>
        Names
      </Switch>
      <Switch checked={ui.showCivilianTraffic} onChange={ui.toggleCivilianTraffic}>
        Civilian traffic
      </Switch>
      {(phone || !admin) && (
        <>
          <hr />
          <div className="mod-phone-year">
            <span>Old Republic Era</span>
            {admin ? (
              <Stepper label="Year" value={year} min={-99999} onChange={setYear} />
            ) : (
              <b>{year}</b>
            )}
            <span>ATC</span>
          </div>
        </>
      )}
    </div>
  );
}

/* ── Search or do anything ───────────────────────────────── */

function Palette({
  admin,
  onClose,
  onBegin,
  onFactions,
  onTour,
}: {
  admin: boolean;
  onClose: () => void;
  onBegin: (kind: 'planet' | 'fleet', point: null) => void;
  onFactions: () => void;
  onTour: () => void;
}) {
  const systems = useGalaxyDataStore((s) => s.systems);
  const fleets = useGalaxyDataStore((s) => s.fleets);
  const year = useGalaxyDataStore((s) => s.currentYear);
  const setYear = useGalaxyDataStore((s) => s.setCurrentYear);
  const factions = useFactionStore((s) => s.factions);
  const ui = useGalaxyUIStore();
  const query = ui.searchQuery;
  const account = useAccount();
  const other = otherLook(ui.look);
  const hits = useMemo(() => findPlaces(query, systems, fleets), [systems, fleets, query]);

  const typedYear = /^(?:year\s*)?(-?\d{1,5})$/i.exec(query.trim())?.[1];
  const commands: Array<{ label: string; words?: string; icon: ReactNode; run: () => void }> = [
    ...(admin
      ? [
          {
            label: 'New planet',
            words: 'add create',
            icon: <Earth />,
            run: () => onBegin('planet', null),
          },
          {
            label: 'New fleet',
            words: 'add create',
            icon: <Rocket />,
            run: () => onBegin('fleet', null),
          },
          { label: 'Manage factions', words: 'edit delete', icon: <Flag />, run: onFactions },
          {
            label: `Set the year to ${typedYear ?? year + 1}`,
            words: typedYear ? query : 'timeline date',
            icon: <CalendarDays />,
            run: () => setYear(parseInt(typedYear ?? String(year + 1), 10)),
          },
        ]
      : []),
    ...(
      [
        [ui.showFleets, 'fleets', ui.toggleFleets],
        [ui.showLabels, 'names', ui.toggleLabels],
        [ui.showCivilianTraffic, 'civilian traffic', ui.toggleCivilianTraffic],
      ] as const
    ).map(([shown, label, toggle]) => ({
      label: `${shown ? 'Hide' : 'Show'} ${label}`,
      words: 'layer toggle labels',
      icon: <Layers />,
      run: toggle,
    })),
    ...factions.map((f) => ({
      label: `${ui.factionFilters[f.id] === false ? 'Show' : 'Hide'} ${f.label}`,
      words: 'faction filter toggle',
      icon: <FactionIcon faction={f} />,
      run: () => ui.toggleFactionFilter(f.id),
    })),
    {
      label: 'Show the whole galaxy',
      words: 'reset zoom out camera back fit everything all',
      icon: <GalaxyIcon />,
      run: showWholeGalaxy,
    },
    {
      label: 'Download map',
      words: 'save picture image',
      icon: <Download />,
      run: account.download,
    },
    {
      label: `Switch to the ${other.name} style`,
      words: `look theme interface ${other.detail}`,
      icon: <PanelsTopLeft />,
      run: () => switchLook(other.id, admin),
    },
    {
      label: 'Hide interface',
      words: 'ui clean',
      icon: <EyeOff />,
      run: () => ui.setUiHidden(true),
    },
    { label: 'Replay tour', words: 'help guide', icon: <HelpCircle />, run: onTour },
    {
      label: 'Send feedback',
      words: 'report bug',
      icon: <MessageSquareText />,
      run: account.openFeedback,
    },
    ...(admin
      ? [{ label: 'Admin page', words: 'users', icon: <Settings />, run: account.openAdmin }]
      : []),
    {
      label: 'Back to AlphaSec',
      words: 'main site home leave',
      icon: <Home />,
      run: account.goHome,
    },
    { label: 'Sign out', words: 'account log out', icon: <LogOut />, run: account.signOut },
  ];
  const parts = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matching = commands.filter((c) => {
    const text = `${c.label} ${c.words ?? ''}`.toLowerCase();
    return parts.every((p) => text.includes(p));
  });
  const shown = parts.length ? matching.slice(0, 6) : matching.slice(0, admin ? 7 : 3);

  return (
    <Command
      className="mod-palette"
      shouldFilter={false}
      vimBindings={false}
      loop
      label="Search or do anything"
    >
      <Command.List>
        {hits.length > 0 && (
          <Command.Group heading="Places and fleets">
            {hits.map((hit) => (
              <Command.Item
                key={hit.key}
                value={hit.key}
                onSelect={() => {
                  onClose();
                  choose(hit.selection, true);
                }}
              >
                <FactionSign id={hit.faction} />
                <span>{hit.name}</span>
                <small>{hit.detail}</small>
              </Command.Item>
            ))}
          </Command.Group>
        )}
        {shown.length > 0 && (
          <Command.Group heading="Actions">
            {shown.map((c) => (
              <Command.Item
                key={c.label}
                value={c.label}
                onSelect={() => {
                  onClose();
                  c.run();
                }}
              >
                {c.icon}
                <span>{c.label}</span>
              </Command.Item>
            ))}
          </Command.Group>
        )}
        {hits.length + shown.length === 0 && (
          <p className="mod-none">Nothing matches “{query.trim()}”.</p>
        )}
      </Command.List>
      <div className="mod-palette-input">
        <Search aria-hidden="true" />
        <Command.Input
          autoFocus
          value={query}
          onValueChange={ui.setSearchQuery}
          placeholder="A planet, a fleet, or something to do"
        />
        <IconButton label="Close search" onClick={onClose}>
          <X aria-hidden="true" />
        </IconButton>
      </div>
    </Command>
  );
}

/* ── Unsaved work ────────────────────────────────────────── */

function Changes({ phone }: { phone: boolean }) {
  const saving = useSaving();
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  // It keeps its last words while it leaves.
  const [last, setLast] = useState(saving);
  if (saving && saving !== last) setLast(saving);
  if (!last) return null;
  const { tone, title, detail, changes, canUndo, busy, actions } = last;
  const { revertChange } = useGalaxyDataStore.getState();
  const listed = changes.length > 0;
  return (
    <AnimatePresence>
      {saving && (
        <motion.div
          className="mod-changes"
          {...finishTypingFirst}
          data-tone={tone}
          role={tone === 'warn' || tone === 'bad' ? 'alert' : 'status'}
          initial={{ opacity: 0, transform: reduce ? 'none' : 'translateY(10px)' }}
          animate={{ opacity: 1, transform: reduce ? 'none' : 'translateY(0px)' }}
          exit={{ opacity: 0, transition: { duration: 0.12 } }}
          transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
        >
          {listed && tone === 'bad' && <p>{detail}</p>}
          {listed && open && (
            <ul>
              {changes.map((c) => (
                <li key={`${c.kind}-${c.id}`}>
                  <span>
                    {changeName(c)}
                    <small>{changeSummary(c)}</small>
                  </span>
                  <button
                    type="button"
                    className="p-link"
                    aria-label={`Revert ${changeName(c)}`}
                    disabled={busy}
                    onClick={() => revertChange(c.kind, c.id)}
                  >
                    Revert
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!listed && (
            <p>
              <b>{title}</b>
              <span>{detail}</span>
            </p>
          )}
          <div>
            {listed && (
              <button
                type="button"
                className="mod-count"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
              >
                {title}
                <small>{open ? 'Hide the list' : 'See what changed'}</small>
              </button>
            )}
            {canUndo && (
              <button
                type="button"
                className="p-button mod-undo"
                aria-label="Undo the last change"
                disabled={busy}
                onClick={undo}
              >
                <Undo2 aria-hidden="true" />
                {!phone && 'Undo'}
              </button>
            )}
            {actions.map((action) => (
              <button
                key={action.label}
                type="button"
                className={`p-button ${action.primary ? 'p-primary' : ''}`}
                disabled={busy}
                onClick={action.run}
              >
                {action.label}
              </button>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ── The full panel ──────────────────────────────────────── */

function SidePanel({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <motion.aside
      className="mod-side"
      aria-label="Details"
      initial={{ opacity: 0, transform: reduce ? 'none' : 'translateX(36px)' }}
      animate={{ opacity: 1, transform: reduce ? 'none' : 'translateX(0px)' }}
      exit={{
        opacity: 0,
        transform: reduce ? 'none' : 'translateX(20px)',
        transition: { duration: 0.16, ease: [0.23, 1, 0.32, 1] },
      }}
      transition={{ duration: 0.26, ease: [0.23, 1, 0.32, 1] }}
    >
      {children}
    </motion.aside>
  );
}

function PanelTop({
  children,
  onBack,
  onClose,
}: {
  children: ReactNode;
  onBack?: () => void;
  onClose: () => void;
}) {
  return (
    <header className="mod-top">
      {onBack && (
        <button type="button" className="p-button" onClick={onBack}>
          <ArrowLeft aria-hidden="true" />
          Galaxy
        </button>
      )}
      <div>{children}</div>
      <IconButton label="Close" onClick={onClose}>
        <X aria-hidden="true" />
      </IconButton>
    </header>
  );
}

function Inspector({
  resolved,
  onBack,
  onClose,
}: {
  resolved: Resolved;
  onBack: () => void;
  onClose: () => void;
}) {
  const { isAdmin: admin } = useRole();
  const closeUp = useCloseUp();
  const body = useRef<HTMLDivElement>(null);
  const id = idOf(resolved);
  const whole = wholeSystem(resolved);
  useLayoutEffect(() => {
    body.current?.scrollTo(0, 0);
  }, [id]);
  return (
    <>
      <PanelTop onBack={onBack} onClose={onClose}>
        {admin && <span className="mod-tip">Click text to edit it</span>}
      </PanelTop>
      <div className="mod-body" ref={body} key={id}>
        {resolved.kind === 'fleet' ? (
          <FleetPanel fleet={resolved.fleet} admin={admin && Boolean(resolved.fleet.isCustom)} />
        ) : resolved.kind === 'planet' ? (
          <PlanetPanel planet={resolved.planet} system={resolved.system} admin={admin} />
        ) : (
          <SystemPanel system={resolved.system} />
        )}
        <div className="mod-row">
          <button type="button" className="p-button" onClick={closeUp ? backToMap : flyToSelection}>
            <Maximize2 aria-hidden="true" />
            {closeUp ? 'See it on the map' : 'Fly there'}
          </button>
          {admin && (
            <button type="button" className="p-button" onClick={() => startMoving(resolved)}>
              <Move aria-hidden="true" /> {moveLabel(resolved)}
            </button>
          )}
        </div>
        {admin && <MarkerSizeOf resolved={resolved} />}
        {admin && isCustom(resolved) && (
          <button type="button" className="p-button p-danger" onClick={() => remove(resolved)}>
            <Trash2 aria-hidden="true" />
            Delete {whole ? `the ${whole}` : `this ${resolved.kind}`}
          </button>
        )}
      </div>
    </>
  );
}

function useAutoGrow(ref: RefObject<HTMLTextAreaElement | null>, value: string, on: boolean) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !on) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [ref, value, on]);
}

/**
 * Text that turns into its own editor where it stands. Enter or clicking away keeps the change,
 * Escape puts the old words back.
 */
export function Inline({ editable, ...rest }: InlineProps & { editable: boolean }) {
  const { value, placeholder, className = '' } = rest;
  if (editable) return <InlineEdit {...rest} />;
  return (
    <div className={`mod-text ${className}`} data-empty={value ? undefined : ''}>
      {value || placeholder}
    </div>
  );
}

interface InlineProps {
  label: string;
  value: string;
  onChange: (v: string, contested?: boolean) => void;
  placeholder: string;
  className?: string;
  long?: boolean;
  maxLength?: number;
}

function InlineEdit({
  label,
  value,
  onChange,
  placeholder,
  className = '',
  long,
  maxLength,
}: InlineProps) {
  const [editing, setEditing] = useState(false);
  const draft = useDraft(value, onChange);
  const area = useRef<HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  useAutoGrow(area, draft.value, editing);
  useEffect(() => {
    if (!editing) {
      if (returning.current) button.current?.focus();
      returning.current = false;
      return;
    }
    area.current?.focus();
    area.current?.select();
  }, [editing]);

  const finish = (keep: boolean) => {
    if (keep) draft.onBlur();
    else draft.drop();
    setEditing(false);
  };
  if (!editing) {
    return (
      <button
        ref={button}
        type="button"
        className={`mod-text mod-inline ${className}`}
        data-empty={value ? undefined : ''}
        aria-label={`${label}: ${value || 'empty'}. Edit`}
        onClick={() => setEditing(true)}
      >
        {value || placeholder}
      </button>
    );
  }
  return (
    <textarea
      ref={area}
      className={`mod-text mod-editing ${className}`}
      aria-label={label}
      rows={1}
      value={draft.value}
      maxLength={maxLength}
      placeholder={placeholder}
      onChange={(e) => draft.onChange(long ? e.target.value : e.target.value.replace(/\n/g, ' '))}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || (e.key === 'Enter' && !(long && e.shiftKey))) {
          e.preventDefault();
          e.stopPropagation();
          returning.current = true;
          finish(e.key === 'Enter');
        }
      }}
    />
  );
}

function LongText(props: {
  label: string;
  value: string;
  onChange: (v: string, contested?: boolean) => void;
  placeholder: string;
  editable: boolean;
}) {
  const [open, setOpen] = useState(false);
  const tall = props.value.length > 420;
  return (
    <div className="mod-stack mod-long">
      <Inline {...props} long className={`mod-record${tall && !open ? ' mod-clamp' : ''}`} />
      {tall && (
        <button type="button" className="p-link" onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Read all of it'}
        </button>
      )}
    </div>
  );
}

/** A block that shows a tidy summary and opens its controls in the same spot. */
function Fold({
  title,
  editable,
  summary,
  children,
}: {
  title: string;
  editable: boolean;
  summary: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="mod-block">
      <header>
        <h3>{title}</h3>
        {editable && (
          <button
            type="button"
            className="p-link"
            aria-label={open ? `Finish editing ${title}` : `Edit ${title}`}
            onClick={() => setOpen(!open)}
          >
            {open ? 'Done' : 'Edit'}
          </button>
        )}
      </header>
      {open && editable ? children : summary}
    </section>
  );
}

export function PlanetPanel({
  planet,
  system,
  admin,
}: {
  planet: Planet;
  system: StarSystem;
  admin: boolean;
}) {
  const faction = useFaction(planet.faction);
  const alert = planetAlert(planet);
  return (
    <>
      <div className="mod-title">
        <h2 className="sr-only">{planet.name}</h2>
        <Inline
          label="Name"
          className="mod-h"
          value={planet.name}
          placeholder="Unnamed"
          maxLength={30}
          editable={admin && Boolean(system.isCustom)}
          onChange={(name, contested) => name && editPlanet(planet, { name }, contested)}
        />
        <div className="mod-by">
          <span className="mod-faction">
            <FactionIcon faction={faction} />
            <span>{faction.label}</span>
          </span>
          <Inline
            label="Type"
            value={planetType(planet)}
            placeholder="Type"
            editable={admin}
            onChange={(v, contested) => editPlanet(planet, { customType: v || null }, contested)}
          />
        </div>
        {system.planets.length > 1 && (
          <button
            type="button"
            className="p-link"
            onClick={() => choose({ kind: 'system', id: system.id })}
          >
            Part of the {system.name} system
          </button>
        )}
      </div>
      {alert && <p className="mod-alert">{alert}</p>}
      <LongText
        label="Planetary record"
        value={writtenRecord(planet.description)}
        placeholder={admin ? 'Write about this place' : 'Nothing has been written yet.'}
        editable={admin}
        onChange={(description, contested) => editPlanet(planet, { description }, contested)}
      />
      <Fold title="Who controls it" editable={admin} summary={<ControlBars planet={planet} />}>
        <ControlEditor planet={planet} />
      </Fold>
      <Fold
        title="The world"
        editable={admin}
        summary={<Facts facts={planetFacts(planet, system)} />}
      >
        <div className="mod-stack">
          <PlanetWorldFields planet={planet} />
        </div>
      </Fold>
      <Fold
        title="Points of interest"
        editable={admin}
        summary={<Chips items={planet.notable ?? []} />}
      >
        <NotablePlacesField planet={planet} />
      </Fold>
      {admin && (
        <section className="mod-block">
          <header>
            <h3>Look</h3>
          </header>
          <LookEditor planet={planet} system={system} />
        </section>
      )}
    </>
  );
}

function Chips({ items }: { items: string[] }) {
  const [open, setOpen] = useState(false);
  if (!items.length) return <p className="p-empty">None recorded.</p>;
  const shown = open ? items : items.slice(0, 8);
  return (
    <div className="mod-chips">
      {shown.map((t, i) => (
        <span key={`${i}-${t}`} className="p-chip">
          {t}
        </span>
      ))}
      {items.length > 8 && (
        <button type="button" className="p-link" onClick={() => setOpen(!open)}>
          {open ? 'Show fewer' : `${items.length - 8} more`}
        </button>
      )}
    </div>
  );
}

function FleetPanel({ fleet, admin }: { fleet: Fleet; admin: boolean }) {
  const faction = useFaction(fleet.faction);
  const power = strength(fleet);
  return (
    <>
      <div className="mod-title">
        <h2 className="sr-only">{fleet.name}</h2>
        <Inline
          label="Name"
          className="mod-h"
          value={fleet.name}
          placeholder="Unnamed"
          maxLength={30}
          editable={admin}
          onChange={(name, contested) => name && editFleet(fleet, { name }, contested)}
        />
        <div className="mod-by">
          <span className="mod-faction">
            <FactionIcon faction={faction} />
            <span>{faction.label}</span>
          </span>
        </div>
      </div>
      <section className="mod-block">
        <header>
          <h3>Commander</h3>
        </header>
        <Inline
          label="Commander"
          value={fleet.commander ?? ''}
          placeholder={admin ? 'Add a commander' : 'Unknown'}
          editable={admin}
          maxLength={40}
          onChange={(v, contested) => editFleet(fleet, { commander: v || undefined }, contested)}
        />
      </section>
      <section className="mod-block">
        <header>
          <h3>{power.label}</h3>
        </header>
        <div className="mod-power" role="img" aria-label={`${power.filled} of ${power.total}`}>
          <span style={{ transform: `scaleX(${power.filled / power.total})` }} />
        </div>
      </section>
      <Fold title="Ships" editable={admin} summary={<ShipList fleet={fleet} />}>
        <FleetShipsFields fleet={fleet} />
      </Fold>
      <Fold
        title="Details"
        editable={admin}
        summary={<Facts facts={fleetFacts(fleet).filter((f) => f.label !== 'Commander')} />}
      >
        <div className="mod-stack">
          <FactionSelect
            value={fleet.faction}
            onChange={(faction) => editFleet(fleet, { faction })}
          />
          <LeadShipSelect
            value={fleet.modelType}
            onChange={(modelType) => editFleet(fleet, { modelType })}
          />
        </div>
      </Fold>
    </>
  );
}

function SystemPanel({ system }: { system: StarSystem }) {
  const faction = useFaction(system.faction);
  return (
    <>
      <div className="mod-title">
        <PanelHeading focusKey={system.id}>{system.name}</PanelHeading>
        <div className="mod-by">
          <span className="mod-faction">
            <FactionIcon faction={faction} />
            <span>{faction.label}</span>
          </span>
        </div>
      </div>
      <LongText
        label="Description"
        value={writtenRecord(system.description)}
        placeholder="Nothing has been written yet."
        editable={false}
        onChange={() => {}}
      />
      <section className="mod-block">
        <header>
          <h3>{count(system.planets.length, 'planet')}</h3>
        </header>
        <ul className="mod-planets">
          {system.planets.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => choose({ kind: 'system', id: system.id, planetId: p.id })}
              >
                <span>{p.name}</span>
                <small>{planetType(p)}</small>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section className="mod-block">
        <Facts facts={systemFacts(system)} />
      </section>
      {systemNotables(system).length > 0 && (
        <section className="mod-block">
          <header>
            <h3>Points of interest</h3>
          </header>
          <Chips items={systemNotables(system)} />
        </section>
      )}
    </>
  );
}

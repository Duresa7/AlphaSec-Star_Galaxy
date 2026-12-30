import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import * as Popover from '@radix-ui/react-popover';
import { Command } from 'cmdk';
import {
  ArrowLeft,
  CalendarDays,
  Download,
  Eye,
  EyeOff,
  Flag,
  HelpCircle,
  Home,
  Layers,
  LogOut,
  Maximize2,
  MessageSquareText,
  Minus,
  Move,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Settings,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type { Fleet, Planet, StarSystem } from '@/types';
import { shipCatalog } from '@/data/shipCatalog';
import {
  cancelPlacement,
  discardAll,
  patchFleet,
  patchPlanet,
  patchSystem,
  placeAt,
  removeSelected,
  resolve,
  retryLoad,
  revertChange,
  saveAll,
  select,
  selectionForSystem,
  setAltitude,
  setPlacementDraft,
  setQuery,
  settleConflict,
  setUiHidden,
  setYear,
  showAllFactions,
  startPlacement,
  toggleFaction,
  toggleLayer,
  undo,
  useProto,
  type Placement,
  type Resolved,
} from '../core/store';
import { search } from '../core/search';
import { mapCamera } from '../scene/camera';
import { MapScene } from '../scene/MapScene';
import { SCENES } from '../scene/theme';
import { frameListeners, ghost, GHOST_SPOT, resetView, zoomIn, zoomOut } from '../scene/mapApi';
import { screenSpots, type Marker } from '../scene/projection';
import {
  ControlBars,
  ControlEditor,
  DeleteButton,
  Dot,
  FactionManager,
  FactionSelect,
  IconButton,
  ListField,
  LookEditor,
  PanelHeading,
  PresetPicker,
  ShipList,
  Stepper,
  Switch,
  TextField,
  ToastHost,
} from '../shared/parts';
import { Facts, FleetShipsFields, MarkerSizeOf, ModelSelect } from '../shared/details';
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
import {
  count,
  planetAlert,
  planetType,
  splitList,
  strength,
  systemNotables,
} from '../shared/text';
import { newFleetDraft, newPlanetDraft } from '../shared/drafts';
import { Sheet } from '../shared/Sheet';
import { Tour, type TourStep } from '../shared/Tour';
import { download, openAdmin, openFeedback, signOut, TITLE, useViewName } from '../shared/site';
import { SignedOut } from '../shared/SignedOut';
import './modern.css';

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
    target: '[data-tour="add"]',
    title: 'Add something',
    body: 'Start here, or right-click the map exactly where a planet or fleet belongs.',
  },
];

type Panel = 'none' | 'inspector' | 'factions';

export function Modern() {
  const phone = useIsPhone();
  const resolved = useResolved();
  const admin = useProto((s) => s.role === 'admin');
  const altitude = useProto((s) => s.altitude);
  const placement = useProto((s) => s.placement);
  const uiHidden = useProto((s) => s.uiHidden);
  const justPlaced = useProto((s) => s.justPlaced);
  const loadState = useProto((s) => s.loadState);

  const [panel, setPanel] = useState<Panel>(
    altitude === 'close' && resolved ? 'inspector' : 'none',
  );
  const [palette, setPalette] = useState(false);
  const [touring, setTouring] = useState(false);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    point: { x: number; z: number };
    marker: Marker | null;
  } | null>(null);
  const [snap, setSnap] = useState(0);

  // Flying somewhere always brings the full panel along; that is one move, not two.
  const [seen, setSeen] = useState({ altitude, justPlaced });
  if (seen.altitude !== altitude || seen.justPlaced !== justPlaced) {
    setSeen({ altitude, justPlaced });
    if (altitude === 'close' && seen.altitude !== 'close') setPanel('inspector');
    if (justPlaced && !seen.justPlaced) setPanel('inspector');
  }
  // With nothing left to describe, the next click starts again from the small card.
  if (panel === 'inspector' && !resolved) setPanel('none');
  const inspecting = panel === 'inspector' && Boolean(resolved) && !placement;
  const managing = panel === 'factions' && admin && !placement;
  const card = Boolean(resolved) && !inspecting && !managing && !placement && altitude === 'map';

  // On the map, opening the panel only shifts the view if the panel would hide what it describes.
  const pinnedId = resolved ? markerId(resolved) : '';
  const [covered, setCovered] = useState(false);
  useLayoutEffect(() => {
    const spot = screenSpots.get(pinnedId);
    setCovered(inspecting && Boolean(spot && spot.x > window.innerWidth - 470));
  }, [inspecting, pinnedId]);

  const height = window.innerHeight;
  const heights = inspecting || managing ? [Math.round(height * 0.52), height - 84] : [250];
  useInsets(
    uiHidden
      ? { left: 0, right: 0, top: 0, bottom: 0 }
      : phone
        ? { left: 0, right: 0, top: 70, bottom: inspecting || managing ? heights[0] : 90 }
        : {
            left: 0,
            right: inspecting && (altitude === 'close' || covered) ? 432 : 0,
            top: 64,
            bottom: 90,
          },
  );

  const closePalette = () => {
    setPalette(false);
    setQuery('');
  };
  const closeDetails = () => {
    setPanel('none');
    select(null);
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
      else if (placement) cancelPlacement();
      else if (managing) setPanel('none');
      else if (altitude === 'close') {
        setAltitude('map');
        setPanel('none');
      } else if (inspecting) setPanel('none');
      else select(null);
    },
  });

  const begin = (kind: 'planet' | 'fleet', point: { x: number; z: number } | null) => {
    setMenu(null);
    closePalette();
    startPlacement(
      kind === 'planet' ? { kind, draft: newPlanetDraft() } : { kind, draft: newFleetDraft() },
    );
    ghost.point = point ?? mapCamera.centre();
  };

  const inspector = inspecting && resolved && (
    <Inspector
      resolved={resolved}
      onBack={() => {
        setPanel('none');
        if (altitude === 'close') setAltitude('map');
      }}
      onClose={closeDetails}
    />
  );
  const factionsPanel = managing && (
    <>
      <PanelTop onClose={() => setPanel('none')}>
        <PanelHeading focusKey="factions">Factions</PanelHeading>
      </PanelTop>
      <div className="mod-body">
        <FactionManager />
      </div>
    </>
  );

  return (
    <div className="proto-map mod">
      <h1 className="sr-only">{TITLE} Galaxy Map</h1>
      <MapScene
        theme={SCENES.modern}
        placementStyle="pin"
        onPick={(marker, double) => {
          const next = marker.system
            ? selectionForSystem(marker.system)
            : ({ kind: 'fleet', id: marker.id } as const);
          setMenu(null);
          select(next, double ? 'close' : 'map');
        }}
        onEmptyClick={() => {
          if (menu) return setMenu(null);
          if (palette) return closePalette();
          if (altitude === 'close') setAltitude('map');
          closeDetails();
        }}
        onMapMenu={({ clientX, clientY, point, marker }) => {
          if (placement) return;
          setMenu({ x: clientX, y: clientY, point, marker });
        }}
      />

      {uiHidden ? (
        <button type="button" className="p-button mod-show" onClick={() => setUiHidden(false)}>
          <Eye aria-hidden="true" />
          Show interface
        </button>
      ) : (
        <>
          <a href="/" className="mod-brand">
            <ArrowLeft aria-hidden="true" />
            {TITLE}
          </a>
          {loadState !== 'ready' ? (
            <LoadCard />
          ) : (
            <>
              {phone ? (
                (card || inspecting || managing) && (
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
                    <Pinned id={markerId(resolved)} className="mod-card">
                      <QuickLook resolved={resolved} onOpen={() => setPanel('inspector')} />
                    </Pinned>
                  )}
                  <AnimatePresence>
                    {(inspecting || managing) && (
                      <SidePanel key="side">{inspector || factionsPanel}</SidePanel>
                    )}
                  </AnimatePresence>
                </>
              )}
              {!placement && !palette && <EmptyHint admin={admin} />}
              {placement && (
                <Pinned id={GHOST_SPOT} className="mod-card mod-composer" phone={phone}>
                  <Composer placement={placement} />
                </Pinned>
              )}
              {menu && (
                <MapMenu
                  {...menu}
                  admin={admin}
                  onClose={() => setMenu(null)}
                  onBegin={begin}
                  onOpen={(altitude) => {
                    const m = menu.marker;
                    if (!m) return;
                    select(
                      m.system ? selectionForSystem(m.system) : { kind: 'fleet', id: m.id },
                      altitude,
                    );
                    if (altitude === 'map') setPanel('inspector');
                    setMenu(null);
                  }}
                />
              )}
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
                  setTouring(true);
                }}
              />
            </>
          )}
        </>
      )}
      <ToastHost />
      {touring && <Tour steps={TOUR} onClose={() => setTouring(false)} />}
      <SignedOut />
    </div>
  );
}

const markerId = (r: Resolved) => (r.kind === 'fleet' ? r.fleet.id : r.system.id);

function EmptyHint({ admin }: { admin: boolean }) {
  const empty = useProto((s) => s.systems.length + s.fleets.length === 0);
  if (!empty) return null;
  return (
    <div className="mod-card mod-load">
      <h2 className="p-heading">Nothing charted yet</h2>
      <p>
        {admin
          ? 'Right-click anywhere on the map to add the first planet or fleet, or use the plus in the bar.'
          : 'Planets and fleets will appear here once they are added.'}
      </p>
    </div>
  );
}

function LoadCard() {
  const loading = useProto((s) => s.loadState === 'loading');
  return (
    <div className="mod-card mod-load" role="status">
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
    const follow = () => {
      const el = ref.current;
      const spot = screenSpots.get(id);
      if (!el || !spot) return;
      const { w, h } = mapCamera.size;
      const [cw, ch] = [el.offsetWidth, el.offsetHeight];
      const reach = Math.max(spot.r * 1.6, 18) + 12;
      if (side === 1 && spot.x + reach + cw > w - 12) side = -1;
      else if (side === -1 && spot.x - reach - cw < 12) side = 1;
      const x = side === 1 ? spot.x + reach : spot.x - reach - cw;
      const y = Math.min(h - ch - 90, Math.max(72, spot.y - 44));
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
  const summary =
    resolved.kind === 'fleet'
      ? [
          count(resolved.fleet.shipCount, 'ship'),
          resolved.fleet.commander && `led by ${resolved.fleet.commander}`,
        ]
          .filter(Boolean)
          .join(', ')
      : resolved.kind === 'planet'
        ? resolved.planet.description || resolved.system.description
        : resolved.system.description;
  const kind =
    resolved.kind === 'fleet'
      ? 'Fleet'
      : resolved.kind === 'planet'
        ? planetType(resolved.planet)
        : count(resolved.system.planets.length, 'planet');
  return (
    <div className="mod-quick">
      <header>
        <h2>{nameOf(resolved)}</h2>
        <IconButton label="Close" onClick={() => select(null)}>
          <X aria-hidden="true" />
        </IconButton>
      </header>
      <p className="mod-by">
        <Dot color={faction.barColor} />
        <span>
          {faction.label}, {kind.charAt(0).toLowerCase() + kind.slice(1)}
        </span>
      </p>
      {summary && <p className="mod-summary">{summary}</p>}
      <footer>
        <button type="button" className="p-button p-primary" onClick={onOpen}>
          Open
        </button>
        <button type="button" className="p-button" onClick={() => setAltitude('close')}>
          <Maximize2 aria-hidden="true" /> Fly there
        </button>
      </footer>
    </div>
  );
}

/** The first step of making something: only what it needs to exist. The rest is edited in place. */
function Composer({ placement }: { placement: Placement }) {
  const [preset, setPreset] = useState<string | null>('terran');
  const down = () => placeAt(ghost.point ?? mapCamera.centre());
  if (placement.kind === 'move') {
    return (
      <div className="mod-quick">
        <h2>Move {placement.name}</h2>
        <p>Click the map where it should go.</p>
        <footer>
          <button type="button" className="p-button p-primary" onClick={down}>
            Move here
          </button>
          <button type="button" className="p-button" onClick={cancelPlacement}>
            Cancel
          </button>
        </footer>
      </div>
    );
  }
  const ready = Boolean(placement.draft.name.trim());
  return (
    <form
      className="mod-quick"
      aria-label={`New ${placement.kind}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) down();
      }}
    >
      <input
        className="mod-name"
        aria-label={`Name of the new ${placement.kind}`}
        placeholder={`Name this ${placement.kind}`}
        value={placement.draft.name}
        maxLength={placement.kind === 'planet' ? 30 : 60}
        autoFocus
        onChange={(e) => setPlacementDraft({ ...placement.draft, name: e.target.value })}
      />
      <FactionSelect
        value={placement.draft.faction}
        onChange={(faction) => setPlacementDraft({ ...placement.draft, faction })}
      />
      {placement.kind === 'planet' ? (
        <PresetPicker
          activeId={preset}
          onPick={(p) => {
            setPreset(p.id);
            setPlacementDraft({
              ...placement.draft,
              type: p.planetType,
              appearance: { ...p.appearance, seed: placement.draft.appearance.seed },
            });
          }}
        />
      ) : (
        <>
          <TextField
            label="Commander, if known"
            value={placement.draft.commander}
            onChange={(commander) => setPlacementDraft({ ...placement.draft, commander })}
          />
          <div className="p-inline">
            <select
              className="p-input"
              aria-label="Main ship"
              value={placement.draft.composition[0]?.catalogId}
              onChange={(e) => {
                const ship = shipCatalog.find((s) => s.id === e.target.value);
                if (!ship) return;
                setPlacementDraft({
                  ...placement.draft,
                  modelType: ship.modelType,
                  composition: [
                    {
                      catalogId: ship.id,
                      name: ship.name,
                      shipClass: ship.shipClass,
                      modelType: ship.modelType,
                      quantity: placement.draft.composition[0]?.quantity ?? 10,
                    },
                  ],
                });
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
              value={placement.draft.composition[0]?.quantity ?? 1}
              min={1}
              onChange={(quantity) =>
                setPlacementDraft({
                  ...placement.draft,
                  composition: placement.draft.composition.map((e, i) =>
                    i ? e : { ...e, quantity },
                  ),
                })
              }
            />
          </div>
        </>
      )}
      <p className="p-hint">Click the map to move it somewhere else.</p>
      <footer>
        <button type="submit" className="p-button p-primary" disabled={!ready}>
          Create here
        </button>
        <button type="button" className="p-button" onClick={cancelPlacement}>
          Cancel
        </button>
      </footer>
    </form>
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
  onOpen: (altitude: 'map' | 'close') => void;
}) {
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const target = () => {
    const s = useProto.getState();
    return marker
      ? resolve(
          s,
          marker.system ? selectionForSystem(marker.system) : { kind: 'fleet', id: marker.id },
        )
      : null;
  };
  return (
    <Popover.Root open onOpenChange={(open) => !open && onClose()}>
      <Popover.Anchor asChild>
        <span
          ref={(el) => setRoot(el?.closest<HTMLElement>('.proto-map') ?? null)}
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
              <button type="button" onClick={() => onOpen('map')}>
                <Eye aria-hidden="true" /> Open details
              </button>
              <button type="button" onClick={() => onOpen('close')}>
                <Maximize2 aria-hidden="true" /> Fly there
              </button>
              {admin && (
                <button
                  type="button"
                  onClick={() => {
                    const t = target();
                    onClose();
                    if (t) startPlacement(moveTarget(t));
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
                    const t = target();
                    onClose();
                    if (t) removeSelected(t);
                  }}
                >
                  <Trash2 aria-hidden="true" /> Delete
                </button>
              )}
            </>
          ) : (
            <>
              {admin && (
                <>
                  <button type="button" onClick={() => onBegin('planet', point)}>
                    <Plus aria-hidden="true" /> New planet here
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
                  resetView();
                }}
              >
                <RefreshCw aria-hidden="true" /> Whole galaxy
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
  const year = useProto((s) => s.year);
  const layers = useProto((s) => s.layers);
  const hidden = useProto((s) => s.hiddenFactions);
  const name = useProto((s) => s.accountName);
  const altitude = useProto((s) => s.altitude);
  const placing = useProto((s) => Boolean(s.placement));
  const view = useViewName();
  const filtered = Object.keys(hidden).length > 0 || Object.values(layers).some((on) => !on);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!palette) return;
    const outside = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onPalette(false);
    };
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [palette, onPalette]);

  const account = (
    <Pop
      label="Account and more"
      trigger={
        <span className="mod-avatar" aria-hidden="true">
          {[...name.trim()][0]?.toUpperCase()}
        </span>
      }
    >
      {(close) => (
        <div className="mod-actions">
          <p>
            Signed in as <b>{name}</b>
          </p>
          {(
            [
              ['Download map', <Download key="i" aria-hidden="true" />, () => download(view)],
              ['Hide interface', <EyeOff key="i" aria-hidden="true" />, () => setUiHidden(true)],
              ['Replay tour', <HelpCircle key="i" aria-hidden="true" />, onTour],
              ['Send feedback', <MessageSquareText key="i" aria-hidden="true" />, openFeedback],
              ...(admin
                ? [['Admin page', <Settings key="i" aria-hidden="true" />, openAdmin] as const]
                : []),
              ['Sign out', <LogOut key="i" aria-hidden="true" />, signOut],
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
        </div>
      )}
    </Pop>
  );

  return (
    <div className="mod-dock" ref={ref}>
      {admin && !palette && !placing && <Changes />}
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
          <span>{phone ? 'Search or do' : 'Search or do anything'}</span>
          {!phone && <kbd>{/Mac|iP/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}</kbd>}
        </button>
        <span data-tour="layers">
          <Pop
            label="Factions and layers"
            badge={filtered}
            trigger={<Layers aria-hidden="true" />}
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
        {!phone && (
          <Pop
            label={`Year ${year} ATC`}
            trigger={
              <>
                <CalendarDays aria-hidden="true" />
                <span>{year} ATC</span>
              </>
            }
          >
            {() => (
              <div className="mod-year">
                <p>Old Republic Era</p>
                {admin ? (
                  <Stepper label="Year" value={year} min={-99999} onChange={setYear} />
                ) : (
                  <b>{year} ATC</b>
                )}
              </div>
            )}
          </Pop>
        )}
        {admin && (
          <span data-tour="add">
            <Pop label="Add a planet or fleet" trigger={<Plus aria-hidden="true" />}>
              {(close) => (
                <div className="mod-actions">
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      onBegin('planet', null);
                    }}
                  >
                    <Plus aria-hidden="true" /> New planet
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
                  <p>Or right-click the map where it belongs.</p>
                </div>
              )}
            </Pop>
          </span>
        )}
        {!phone && (
          <span className="mod-zoom" role="group" aria-label="Zoom">
            <IconButton label="Zoom out" onClick={zoomOut}>
              <Minus aria-hidden="true" />
            </IconButton>
            <IconButton label="Zoom in" onClick={zoomIn}>
              <Plus aria-hidden="true" />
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
          </span>
        )}
        {account}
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
        ref={(el) => setRoot(el?.closest<HTMLElement>('.proto-map') ?? null)}
        className="mod-trigger"
        aria-label={badge ? `${label}, some are hidden` : label}
        title={label}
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
  const year = useProto((s) => s.year);
  const stats = useFactionStats();
  const hidden = useProto((s) => s.hiddenFactions);
  const layers = useProto((s) => s.layers);
  return (
    <div className="mod-shown">
      {stats.map((f) => (
        <Switch key={f.id} checked={!hidden[f.id]} onChange={() => toggleFaction(f.id)}>
          <Dot color={f.color} />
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
        {Object.keys(hidden).length > 0 && (
          <button type="button" className="p-link" onClick={showAllFactions}>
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
      <Switch checked={layers.fleets} onChange={() => toggleLayer('fleets')}>
        Fleets
      </Switch>
      <Switch checked={layers.labels} onChange={() => toggleLayer('labels')}>
        Names
      </Switch>
      <Switch checked={layers.traffic} onChange={() => toggleLayer('traffic')}>
        Civilian traffic
      </Switch>
      {phone && (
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
  const query = useProto((s) => s.query);
  const systems = useProto((s) => s.systems);
  const fleets = useProto((s) => s.fleets);
  const factions = useProto((s) => s.factions);
  const layers = useProto((s) => s.layers);
  const hidden = useProto((s) => s.hiddenFactions);
  const year = useProto((s) => s.year);
  const view = useViewName();
  const hits = useMemo(() => search({ systems, fleets }, query, 8), [systems, fleets, query]);

  const typedYear = /^(?:year\s*)?(-?\d{1,5})$/i.exec(query.trim())?.[1];
  const commands: Array<{ label: string; words?: string; icon: ReactNode; run: () => void }> = [
    ...(admin
      ? [
          {
            label: 'New planet',
            words: 'add create',
            icon: <Plus />,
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
        ['fleets', 'fleets'],
        ['labels', 'names'],
        ['traffic', 'civilian traffic'],
      ] as const
    ).map(([id, label]) => ({
      label: `${layers[id] ? 'Hide' : 'Show'} ${label}`,
      words: 'layer toggle labels',
      icon: <Layers />,
      run: () => toggleLayer(id),
    })),
    ...factions.map((f) => ({
      label: `${hidden[f.id] ? 'Show' : 'Hide'} ${f.label}`,
      words: 'faction filter toggle',
      icon: <Dot color={f.barColor} />,
      run: () => toggleFaction(f.id),
    })),
    {
      label: 'Show the whole galaxy',
      words: 'reset zoom camera back',
      icon: <RefreshCw />,
      run: () => {
        if (useProto.getState().altitude === 'close') setAltitude('map');
        resetView();
      },
    },
    {
      label: 'Download map',
      words: 'save picture image',
      icon: <Download />,
      run: () => download(view),
    },
    { label: 'Hide interface', words: 'ui clean', icon: <EyeOff />, run: () => setUiHidden(true) },
    { label: 'Replay tour', words: 'help guide', icon: <HelpCircle />, run: onTour },
    { label: 'Send feedback', words: 'report bug', icon: <MessageSquareText />, run: openFeedback },
    ...(admin ? [{ label: 'Admin page', words: 'users', icon: <Settings />, run: openAdmin }] : []),
    {
      label: 'Back to AlphaSec',
      words: 'main site home leave',
      icon: <Home />,
      run: () => window.location.assign('/'),
    },
    { label: 'Sign out', words: 'account log out', icon: <LogOut />, run: signOut },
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
                  select(hit.selection, 'close');
                }}
              >
                <Dot color={factions.find((f) => f.id === hit.faction)?.barColor ?? '#808080'} />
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
          onValueChange={setQuery}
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

function Changes() {
  const changes = useChanges();
  const [open, setOpen] = useState(false);
  const saveState = useProto((s) => s.saveState);
  const conflict = useProto((s) => s.conflict);
  const canUndo = useProto((s) => s.history.length > 0);
  if (conflict) {
    return (
      <div className="mod-changes" data-tone="warn" role="alert">
        <p>
          <b>
            {conflict.by} {conflict.theirs ? 'also changed' : 'deleted'} {conflict.name}
          </b>
          <span>
            {conflict.theirs
              ? `They saved a new ${conflict.detail} while you were editing.`
              : 'It is gone from the map unless you keep yours.'}
          </span>
        </p>
        <div>
          <button type="button" className="p-button" onClick={() => settleConflict('theirs')}>
            {conflict.theirs ? 'Use theirs' : 'Let it go'}
          </button>
          <button
            type="button"
            className="p-button p-primary"
            onClick={() => settleConflict('mine')}
          >
            {conflict.theirs ? 'Keep mine' : 'Keep it'}
          </button>
        </div>
      </div>
    );
  }
  if (!changes.length) return null;
  const saving = saveState === 'saving';
  const failed = saveState === 'failed';
  return (
    <div className="mod-changes" data-tone={failed ? 'bad' : undefined} aria-live="polite">
      {open && (
        <ul>
          {changes.map((c) => (
            <li key={`${c.kind}-${c.id}`}>
              <span>
                {c.name}
                <small>{c.summary}</small>
              </span>
              <button
                type="button"
                className="p-link"
                aria-label={`Revert ${c.name}`}
                onClick={() => revertChange(c)}
              >
                Revert
              </button>
            </li>
          ))}
        </ul>
      )}
      <div>
        <button
          type="button"
          className="mod-count"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {failed ? 'Could not save' : saving ? 'Saving' : count(changes.length, 'unsaved change')}
          <small>{failed ? 'Nothing is lost' : open ? 'Hide the list' : 'See what changed'}</small>
        </button>
        {canUndo && (
          <IconButton label="Undo the last change" disabled={saving} onClick={undo}>
            <Undo2 aria-hidden="true" />
          </IconButton>
        )}
        <button type="button" className="p-button" disabled={saving} onClick={discardAll}>
          Discard
        </button>
        <button
          type="button"
          className="p-button p-primary"
          disabled={saving}
          onClick={() => void saveAll()}
        >
          {saving ? 'Saving…' : failed ? 'Try again' : 'Save'}
        </button>
      </div>
    </div>
  );
}

/* ── The full panel ──────────────────────────────────────── */

function SidePanel({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <motion.aside
      className="mod-side"
      aria-label="Details"
      initial={reduce ? { opacity: 0 } : { opacity: 0, transform: 'translateX(60px) scale(0.98)' }}
      animate={{ opacity: 1, transform: 'translateX(0px) scale(1)' }}
      exit={
        reduce
          ? { opacity: 0 }
          : {
              opacity: 0,
              transform: 'translateX(40px) scale(0.98)',
              transition: { duration: 0.18, ease: [0.23, 1, 0.32, 1] },
            }
      }
      transition={{ type: 'spring', bounce: 0, duration: 0.55 }}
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
  const admin = useProto((s) => s.role === 'admin');
  const altitude = useProto((s) => s.altitude);
  const body = useRef<HTMLDivElement>(null);
  const id =
    resolved.kind === 'fleet'
      ? resolved.fleet.id
      : resolved.kind === 'planet'
        ? resolved.planet.id
        : resolved.system.id;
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
          <SystemPanel system={resolved.system} admin={admin} />
        )}
        <div className="mod-row">
          <button
            type="button"
            className="p-button"
            onClick={() => setAltitude(altitude === 'close' ? 'map' : 'close')}
          >
            <Maximize2 aria-hidden="true" />
            {altitude === 'close' ? 'See it on the map' : 'Fly there'}
          </button>
          {admin && (
            <button
              type="button"
              className="p-button"
              onClick={() => startPlacement(moveTarget(resolved))}
            >
              <Move aria-hidden="true" /> Move
            </button>
          )}
        </div>
        {admin && <MarkerSizeOf resolved={resolved} />}
        {admin && isCustom(resolved) && (
          <DeleteButton
            what={
              resolved.kind === 'fleet' ? 'fleet' : resolved.kind === 'planet' ? 'planet' : 'system'
            }
            onDelete={() => removeSelected(resolved)}
          />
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
function Inline({
  label,
  value,
  onChange,
  placeholder,
  editable,
  className = '',
  long,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  editable: boolean;
  className?: string;
  long?: boolean;
  maxLength?: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  const editing = draft !== null;
  useAutoGrow(area, draft ?? '', editing);
  useEffect(() => {
    if (!editing) {
      if (returning.current) button.current?.focus();
      returning.current = false;
      return;
    }
    area.current?.focus();
    area.current?.select();
  }, [editing]);

  if (!editable) {
    return (
      <div className={`mod-text ${className}`} data-empty={value ? undefined : ''}>
        {value || placeholder}
      </div>
    );
  }
  const finish = (keep: boolean) => {
    if (keep && draft !== null && draft !== value) onChange(draft.trim());
    setDraft(null);
  };
  if (!editing) {
    return (
      <button
        ref={button}
        type="button"
        className={`mod-text mod-inline ${className}`}
        data-empty={value ? undefined : ''}
        aria-label={`${label}: ${value || 'empty'}. Edit`}
        onClick={() => setDraft(value)}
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
      value={draft}
      maxLength={maxLength}
      placeholder={placeholder}
      onChange={(e) => setDraft(long ? e.target.value : e.target.value.replace(/\n/g, ' '))}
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
  onChange: (v: string) => void;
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

function PlanetPanel({
  planet,
  system,
  admin,
}: {
  planet: Planet;
  system: StarSystem;
  admin: boolean;
}) {
  const patch = (p: Partial<Planet>) => patchPlanet(planet.systemId, planet.id, p);
  const faction = useFaction(planet.faction);
  const alert = planetAlert(planet);
  const list = (items: string[]) => items.join(', ') || undefined;
  return (
    <>
      <div className="mod-title">
        <h2 className="sr-only">{planet.name}</h2>
        <Inline
          label="Name"
          className="mod-h"
          value={planet.name}
          placeholder="Unnamed"
          maxLength={60}
          editable={admin && Boolean(system.isCustom)}
          onChange={(name) => name && patch({ name })}
        />
        <div className="mod-by">
          <span className="mod-faction">
            <Dot color={faction.barColor} />
            <span>{faction.label}</span>
          </span>
          <Inline
            label="Type"
            value={planetType(planet)}
            placeholder="Type"
            editable={admin}
            onChange={(v) => patch({ customType: v || undefined })}
          />
        </div>
        {system.planets.length > 1 && (
          <button
            type="button"
            className="p-link"
            onClick={() => select({ kind: 'system', id: system.id })}
          >
            Part of the {system.name} system
          </button>
        )}
      </div>
      {alert && <p className="mod-alert">{alert}</p>}
      <LongText
        label="Planetary record"
        value={planet.description}
        placeholder={admin ? 'Write about this place' : 'Nothing has been written yet.'}
        editable={admin}
        onChange={(description) => patch({ description })}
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
          <ListField
            label="Climate"
            items={splitList(planet.climate)}
            placeholder="Such as temperate"
            onChange={(v) => patch({ climate: list(v) })}
          />
          <ListField
            label="Terrain"
            items={splitList(planet.terrain)}
            placeholder="Such as forests"
            onChange={(v) => patch({ terrain: list(v) })}
          />
          <ListField
            label="Inhabitants"
            items={splitList(planet.nativeInhabitants)}
            placeholder="Who lives here"
            onChange={(v) => patch({ nativeInhabitants: list(v) })}
          />
          <ListField
            label="Hyperlanes"
            items={planet.hyperlanes ?? []}
            placeholder="Routes that pass by"
            onChange={(v) => patch({ hyperlanes: v.length ? v : undefined })}
          />
        </div>
      </Fold>
      <Fold
        title="Points of interest"
        editable={admin}
        summary={<Chips items={planet.notable ?? []} />}
      >
        <ListField
          label="Add with Enter"
          items={planet.notable ?? []}
          placeholder="Such as a city or ruin"
          onChange={(v) => patch({ notable: v.length ? v : undefined })}
        />
      </Fold>
      {admin && (
        <section className="mod-block">
          <header>
            <h3>Look</h3>
          </header>
          <LookEditor planet={planet} />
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
          maxLength={60}
          editable={admin}
          onChange={(name) => name && patchFleet(fleet.id, { name })}
        />
        <div className="mod-by">
          <span className="mod-faction">
            <Dot color={faction.barColor} />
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
          onChange={(v) => patchFleet(fleet.id, { commander: v || undefined })}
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
            onChange={(f) => patchFleet(fleet.id, { faction: f })}
          />
          <ModelSelect
            value={fleet.modelType}
            onChange={(modelType) => patchFleet(fleet.id, { modelType })}
          />
        </div>
      </Fold>
    </>
  );
}

function SystemPanel({ system, admin }: { system: StarSystem; admin: boolean }) {
  const faction = useFaction(system.faction);
  return (
    <>
      <div className="mod-title">
        <PanelHeading focusKey={system.id}>{system.name}</PanelHeading>
        <div className="mod-by">
          <span className="mod-faction">
            <Dot color={faction.barColor} />
            <span>{faction.label}</span>
          </span>
        </div>
      </div>
      <LongText
        label="Description"
        value={system.description}
        placeholder={admin ? 'Write about this system' : 'Nothing has been written yet.'}
        editable={admin}
        onChange={(description) => patchSystem(system.id, { description })}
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
                onClick={() => select({ kind: 'planet', id: p.id, systemId: system.id })}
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

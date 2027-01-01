import * as THREE from 'three';
import type { DetailedWorld } from '@/config/worlds';

export type ViewMode = 'topdown' | 'system' | 'fleet';
export type Faction = string;
export type ShipModelType =
  | 'sith'
  | 'republic'
  | 'valor'
  | 'terminus'
  | 'thranta'
  | 'interdictor'
  | 'hutt'
  | 'star_guard'
  | 'supremacy'
  | 'extinction'
  | 'imperial_shuttle';
export type FactionFilters = Record<string, boolean>;

export interface FactionConfig {
  id: string;
  label: string;
  markerColor: string;
  barColor: string;
  /** One of `FACTION_ICONS`, or a newer one. Without it, the faction has the one it comes with. */
  icon?: string | null;
  sortOrder: number;
  isBuiltin: boolean;
}
export type PlanetType =
  | 'terrestrial'
  | 'gas_giant'
  | 'ice'
  | 'desert'
  | 'volcanic'
  | 'ocean'
  | 'jungle'
  | 'city'
  | 'barren'
  | 'destroyed';
export type PlanetSurfaceStyle =
  'landmass' | 'dunes' | 'icy' | 'ridged' | 'urban' | 'bands' | 'cratered';
export type PlanetRenderStyle = 'procedural' | 'holo';

/**
 * Drives the procedural planet shader. Generated entirely from `seed`, so a
 * planet costs nothing to store or serve beyond these few numbers.
 */
export interface PlanetAppearance {
  renderStyle: PlanetRenderStyle;
  surface: PlanetSurfaceStyle;
  seed: number;
  colorLow: string;
  colorMid: string;
  colorHigh: string;
  /** Floods everything below this height with `colorLow`; 0 disables water. */
  waterLevel: number;
  iceCaps: number;
  clouds: number;
  cloudColor: string;
  atmosphere: number;
  atmosphereColor: string;
  nightLights: number;
  nightLightColor: string;
  rings: number;
  ringColor: string;
  roughness: number;
  /** Drawn with real relief and layers. A planet without it looks as it always has. */
  world?: DetailedWorld;
}

export interface Planet {
  id: string;
  name: string;
  type: PlanetType;
  position: THREE.Vector3;
  radius: number;
  faction: Faction;
  description: string;
  hyperlanes?: string[];
  climate?: string;
  terrain?: string;
  notable?: string[];
  nativeInhabitants?: string;
  systemId: string;
  factionControl?: Partial<Record<Faction, number>>;
  customColor?: string;
  customType?: string;
  appearance?: PlanetAppearance;
  /** An admin's word on whether this is a major place. Without it, `isMajor` decides. */
  major?: boolean;
}
export interface StarSystem {
  /** The row as it was read, for saving over it. `planets` is unchecked, and can be anything. */
  stored?: {
    createdBy?: string | null;
    updatedAt: string;
    planets: readonly unknown[] | null | undefined;
  };
  id: string;
  name: string;
  position: THREE.Vector3;
  faction: Faction;
  planets: Planet[];
  starType: 'yellow' | 'red' | 'blue' | 'white' | 'binary';
  importance: 'capital' | 'major' | 'minor' | 'outpost';
  description: string;
  region: GalaxyRegion;
  isCustom?: boolean;
  customColor?: string;
  markerSize?: number;
}
export type GalaxyRegion =
  | 'deep_core'
  | 'core_worlds'
  | 'colonies'
  | 'inner_rim'
  | 'expansion_region'
  | 'mid_rim'
  | 'outer_rim'
  | 'unknown_regions';
export interface Fleet {
  stored?: { createdBy?: string | null; updatedAt: string; composition?: unknown };
  id: string;
  name: string;
  faction: Faction;
  position: THREE.Vector3;
  shipCount: number;
  modelType: ShipModelType;
  markerSize?: number;
  flagship?: string;
  commander?: string;
  systemId?: string;
  isCustom?: boolean;
  composition?: FleetShipEntry[];
}
export interface FleetShipEntry {
  catalogId: string;
  name: string;
  shipClass: string;
  modelType: ShipModelType | null;
  quantity: number;
  isCustomEntry?: boolean;
}
export interface SearchResult {
  type: 'system' | 'planet' | 'fleet';
  id: string;
  name: string;
  parentName?: string;
  parentSystemId?: string;
}

export type UserRole = 'user' | 'galaxy_user' | 'admin' | 'bossman';

export interface UserProfile {
  id: string;
  email: string;
  display_name: string;
  role: UserRole;
  galaxy_map_requested: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserManagementProfile {
  id: string;
  display_name: string;
  email: string | null;
  role: UserRole;
  galaxy_map_requested: boolean;
  created_at: string;
  updated_at: string;
  can_manage: boolean;
}

export type AuditAction =
  | 'system_created'
  | 'system_moved'
  | 'system_deleted'
  | 'system_resized'
  | 'fleet_created'
  | 'fleet_moved'
  | 'fleet_deleted'
  | 'fleet_resized'
  | 'fleet_updated'
  | 'planet_stats_updated'
  | 'role_changed'
  | 'timeline_changed'
  | 'display_name_changed'
  | 'email_changed'
  | 'password_changed'
  | 'password_reset_completed'
  | 'password_reset_sent'
  | 'account_deleted'
  | 'faction_created'
  | 'faction_updated'
  | 'faction_deleted';

// Actions members may record about their own account, through log_own_action.
export type SelfServiceAuditAction = Extract<
  AuditAction,
  'password_changed' | 'email_changed' | 'password_reset_completed' | 'display_name_changed'
>;

export interface AuditLogEntry {
  id: number;
  user_id: string;
  action: AuditAction;
  entity_type: 'system' | 'fleet' | 'user' | 'faction';
  entity_id: string;
  entity_name: string;
  details: Record<string, unknown> | null;
  created_at: string;
  display_name?: string;
}

export interface PlanetStatsUpdate {
  name?: string;
  hyperlanes?: string[] | null;
  faction?: Faction;
  factionControl?: Partial<Record<Faction, number>> | null;
  description?: string | null;
  climate?: string | null;
  terrain?: string | null;
  notable?: string[] | null;
  nativeInhabitants?: string | null;
  customColor?: string | null;
  customType?: string | null;
  appearance?: PlanetAppearance | null;
  major?: boolean | null;
}
export interface FleetStatsUpdate {
  name?: string;
  shipCount?: number;
  faction?: Faction;
  modelType?: ShipModelType;
  commander?: string;
  composition?: FleetShipEntry[];
}
/**
 * What to change, or how to work that out from the latest version. A part of a larger value, such as
 * one ship of a list, goes the second way. Otherwise two of them would each bring the rest as it was,
 * and the second would undo the first.
 */
export type Update<T, Patch> = Patch | ((latest: T) => Patch);

export interface GalaxySelectionStore {
  viewMode: ViewMode;
  selectedSystemId: string | null;
  selectedPlanetId: string | null;
  selectedFleetId: string | null;
  setSelectedSystem: (id: string | null) => void;
  setTopDownSelection: (systemId: string | null, planetId?: string | null) => void;
  setTopDownFleetSelection: (fleetId: string | null) => void;
  setSelectedPlanet: (id: string | null) => void;
  setSelectedFleet: (id: string | null) => void;
  resetCameraFlag: boolean;
  requestCameraReset: () => void;
  clearResetCameraFlag: () => void;
  zoomDelta: number;
  requestZoom: (delta: number) => void;
  clearZoomDelta: () => void;
}

export interface PendingCustomPlanet {
  name: string;
  color: string;
  faction: Faction;
  type: PlanetType;
  appearance: PlanetAppearance;
}

export interface FleetDraft {
  name: string;
  faction: Faction;
  commander: string;
  modelType: ShipModelType;
  composition: FleetShipEntry[];
}

export type PlanetDraft = Omit<PendingCustomPlanet, 'color'> & {
  /** Null follows the colour of the planet's faction. */
  color: string | null;
};

/** Something waiting for a spot on the map. */
export type Placement =
  | { kind: 'planet'; draft: PlanetDraft }
  | { kind: 'fleet'; draft: FleetDraft }
  | {
      kind: 'move';
      target: 'system' | 'fleet';
      id: string;
      name: string;
      /** Where it stood when the move began. */
      from: Spot;
    };

/**
 * What a full builder is open for: something new, or the design of something that exists. `start`
 * is what the draft was copied from, which tells apart what was changed in the builder.
 */
export type OpenBuilder =
  | {
      kind: 'planet';
      draft: PlanetDraft;
      editing?: Editing<PlanetDraft> & { systemId: string; planetId: string };
    }
  | {
      kind: 'fleet';
      draft: FleetDraft;
      /** `total` is how many ships there were with the list it started from. */
      editing?: Editing<FleetDraft> & { fleetId: string; total: number };
    };

/** What a builder keeps about something that already exists. */
export interface Editing<Draft> {
  start: Draft;
  /** Parts typed over while someone else was changing them. */
  contested?: Array<keyof Draft>;
}

/** A question that has to be answered before something hard to take back happens. */
export interface MapQuestion {
  title: string;
  body: string;
  confirm: string;
  onConfirm: () => void;
}

export type NewKind = 'planet' | 'fleet';

/** New planets and fleets that are not on the map yet, kept until they are placed or thrown away. */
export interface NewDrafts {
  /** Which of the two was worked on last. */
  kind: NewKind;
  planet: PlanetDraft | null;
  fleet: FleetDraft | null;
}

export interface FactionDraft extends Pick<FactionConfig, 'label' | 'markerColor' | 'barColor'> {
  icon: string | null;
}

/** What was changed in a faction's form, and what each of those held when it was first touched. */
export interface FactionEdits {
  edits: Partial<FactionDraft>;
  seen: Partial<FactionDraft>;
}

/** Faction forms by faction, kept until they are shared or cancelled. */
export interface FactionForms {
  open: string | null;
  edited: Record<string, FactionEdits>;
  /** What was asked for in each form, which goes on when the form is out of sight. */
  requests: Record<string, FactionRequest>;
  /** The ID of the new faction. It stays the same until that is shared, so it exists only once. */
  newId: string | null;
}

export interface FactionRequest {
  to: 'share' | 'delete';
  /** What someone else had changed when this was asked. */
  clash: string;
  state: 'asked' | 'busy' | 'failed';
}

export type MapLook = 'classic' | 'modern' | 'console';

export interface GalaxyUIStore {
  showFleets: boolean;
  showLabels: boolean;
  showLanes: boolean;
  showCivilianTraffic: boolean;
  toggleFleets: () => void;
  toggleLabels: () => void;
  toggleLanes: () => void;
  toggleCivilianTraffic: () => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  factionFilters: FactionFilters;
  toggleFactionFilter: (faction: string) => void;
  showOnlyFaction: (faction: string) => void;
  showAllFactions: () => void;
  syncFactionFilters: (factionIds: string[]) => void;
  /** Which interface is drawn over the map. Remembered on this device. */
  look: MapLook;
  setLook: (look: MapLook) => void;
  /** Whether Console's desk is folded away. Null until someone chooses. Remembered on this device. */
  deskFolded: boolean | null;
  setDeskFolded: (folded: boolean) => void;
  uiHidden: boolean;
  setUiHidden: (hidden: boolean) => void;
  hoveredId: string | null;
  setHovered: (id: string | null) => void;
  /** An admin is holding a marker, so the map must stay put under it. */
  carrying: boolean;
  setCarrying: (carrying: boolean) => void;
  placement: Placement | null;
  setPlacement: (placement: Placement | null) => void;
  builder: OpenBuilder | null;
  setBuilder: (builder: OpenBuilder | null) => void;
  question: MapQuestion | null;
  setQuestion: (question: MapQuestion | null) => void;
  drafts: NewDrafts;
  setDrafts: (drafts: Partial<NewDrafts>) => void;
  factionForms: FactionForms;
  setFactionForms: (forms: Partial<FactionForms>) => void;
  /** `undo` is the deletion that the message offers to take back. */
  toast: { id: number; message: string; undo: Deletion | null } | null;
  notify: (message: string, undo?: Deletion) => void;
  dismissToast: () => void;
}

/** Who controls a planet and how much of it everybody holds. */
export type Holding = Pick<Planet, 'faction' | 'factionControl'>;

/** Something both changed that only one of them can have decided. */
export type Clash =
  | { about: 'holders'; planet: string; mine: Holding; theirs: Holding }
  | { about: 'look'; planet: string }
  /** Both gave a ship they both have another number. */
  | { about: 'numbers'; ships: Array<Record<'mine' | 'theirs', FleetShipEntry>> }
  | {
      about: 'ships';
      mine: Pick<Fleet, 'composition' | 'shipCount'>;
      theirs: Pick<Fleet, 'composition' | 'shipCount'>;
    };

export interface MapConflict {
  kind: 'system' | 'fleet' | 'timeline';
  id: string;
  name: string;
  deleted: boolean;
  collision?: boolean;
  /** What of the other's work would be replaced as a whole by keeping one's own. */
  clashes?: Clash[];
  /** It is new and its save got no answer. By now it is not there, and nobody can tell why. */
  unsure?: boolean;
  savedCopy?: StarSystem | Fleet;
}

export interface PendingChange {
  kind: MapConflict['kind'];
  id: string;
  name: string;
  change: 'created' | 'edited' | 'deleted';
  fields: string[];
  /**
   * It is being saved, or that got no answer and it is being found out whether it arrived. Until
   * the outcome is known, nothing about it can be changed, taken back or given up.
   */
  lock?: 'saving' | 'checking';
}

/** What could not be changed because it is being saved. Nothing when the change was made. */
export type Refused = Pick<PendingChange, 'kind' | 'id'> | undefined;

/** Something on the map that was deleted here and not saved yet. */
export type Deletion = Pick<PendingChange, 'kind' | 'id'>;

/** A place on the map, seen from above. */
export type Spot = { x: number; z: number };

export interface GalaxyDataStore {
  pendingChanges: PendingChange[];
  canUndo: boolean;
  undo: () => void;
  /** Whether this deletion is still here to take back, whatever else was changed since. */
  canUndoDeletion: (deletion: Deletion) => boolean;
  undoDeletion: (deletion: Deletion) => void;
  revertChange: (kind: PendingChange['kind'], id: string) => void;
  renameCustomSystem: (id: string, name: string) => void;
  conflicts: MapConflict[];
  resolveConflict: (conflict: MapConflict, choice: 'local' | 'remote') => void;
  systems: StarSystem[];
  fleets: Fleet[];
  isLoading: boolean;
  loadError: string | null;
  /** The live connection has been gone for more than a moment. */
  outOfDate: boolean;
  /** Something is being sent. That alone stops nothing else. */
  isWriting: boolean;
  writeError: string | null;
  dismissWriteError: () => void;
  currentYear: number;
  /*
   * `contested` marks an edit that began from a value someone else has changed since. It is kept,
   * together with a conflict for this person to settle before saving. Only something typed says so
   * or not. Its field keeps it when it is refused, so nobody has to be told.
   */
  setCurrentYear: (year: number, contested?: boolean) => Refused;
  initializeData: () => Promise<void>;
  /** Shows everything that others changed in one go, once it has all been applied. */
  applyTogether: (apply: () => void) => void;
  applyRemoteSystemUpsert: (system: StarSystem) => void;
  /** `told` means that a live message said so, and not that a read came back without it. */
  applyRemoteSystemDelete: (id: string, told?: boolean) => void;
  applyRemoteFleetUpsert: (fleet: Fleet) => void;
  applyRemoteFleetDelete: (id: string, told?: boolean) => void;
  applyRemoteYear: (year: number) => void;
  /** The stored version of everything on the shared map that is not built in. */
  versions: (kind: 'system' | 'fleet') => Map<string, string | undefined>;
  /** Whether this version of a shared item, or a newer one, has already arrived. */
  holdsVersion: (kind: 'system' | 'fleet', id: string, updatedAt: string | undefined) => boolean;
  /** Entries for which the shared map has yet to receive the listed version or a newer one. */
  missingVersions: (
    kind: 'system' | 'fleet',
    incoming: ReadonlyMap<string, string>,
  ) => [string, string][];
  updatePlanetStats: (
    systemId: string,
    planetId: string,
    stats: Update<Planet, PlanetStatsUpdate>,
    contested?: boolean,
    seen?: StarSystem,
  ) => Refused;
  /** Gives a faction this share of a planet, or takes it off the planet with none. */
  updatePlanetShare: (systemId: string, planetId: string, faction: Faction, share: number) => void;
  addCustomSystem: (system: StarSystem) => Promise<void>;
  /** `seen` is what it looked like when it was chosen, in case someone else has changed it since. */
  removeCustomSystem: (id: string, seen?: StarSystem) => Refused;
  previewCustomSystemPosition: (id: string, position: THREE.Vector3) => void;
  /** `from` is where it stood when the move began. */
  updateCustomSystemPosition: (id: string, position: THREE.Vector3, from?: Spot) => void;
  updateCustomSystemMarkerSize: (id: string, markerSize: number) => void;
  addCustomFleet: (fleet: Fleet) => Promise<void>;
  removeCustomFleet: (id: string, seen?: Fleet) => Refused;
  previewCustomFleetPosition: (id: string, position: THREE.Vector3) => void;
  updateCustomFleetPosition: (id: string, position: THREE.Vector3, from?: Spot) => void;
  /** Shows a marker where it really is again. */
  cancelPositionPreview: (kind: 'system' | 'fleet', id: string) => void;
  updateFleetMarkerSize: (id: string, markerSize: number) => void;
  /** `seen` is the version this change was begun on, if someone else changed the same since. */
  updateFleetStats: (
    id: string,
    updates: Update<Fleet, FleetStatsUpdate>,
    contested?: boolean,
    seen?: Fleet,
  ) => Refused;
  getFilteredSystems: () => StarSystem[];
  getFactionStats: () => Record<string, { planets: number; fleets: number; shipUnits: number }>;
  dirtySystemIds: Set<string>;
  dirtyFleetIds: Set<string>;
  dirtyTimeline: boolean;
  hasPendingChanges: boolean;
  /** Unsaved work can wait out of sight, so that the map shows only what is shared. */
  showUnsaved: (show: boolean) => void;
  saveAllChanges: () => Promise<void>;
  /** Finds out whether saves that got no answer arrived. */
  settleSaves: () => Promise<void>;
  /** Everything goes back to the shared map, except what is being saved and what is to stay. */
  discardAllChanges: (staying?: Deletion[]) => void;
  /** Drops every unsaved change at once, even in the middle of saving them. */
  forgetChanges: () => void;
}

export type NotificationType = 'article' | 'update';

export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  message: string | null;
  href: string;
  createdAt: string;
  read: boolean;
}

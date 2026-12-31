import { MapConflictError, UnreadableListError } from './mapConflict';
import { equalJSON } from '@/utils/equalJSON';
import { asStored } from '@/utils/asStored';
import { shipTotal } from '@/utils/fleetComposition';
import { starSystems } from './galaxyData';
import * as THREE from 'three';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase, supabaseConfigured } from '@/lib/supabase';
import { askWithin, withTimeout } from '@/utils/withTimeout';
import { logger } from '@/utils/logger';
import type {
  StarSystem,
  Fleet,
  Faction,
  Planet,
  AuditAction,
  SelfServiceAuditAction,
  AuditLogEntry,
  UserManagementProfile,
  ShipModelType,
  FactionConfig,
  FleetShipEntry,
  PlanetAppearance,
  PlanetSurfaceStyle,
} from '@/types';
import { PLANET_SURFACE_STYLES } from '@/config/planetPresets';
import { readWorld } from '@/config/worlds';
import { overStored } from './overStored';

const AUTH_LOOKUP_TIMEOUT_MS = 8_000;

export const getAuthenticatedUserId = async (): Promise<string | null> => {
  if (!supabaseConfigured) return null;
  try {
    const { data, error } = await withTimeout(
      supabase.auth.getUser(),
      AUTH_LOOKUP_TIMEOUT_MS,
      'Auth user lookup timed out.',
    );
    if (error) {
      logger.error('Failed to resolve auth user:', error);
      return null;
    }
    return data.user?.id ?? null;
  } catch (error) {
    logger.error('Failed to resolve auth user:', error);
    return null;
  }
};

export interface DbSystem {
  updated_at: string;
  id: string;
  name: string;
  position_x: number;
  position_y: number;
  position_z: number;
  custom_color: string | null;
  marker_size: number | null;
  planets: DbPlanet[];
  created_by: string | null;
}

interface DbPlanet {
  id: string;
  name: string;
  type: string;
  radius: number;
  faction: Faction;
  description: string;
  hyperlanes?: string[];
  climate?: string;
  terrain?: string;
  notable?: string[];
  nativeInhabitants?: string;
  factionControl?: Partial<Record<Faction, number>>;
  customColor?: string;
  customType?: string;
  appearance?: unknown;
  major?: unknown;
}

/** A row edited by hand can hold plain text where a list belongs. It shows as the one item it is. */
const sanitizeStringArray = (value: unknown): string[] | undefined => {
  const list = typeof value === 'string' ? [value] : value;
  if (!Array.isArray(list)) return undefined;
  const items = list
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length > 0 ? items : undefined;
};

/** Lists are kept as one line of text, but a hand-edited row can hold a real list. */
const sanitizeText = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : sanitizeStringArray(value)?.join(', ');

/** For a single word or colour. A number is written out, and nothing else can be shown. */
const sanitizeWord = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : typeof value === 'number' ? String(value) : undefined;

/**
 * Rows predate the appearance field and the column is free-form jsonb, so the
 * value is checked rather than cast. Anything malformed falls back to
 * undefined, which renders the plain sphere exactly as before.
 */
const sanitizeAppearance = (value: unknown): PlanetAppearance | undefined => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const a = value as Record<string, unknown>;

  // Clamped, not just checked: these land in float32 shader uniforms, where a
  // large finite double overflows to Infinity and poisons the bloom buffer for
  // the whole scene. The designer's sliders cannot produce one, but the column
  // is free-form, so a hand-edited row can.
  const num = (key: string, fallback: number, max = 1): number =>
    typeof a[key] === 'number' && Number.isFinite(a[key])
      ? Math.min(Math.max(a[key] as number, 0), max)
      : fallback;
  const color = (key: string, fallback: string): string =>
    typeof a[key] === 'string' && /^#[0-9a-fA-F]{6}$/.test(a[key] as string)
      ? (a[key] as string)
      : fallback;

  if (!PLANET_SURFACE_STYLES.includes(a.surface as PlanetSurfaceStyle)) return undefined;

  const world = readWorld(a.world);
  return {
    renderStyle: a.renderStyle === 'holo' ? 'holo' : 'procedural',
    surface: a.surface as PlanetSurfaceStyle,
    seed: num('seed', 1337, 99999),
    colorLow: color('colorLow', '#123a52'),
    colorMid: color('colorMid', '#4A7C59'),
    colorHigh: color('colorHigh', '#8B7355'),
    waterLevel: num('waterLevel', 0),
    iceCaps: num('iceCaps', 0),
    clouds: num('clouds', 0),
    cloudColor: color('cloudColor', '#F2F6FA'),
    atmosphere: num('atmosphere', 0, 1.5),
    atmosphereColor: color('atmosphereColor', '#87CEEB'),
    nightLights: num('nightLights', 0),
    nightLightColor: color('nightLightColor', '#FFCC66'),
    rings: num('rings', 0),
    ringColor: color('ringColor', '#E2C9A0'),
    roughness: num('roughness', 0.8),
    ...(world && { world }),
  };
};

export interface DbFleet {
  updated_at: string;
  id: string;
  name: string;
  position_x: number;
  position_y: number;
  position_z: number;
  faction: Faction;
  ship_count: number;
  model_type: ShipModelType;
  marker_size: number | null;
  commander: string | null;
  composition: FleetShipEntry[];
  created_by: string | null;
}

/**
 * A share written as text counts if it is a plain number, and nothing else does. The database goes
 * by the same rule in `app_private.share_of`.
 */
const PLAIN_NUMBER = /^[ \t\n\r]*[+]?([0-9]+[.]?[0-9]*|[.][0-9]+)[ \t\n\r]*$/;
const readShare = (share: unknown) => {
  if (typeof share === 'number') return share;
  return typeof share === 'string' && PLAIN_NUMBER.test(share) ? Number(share) : NaN;
};

/** Old rows can hold a share as text, or one that is no share at all. */
const readShares = ({ factionControl }: Partial<DbPlanet>): Planet['factionControl'] =>
  factionControl && typeof factionControl === 'object'
    ? Object.fromEntries(
        Object.entries(factionControl)
          .map(([id, share]): [string, number] => [id, readShare(share)])
          .filter(([, share]) => Number.isFinite(share) && share > 0),
      )
    : undefined;

/** The map wrote this for a planet nobody had described. Only exactly this counts as no record. */
const isDefaultRecord = (text: unknown, name: string) =>
  typeof text === 'string' && text.trim() === `Custom planet: ${name}`.trim();

/**
 * Two planets of an old row can share an ID, and an edit to one would then reach both. On the map
 * each gets its own. What is stored stays as it is, because saving goes by their order.
 */
function distinctIds() {
  const taken = new Set<string>();
  return (wanted: string, place: number) => {
    let id = wanted;
    while (taken.has(id)) id += `-${place}`;
    taken.add(id);
    return id;
  };
}

/**
 * Where the planets of a stored list are. An empty place is no planet, but it stays where it is, and
 * so do planets that cannot be read.
 */
const planetPlaces = (stored: unknown) =>
  Array.isArray(stored) ? stored.flatMap((entry, i) => (entry == null ? [] : [i])) : [];

export function dbToSystem(row: DbSystem): StarSystem {
  const base = starSystems.find((system) => system.id === row.id);
  const distinct = distinctIds();
  const planets = planetPlaces(row.planets).map((i): Planet => {
    const p: Partial<DbPlanet> = row.planets[i];
    const id = sanitizeWord(p.id) || `${row.id}${i === 0 ? '-prime' : `-planet-${i + 1}`}`;
    const name = sanitizeWord(p.name) || row.name;
    return {
      id: distinct(id, i + 1),
      name,
      type: (sanitizeWord(p.type) || 'terrestrial') as Planet['type'],
      position: new THREE.Vector3(0, 0, 0),
      radius: typeof p.radius === 'number' ? p.radius : 1,
      faction: sanitizeWord(p.faction) || 'neutral',
      description: isDefaultRecord(p.description, name) ? '' : (sanitizeText(p.description) ?? ''),
      hyperlanes: sanitizeStringArray(p.hyperlanes),
      climate: sanitizeText(p.climate),
      terrain: sanitizeText(p.terrain),
      notable: sanitizeStringArray(p.notable),
      nativeInhabitants: sanitizeText(p.nativeInhabitants),
      systemId: row.id,
      factionControl: readShares(p),
      customColor: sanitizeWord(p.customColor),
      customType: sanitizeWord(p.customType),
      appearance: sanitizeAppearance(p.appearance),
      major: typeof p.major === 'boolean' ? p.major : undefined,
    };
  });

  return {
    id: row.id,
    name: row.name,
    position: asStored(new THREE.Vector3(row.position_x, row.position_y, row.position_z)),
    stored: { createdBy: row.created_by, updatedAt: row.updated_at, planets: row.planets },
    faction: planets[0]?.faction || 'neutral',
    starType: base?.starType ?? 'white',
    importance: base?.importance ?? 'minor',
    description: planets[0]?.description ?? '',
    region: base?.region ?? 'unknown_regions',
    isCustom: !base,
    customColor: row.custom_color ?? undefined,
    markerSize: row.marker_size ?? undefined,
    planets,
  };
}

/** Old lists can hold a number written as text, which would be added to as text, or no name. */
const readShip = (entry: FleetShipEntry): FleetShipEntry => {
  const quantity: unknown = entry.quantity;
  const count = typeof quantity === 'string' && quantity.trim() ? Number(quantity) : NaN;
  return {
    ...entry,
    name: sanitizeWord(entry.name) ?? '',
    shipClass: sanitizeWord(entry.shipClass) ?? '',
    ...(Number.isFinite(count) && { quantity: count }),
  };
};

export function dbToFleet(row: DbFleet): Fleet {
  const composition =
    Array.isArray(row.composition) && row.composition.some(Boolean)
      ? row.composition.filter(Boolean).map(readShip)
      : undefined;
  return {
    id: row.id,
    name: row.name,
    position: asStored(new THREE.Vector3(row.position_x, row.position_y, row.position_z)),
    faction: row.faction,
    stored: {
      createdBy: row.created_by,
      updatedAt: row.updated_at,
      composition: row.composition,
    },
    shipCount: shipTotal(composition, row.ship_count),
    modelType: row.model_type,
    markerSize: row.marker_size ?? undefined,
    commander: row.commander ?? undefined,
    isCustom: true,
    composition,
  };
}

function serializeSystemForDb(system: StarSystem, userId: string) {
  return {
    id: system.id,
    name: system.name,
    position_x: system.position.x,
    position_y: system.position.y,
    position_z: system.position.z,
    custom_color: system.customColor || null,
    marker_size: system.markerSize ?? null,
    planets: system.planets.map((p) => ({
      id: p.id,
      name: p.name,
      type: p.type,
      radius: p.radius,
      faction: p.faction,
      description: p.description,
      ...(Array.isArray(p.hyperlanes) && p.hyperlanes.length > 0
        ? { hyperlanes: p.hyperlanes }
        : {}),
      climate: p.climate,
      terrain: p.terrain,
      notable: p.notable,
      nativeInhabitants: p.nativeInhabitants,
      factionControl: p.factionControl,
      customColor: p.customColor,
      customType: p.customType,
      ...(p.appearance ? { appearance: p.appearance } : {}),
      ...(p.major === undefined ? {} : { major: p.major }),
    })),
    created_by: userId,
  };
}

function serializeFleetForDb(fleet: Fleet, userId: string) {
  return {
    id: fleet.id,
    name: fleet.name,
    position_x: fleet.position.x,
    position_y: fleet.position.y,
    position_z: fleet.position.z,
    faction: fleet.faction,
    ship_count: shipTotal(fleet.composition, fleet.shipCount),
    model_type: fleet.modelType,
    marker_size: fleet.markerSize ?? null,
    commander: fleet.commander?.trim() || null,
    composition: fleet.composition ?? [],
    created_by: userId,
  };
}

type Presence = 'required' | 'nullable';

/*
 * What a live message must hold to stand for the row. The database leaves large columns that did
 * not change out of it, and cuts a message that is too big down to its small ones. A required
 * column is never null in the database, so null there means the same.
 */
const WHOLE_SYSTEM: Record<keyof DbSystem, Presence> = {
  id: 'required',
  name: 'required',
  position_x: 'required',
  position_y: 'required',
  position_z: 'required',
  custom_color: 'nullable',
  marker_size: 'nullable',
  planets: 'required',
  created_by: 'nullable',
  updated_at: 'required',
};
const WHOLE_FLEET: Record<keyof DbFleet, Presence> = {
  id: 'required',
  name: 'required',
  position_x: 'required',
  position_y: 'required',
  position_z: 'required',
  faction: 'required',
  ship_count: 'required',
  model_type: 'required',
  marker_size: 'nullable',
  commander: 'nullable',
  composition: 'required',
  created_by: 'nullable',
  updated_at: 'required',
};

const holds = (row: object, columns: Record<string, Presence>) => {
  const sent = new Map<string, unknown>(Object.entries(row));
  return Object.entries(columns).every(([column, presence]) =>
    presence === 'required' ? sent.get(column) != null : sent.has(column),
  );
};
export const isWholeSystem = (row: Partial<DbSystem>): row is DbSystem => holds(row, WHOLE_SYSTEM);
export const isWholeFleet = (row: Partial<DbFleet>): row is DbFleet => holds(row, WHOLE_FLEET);

// One row as it is stored now. An absent row is null, and a failed read throws, because a retry
// must tell them apart. Never upsert a draft, even when the last insert may have committed
// without a response.
export async function loadMapRow(kind: 'system' | 'fleet', id: string, signal?: AbortSignal) {
  const query = supabase.from(tableOf(kind)).select('*').eq('id', id);
  const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle();
  if (error) throw error;
  if (!data) {
    await believeNothing();
    return null;
  }
  return kind === 'system' ? dbToSystem(data as DbSystem) : dbToFleet(data as DbFleet);
}

const MAP_ROLES = ['galaxy_user', 'admin', 'bossman'];

async function ownRole(signal?: AbortSignal) {
  const { data: auth } = await supabase.auth.getSession();
  if (!auth.session) return null;
  signal?.throwIfAborted();
  const query = supabase.from('profiles').select('role').eq('id', auth.session.user.id);
  const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle();
  if (error) throw error;
  return String(data?.role);
}

/**
 * Row security also shows nothing to someone who may no longer see the map. Before something
 * counts as gone, make sure that this is not the reason.
 */
async function believeNothing(signal?: AbortSignal, limitMs?: number) {
  if (!MAP_ROLES.includes((await readPage(signal, limitMs, ownRole)) ?? '')) {
    throw new Error('This account may not see the map, so an empty answer says nothing.');
  }
}

/** Whether this account may still change the map. Row security refuses without giving a reason. */
export async function mayEditMap() {
  const role = await ownRole();
  return role === 'admin' || role === 'bossman';
}

type MapTable = 'custom_systems' | 'custom_fleets' | 'custom_factions';

/** The server cuts a longer answer off at this many rows, without saying so. */
const PAGE = 1000;

/** One request, given up after this long. The limit is not for all pages of a table together. */
function readPage<T>(
  signal: AbortSignal | undefined,
  limitMs: number | undefined,
  read: (signal?: AbortSignal) => Promise<T>,
) {
  return limitMs === undefined ? read(signal) : askWithin(limitMs, read, signal);
}

/**
 * Every row of a table, page by page. A page starts after the last ID of the one before, so rows
 * that come or go in the meantime shift nothing. It is all of them or an error, never a part.
 */
async function loadAll<T extends { id: string }>(
  table: MapTable,
  {
    columns = '*',
    signal,
    limitMs,
  }: { columns?: string; signal?: AbortSignal; limitMs?: number } = {},
): Promise<T[]> {
  const rows = new Map<string, T>();
  let last: string | undefined;
  let left = 0;
  for (;;) {
    let query = supabase.from(table).select(columns, { count: 'exact' });
    if (last !== undefined) query = query.gt('id', last);
    const { data, error, count } = await readPage(signal, limitMs, async (page) =>
      (page ? query.abortSignal(page) : query).order('id').limit(PAGE).returns<T[]>(),
    );
    if (error) throw error;
    for (const row of data) {
      if (rows.has(row.id)) throw new Error(`${table} came back out of order.`);
      rows.set(row.id, row);
      last = row.id;
    }
    if (!data.length && (!rows.size || left)) await believeNothing(signal, limitMs);
    // The count is of what was left to send, so it also shows a server with shorter pages.
    left = Math.max(0, (count ?? 0) - data.length);
    if (!data.length || (count !== null && !left)) return [...rows.values()];
  }
}

const tableOf = (kind: 'system' | 'fleet') =>
  kind === 'system' ? 'custom_systems' : 'custom_fleets';

/** The version of every planet or fleet, which is a small part of what they weigh themselves. */
export async function loadVersions(
  kind: 'system' | 'fleet',
  signal: AbortSignal,
  limitMs?: number,
) {
  const rows = await loadAll<{ id: string; updated_at: string }>(tableOf(kind), {
    columns: 'id, updated_at',
    signal,
    limitMs,
  });
  return new Map(rows.map((row) => [row.id, row.updated_at]));
}

/** An address can hold only so many IDs. */
const IDS_AT_ONCE = 50;

/**
 * These rows as they are stored now. The ones that are no longer there are left out. With the
 * version list that the IDs came from, it can tell when every row is needed.
 */
export async function loadMapRows(
  kind: 'system' | 'fleet',
  ids: string[],
  versions?: ReadonlyMap<string, string>,
  signal?: AbortSignal,
  limitMs?: number,
) {
  if (versions && ids.length === versions.size && ids.length > IDS_AT_ONCE) {
    // Paging saves round trips when every row is needed. Ignore additions since the version list.
    const all =
      kind === 'system'
        ? await loadCustomSystems(signal, limitMs)
        : await loadCustomFleets(signal, limitMs);
    return all.filter((row) => versions.has(row.id));
  }
  const items: Array<StarSystem | Fleet> = [];
  for (let at = 0; at < ids.length; at += IDS_AT_ONCE) {
    let left = ids.slice(at, at + IDS_AT_ONCE);
    // A server can send fewer rows at once than were asked for.
    while (left.length) {
      const query = supabase.from(tableOf(kind)).select('*').in('id', left);
      const { data, error } = await readPage(signal, limitMs, async (page) =>
        page ? query.abortSignal(page) : query,
      );
      if (error) throw error;
      if (!data.length) break;
      for (const row of data) {
        items.push(kind === 'system' ? dbToSystem(row as DbSystem) : dbToFleet(row as DbFleet));
      }
      left = left.filter((id) => !data.some((row) => row.id === id));
    }
  }
  return items;
}

export async function loadCustomSystems(
  signal?: AbortSignal,
  limitMs?: number,
): Promise<StarSystem[]> {
  if (!supabaseConfigured) return [];
  return (await loadAll<DbSystem>('custom_systems', { signal, limitMs })).map(dbToSystem);
}

// Preserve unrecognised legacy JSON and avoid rewriting defaults introduced by
// the display decoder. Only fields actually changed in the editor go back.
function changes(next: object, previous: object) {
  const before = new Map(Object.entries(previous));
  return Object.fromEntries(
    Object.entries(next).filter(([key, value]) => !equalJSON(value, before.get(key))),
  );
}

function confirmed<T>(result: { data: T | null; error: { code: string } | null }): T {
  if (result.error?.code === '23505') throw new MapConflictError();
  if (result.error) throw result.error;
  if (!result.data) throw new MapConflictError();
  return result.data;
}

// An edit may have been reverted before Save. Check the version in that
// case too, without issuing an empty PATCH or bumping updated_at.
async function writeVersion(
  table: 'custom_systems' | 'custom_fleets',
  id: string,
  updatedAt: string,
  patch: Record<string, unknown>,
) {
  const rows = supabase.from(table);
  const query = Object.keys(patch).length ? rows.update(patch).select() : rows.select();
  return query.eq('id', id).eq('updated_at', updatedAt).maybeSingle();
}

export async function insertCustomSystem(system: StarSystem, userId: string) {
  const result = await supabase
    .from('custom_systems')
    .insert(serializeSystemForDb(system, userId))
    .select()
    .maybeSingle();
  return dbToSystem(confirmed<DbSystem>(result));
}

/**
 * A list may only be written over a list, or over nothing. A row whose list never arrived is not
 * the shared version, so it is loaded again first.
 */
function checkList(stored: unknown, name: string, what: 'planets' | 'ships') {
  if (stored === undefined) throw new MapConflictError();
  if (stored !== null && !Array.isArray(stored)) throw new UnreadableListError(name, what);
}

export async function saveSystem(
  system: StarSystem,
  userId: string,
  previous: StarSystem | undefined,
) {
  if (!previous?.stored) {
    if (!previous || !starSystems.some((s) => s.id === system.id)) throw new MapConflictError();
    return insertCustomSystem(system, userId);
  }
  const { updatedAt, planets: raw } = previous.stored;
  if (!updatedAt) throw new MapConflictError();
  const next = serializeSystemForDb(system, userId);
  const before = serializeSystemForDb(previous, userId);
  const patch = changes(next, before);
  if (patch.planets) {
    checkList(raw, system.name, 'planets');
    if (before.planets.length !== next.planets.length) throw new MapConflictError();
    const planets = [...(raw ?? [])];
    const places = planetPlaces(raw);
    next.planets.forEach((planet, i) => {
      const old = before.planets[i];
      if (!old || old.id !== planet.id) throw new MapConflictError();
      const kept = planets[places[i]];
      const edits = changes(planet, old);
      const dropped = Object.keys(old).filter((key) => !(key in planet));
      if (!Object.keys(edits).length && !dropped.length) return;
      if (typeof kept !== 'object' || Array.isArray(kept)) {
        throw new UnreadableListError(system.name, 'planets');
      }
      const merged: Record<string, unknown> = { ...kept };
      if (edits.appearance) {
        edits.appearance = overStored(merged.appearance, old.appearance, planet.appearance);
      }
      Object.assign(merged, edits);
      for (const key of dropped) delete merged[key];
      // Under another name, the default text would pass for something people wrote.
      if ('name' in edits && isDefaultRecord(merged.description, old.name)) merged.description = '';
      planets[places[i]] = merged;
    });
    patch.planets = planets;
  }
  const result = await writeVersion('custom_systems', system.id, updatedAt, patch);
  return dbToSystem(confirmed<DbSystem>(result));
}

export async function deleteCustomSystem(id: string, updatedAt: string | undefined) {
  if (!updatedAt) throw new MapConflictError();
  confirmed(
    await supabase
      .from('custom_systems')
      .delete()
      .eq('id', id)
      .eq('updated_at', updatedAt)
      .select('id')
      .maybeSingle(),
  );
}

export async function loadCustomFleets(signal?: AbortSignal, limitMs?: number): Promise<Fleet[]> {
  if (!supabaseConfigured) return [];
  return (await loadAll<DbFleet>('custom_fleets', { signal, limitMs })).map(dbToFleet);
}

export async function insertCustomFleet(fleet: Fleet, userId: string) {
  const result = await supabase
    .from('custom_fleets')
    .insert(serializeFleetForDb(fleet, userId))
    .select()
    .maybeSingle();
  return dbToFleet(confirmed<DbFleet>(result));
}

/** Every ship as it is stored, with another number if it was given one. */
function storedShips(ships: FleetShipEntry[], raw: FleetShipEntry[]): object[] {
  const left = raw.filter(Boolean).map((stored) => ({ stored, read: readShip(stored) }));
  const take = (fits: (read: FleetShipEntry) => boolean) => {
    const at = left.findIndex(({ read }) => fits(read));
    return at < 0 ? undefined : left.splice(at, 1)[0].stored;
  };
  // The unchanged ones first, so that a changed one is not taken for them.
  const same = ships.map((ship) => take((read) => JSON.stringify(read) === JSON.stringify(ship)));
  return ships.map((ship, i) => {
    const { quantity } = ship;
    const alike = (read: FleetShipEntry) =>
      JSON.stringify({ ...read, quantity: null }) === JSON.stringify({ ...ship, quantity: null });
    const stored = same[i] ?? take(alike);
    if (!stored) return ship;
    return same[i] ? stored : { ...stored, quantity };
  });
}

export async function saveFleet(fleet: Fleet, userId: string, previous: Fleet | undefined) {
  if (!previous?.stored?.updatedAt) throw new MapConflictError();
  const patch = changes(serializeFleetForDb(fleet, userId), serializeFleetForDb(previous, userId));
  if (patch.composition) {
    const { composition: raw } = previous.stored;
    checkList(raw, fleet.name, 'ships');
    patch.composition = storedShips(fleet.composition ?? [], Array.isArray(raw) ? raw : []);
  }
  const result = await writeVersion('custom_fleets', fleet.id, previous.stored.updatedAt, patch);
  return dbToFleet(confirmed<DbFleet>(result));
}

export async function deleteCustomFleet(id: string, updatedAt: string | undefined) {
  if (!updatedAt) throw new MapConflictError();
  confirmed(
    await supabase
      .from('custom_fleets')
      .delete()
      .eq('id', id)
      .eq('updated_at', updatedAt)
      .select('id')
      .maybeSingle(),
  );
}

export async function loadSetting(
  key: string,
  signal?: AbortSignal,
  limitMs?: number,
): Promise<unknown> {
  if (!supabaseConfigured) return null;
  const query = supabase.from('app_settings').select('value').eq('key', key);
  const { data, error } = await readPage(signal, limitMs, async (page) =>
    (page ? query.abortSignal(page) : query).maybeSingle(),
  );
  if (error) {
    throw error;
  }
  return data?.value ?? null;
}

export async function updateSetting(key: string, value: number, expected: number, userId: string) {
  confirmed(
    await supabase
      .from('app_settings')
      .update({ value, updated_by: userId })
      .eq('key', key)
      .eq('value', expected)
      .select('key')
      .maybeSingle(),
  );
}

export async function logAction(
  action: AuditAction,
  entityType: 'system' | 'fleet' | 'user' | 'faction',
  entityId: string,
  entityName: string,
  details?: Record<string, unknown>,
): Promise<void> {
  if (!supabaseConfigured) return;
  const userId = await getAuthenticatedUserId();
  if (!userId) return;
  const { error } = await supabase.from('audit_logs').insert({
    user_id: userId,
    action,
    entity_type: entityType,
    entity_id: entityId,
    entity_name: entityName,
    details: action === 'email_changed' ? null : (details ?? null),
  });
  if (error) logger.error('Failed to log audit action:', error);
}

export async function logOwnAction(
  action: SelfServiceAuditAction,
  details?: Record<string, unknown>,
): Promise<void> {
  if (!supabaseConfigured) return;
  const { error } = await supabase.rpc('log_own_action', {
    p_action: action,
    p_details: action === 'email_changed' ? null : (details ?? null),
  });
  if (error) logger.error('Failed to log audit action:', error);
}

function mapAuditLogRow(row: Record<string, unknown>): AuditLogEntry {
  return {
    id: Number(row.id),
    user_id: row.user_id as string,
    action: row.action as AuditAction,
    entity_type: row.entity_type as 'system' | 'fleet' | 'user' | 'faction',
    entity_id: row.entity_id as string,
    entity_name: row.entity_name as string,
    details: row.details as Record<string, unknown> | null,
    created_at: row.created_at as string,
    display_name: (row.display_name as string | null) ?? undefined,
  };
}

export async function fetchAuditLogPage(
  limit = 40,
  offset = 0,
  query = '',
  since: string | null = null,
  action: string | null = null,
  isBossman = false,
): Promise<AuditLogEntry[]> {
  if (!supabaseConfigured) return [];
  const normalizedQuery = query.trim();
  const args = {
    p_limit: limit,
    p_offset: offset,
    p_query: normalizedQuery.length > 0 ? normalizedQuery : null,
    p_since: since ?? null,
    p_action: action ?? null,
  };
  // Older servers return private details even to admins. Exclude the column
  // on the server until the redacting RPC is available.
  const result = await supabase.rpc('fetch_safe_audit_logs_page', args);
  const { data, error } =
    result.error?.code === 'PGRST202'
      ? await supabase
          .rpc('fetch_audit_logs_page', args)
          .select('id,user_id,action,entity_type,entity_id,entity_name,created_at,display_name')
      : result;
  if (error) {
    logger.error('Failed to fetch audit log page:', error);
    return [];
  }

  const rows = (data || []) as Record<string, unknown>[];
  return rows.map((row) =>
    mapAuditLogRow({
      ...row,
      details: row.action === 'email_changed' && !isBossman ? null : (row.details ?? null),
    }),
  );
}

export async function fetchAuditLogTotal(
  query = '',
  since: string | null = null,
  action: string | null = null,
): Promise<number> {
  if (!supabaseConfigured) return 0;
  const normalizedQuery = query.trim();
  const { data, error } = await supabase.rpc('fetch_audit_logs_total', {
    p_query: normalizedQuery.length > 0 ? normalizedQuery : null,
    p_since: since ?? null,
    p_action: action ?? null,
  });

  if (error) {
    logger.error('Failed to fetch audit log total:', error);
    return 0;
  }

  const raw = Array.isArray(data) ? data[0] : data;
  const candidate =
    raw && typeof raw === 'object' ? Object.values(raw as Record<string, unknown>)[0] : raw;
  const total = Number(candidate ?? 0);
  return Number.isFinite(total) ? total : 0;
}

function mapUserManagementRow(row: Record<string, unknown>): UserManagementProfile {
  return {
    id: row.id as string,
    display_name: row.display_name as string,
    email: (row.email as string | null) ?? null,
    role: row.role as UserManagementProfile['role'],
    galaxy_map_requested: Boolean(row.galaxy_map_requested),
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
    can_manage: Boolean(row.can_manage),
  };
}

export async function fetchUserManagementProfiles(): Promise<UserManagementProfile[]> {
  if (!supabaseConfigured) return [];
  const { data, error } = await supabase.rpc('fetch_user_management_profiles');

  if (error) {
    logger.error('Failed to fetch user management profiles:', error);
    return [];
  }

  const rows = (data || []) as Record<string, unknown>[];
  return rows.map(mapUserManagementRow);
}

export async function updateDisplayName(
  userId: string,
  displayName: string,
): Promise<{ error: string | null }> {
  if (!supabaseConfigured) return { error: 'Supabase not configured' };
  const { error } = await supabase
    .from('profiles')
    .update({ display_name: displayName })
    .eq('id', userId);

  if (error) return { error: error.message };
  return { error: null };
}

export async function deleteAccount(): Promise<{ error: string | null }> {
  if (!supabaseConfigured) return { error: 'Supabase not configured' };
  try {
    const { error } = await supabase.functions.invoke('delete-account', {
      method: 'POST',
    });
    if (error) {
      return { error: error.message || 'Delete failed' };
    }
    return { error: null };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Failed to delete account',
    };
  }
}

const RESET_EMAIL_FAILED = "We couldn't send the reset email. Check your connection and try again.";

export async function sendPasswordResetEmail(userId: string): Promise<{ error: string | null }> {
  if (!supabaseConfigured) return { error: 'Supabase not configured' };
  const { error } = await supabase.functions.invoke('send-password-reset', { body: { userId } });
  if (!error) return { error: null };
  if (error instanceof FunctionsHttpError) {
    const body = await error.context.json().catch(() => null);
    if (typeof body?.error === 'string') return { error: body.error };
  }
  return { error: RESET_EMAIL_FAILED };
}

export async function updateUserRole(
  userId: string,
  role: 'user' | 'galaxy_user' | 'admin' | 'bossman',
): Promise<{ error: string | null }> {
  if (!supabaseConfigured) return { error: 'Supabase not configured' };
  const { error } = await supabase.rpc('set_user_role', {
    p_user_id: userId,
    p_role: role,
  });

  if (error) return { error: error.message };
  return { error: null };
}

interface DbFaction {
  id: string;
  label: string;
  marker_color: string;
  bar_color: string;
  sort_order: number;
  is_builtin: boolean;
  /** Missing until the database has the update that adds it. */
  icon?: string | null;
}

function dbToFactionConfig(row: DbFaction): FactionConfig {
  return {
    id: row.id,
    label: row.label,
    markerColor: row.marker_color,
    barColor: row.bar_color,
    sortOrder: row.sort_order,
    isBuiltin: row.is_builtin,
    icon: row.icon,
  };
}

/** The database has no place for icons yet, so nothing of what was sent has been stored. */
export class IconsNotStoredError extends Error {}

function factionError(error: { code?: string; message: string }) {
  // Said by the API for a column it writes, and by the database for one it compares.
  const missing = error.code === 'PGRST204' || error.code === '42703';
  return missing && /\bicon\b/.test(error.message) ? new IconsNotStoredError(error.message) : error;
}

export async function loadFactions(
  signal?: AbortSignal,
  limitMs?: number,
): Promise<FactionConfig[]> {
  if (!supabaseConfigured) return [];
  const factions = (await loadAll<DbFaction>('custom_factions', { signal, limitMs })).map(
    dbToFactionConfig,
  );
  return factions.sort((a, b) => a.sortOrder - b.sortOrder);
}

/** Adds a faction. One with the same ID stays as it is, and then this resolves to true. */
export async function upsertFaction(faction: FactionConfig, userId: string): Promise<boolean> {
  if (!supabaseConfigured) return false;
  const query = supabase.from('custom_factions').upsert(
    {
      id: faction.id,
      label: faction.label,
      marker_color: faction.markerColor,
      bar_color: faction.barColor,
      sort_order: faction.sortOrder,
      is_builtin: faction.isBuiltin,
      created_by: userId,
      // Only when there is one, so that a faction without can be stored in an older database.
      ...(faction.icon ? { icon: faction.icon } : {}),
    },
    { onConflict: 'id', ignoreDuplicates: true },
  );
  const { data, error } = await query.select('id');
  if (error) {
    logger.error('Failed to upsert faction:', error);
    throw factionError(error);
  }
  return data.length === 0;
}

type FactionFields = Partial<
  Pick<FactionConfig, 'label' | 'markerColor' | 'barColor' | 'icon' | 'sortOrder'>
>;

const factionColumns = ({ label, markerColor, barColor, icon, sortOrder }: FactionFields) =>
  Object.entries({
    label,
    marker_color: markerColor,
    bar_color: barColor,
    icon,
    sort_order: sortOrder,
  }).filter((column): column is [string, string | number | null] => column[1] !== undefined);

/**
 * Writes only the given fields, and only while they still hold what is `expected`. Resolves to
 * false when the faction is gone or someone else has changed them.
 */
export async function updateFactionInDb(
  id: string,
  updates: FactionFields,
  expected: FactionFields,
): Promise<boolean> {
  if (!supabaseConfigured) return true;
  let query = supabase
    .from('custom_factions')
    .update(Object.fromEntries(factionColumns(updates)))
    .eq('id', id);
  for (const [column, value] of factionColumns(expected)) {
    query = value === null ? query.is(column, null) : query.eq(column, value);
  }
  const { data, error } = await query.select('id').maybeSingle();
  if (error) {
    logger.error('Failed to update faction:', error);
    throw factionError(error);
  }
  return Boolean(data);
}

export async function deleteFactionFromDb(id: string) {
  const { data, error } = await supabase.rpc('delete_faction_and_reassign', { p_id: id });
  if (error) throw error;
  const rows = data as { systems: DbSystem[]; fleets: DbFleet[] };
  return { systems: rows.systems.map(dbToSystem), fleets: rows.fleets.map(dbToFleet) };
}

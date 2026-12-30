import * as THREE from 'three';
import type { Editing, Fleet, FleetDraft, Planet, PlanetDraft, Spot, StarSystem } from '@/types';
import { DEFAULT_PLANET_APPEARANCE, PLANET_PRESETS, planetSurface } from '@/config/planetPresets';
import { shipCatalog } from '@/data/shipCatalog';
import { useFactionStore } from '@/store/factionStore';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { largestShare, normalizeFactionControl, sharesOf } from '@/utils/factionControl';
import { addCatalogShip, shipTotal } from '@/utils/fleetComposition';
import { getSolePlanet } from '@/utils/places';
import { landing, middleSpot } from '../scene/mapView';
import { choose, clearSelection, isCustom, markerIdOf, type Resolved } from './selection';
import { count, listOf } from './text';

/*
 * Everything someone can do on the map, once, for both looks. Changes to planets, fleets and the
 * year are kept by the data store until Save. Factions are the exception: they are shared at once.
 */

const data = () => useGalaxyDataStore.getState();
const ui = () => useGalaxyUIStore.getState();
const vector = ({ x, z }: { x: number; z: number }) => new THREE.Vector3(x, 0, z);
const newId = (kind: string) => `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

/* ── Moving ──────────────────────────────────────────────── */

type MarkerKind = 'system' | 'fleet';

const marked = (kind: MarkerKind, id: string) =>
  (kind === 'system' ? data().systems : data().fleets).find((item) => item.id === id);

/** The map is flat, but older rows have a height. Moving something leaves that alone. */
const movedTo = (item: StarSystem | Fleet, { x, z }: Spot) =>
  new THREE.Vector3(x, item.position.y, z);

/** Shows a held marker under the pointer without counting it as a change yet. */
export function previewMarkerMove(kind: MarkerKind, id: string, spot: Spot) {
  const item = marked(kind, id);
  if (!item) return;
  if (kind === 'system') data().previewCustomSystemPosition(id, movedTo(item, spot));
  else data().previewCustomFleetPosition(id, movedTo(item, spot));
}

/**
 * Sets a marker down. `from` is where it stood when the move began, which shows whether someone
 * else moved it in the meantime. False when it is no longer there to move.
 */
export function commitMarkerMove(kind: MarkerKind, id: string, spot: Spot, from: Spot) {
  const item = marked(kind, id);
  if (!item) return false;
  if (kind === 'system') data().updateCustomSystemPosition(id, movedTo(item, spot), from);
  else data().updateCustomFleetPosition(id, movedTo(item, spot), from);
  return true;
}

/** Lets go of a held marker, which goes back to wherever it really is by now. */
export const cancelMarkerMove = (kind: MarkerKind, id: string) =>
  data().cancelPositionPreview(kind, id);

/* ── Making something new ────────────────────────────────── */

export const newPlanetDraft = (): PlanetDraft => ({
  name: '',
  faction: 'neutral',
  type: PLANET_PRESETS[0].planetType,
  color: null,
  appearance: { ...DEFAULT_PLANET_APPEARANCE, seed: Math.floor(Math.random() * 100000) },
});

export const newFleetDraft = (): FleetDraft => ({
  name: '',
  faction: 'galactic_republic',
  commander: '',
  modelType: shipCatalog[0].modelType,
  composition: addCatalogShip([], shipCatalog[0], 10),
});

export const canPlace = (draft: PlanetDraft | FleetDraft) =>
  draft.name.trim() !== '' && (!('composition' in draft) || shipTotal(draft.composition, 0) > 0);

/** Placing happens on the galaxy map, so starting from a close-up goes back up there first. */
export function startPlacing(
  placement: NonNullable<ReturnType<typeof ui>['placement']>,
  spot: Spot | null = null,
) {
  if (placement.kind !== 'move') clearSelection();
  landing.point = spot;
  ui().setPlacement(placement);
}

export const cancelPlacing = () => ui().setPlacement(null);

export function startMoving(resolved: Resolved) {
  const target = resolved.kind === 'fleet' ? 'fleet' : 'system';
  const id = markerIdOf(resolved);
  const item = marked(target, id);
  if (!item) return;
  const { x, z } = item.position;
  startPlacing({
    kind: 'move',
    target,
    id,
    name: resolved.kind === 'fleet' ? resolved.fleet.name : placeName(resolved.system),
    from: { x, z },
  });
}

async function addPlanet(draft: PlanetDraft, spot: Spot): Promise<boolean> {
  const id = newId('custom');
  const name = draft.name.trim();
  const system: StarSystem = {
    id,
    name,
    position: vector(spot),
    faction: draft.faction,
    starType: 'white',
    importance: 'minor',
    description: '',
    region: 'unknown_regions',
    isCustom: true,
    customColor: draft.color ?? undefined,
    planets: [
      {
        id: `${id}-prime`,
        systemId: id,
        name,
        type: draft.type,
        position: new THREE.Vector3(),
        radius: 1,
        faction: draft.faction,
        description: '',
        appearance: draft.appearance,
      },
    ],
  };
  await data().addCustomSystem(system);
  const added = data().systems.some((s) => s.id === id);
  if (added) choose({ kind: 'system', id }, false);
  return added;
}

async function addFleet(draft: FleetDraft, spot: Spot): Promise<boolean> {
  const id = newId('custom-fleet');
  const fleet: Fleet = {
    id,
    name: draft.name.trim(),
    faction: draft.faction,
    commander: draft.commander.trim() || undefined,
    modelType: draft.modelType,
    composition: draft.composition,
    shipCount: shipTotal(draft.composition, 0),
    position: vector(spot),
    isCustom: true,
  };
  await data().addCustomFleet(fleet);
  const added = data().fleets.some((f) => f.id === id);
  if (added) choose({ kind: 'fleet', id }, false);
  return added;
}

/** Sets down whatever is being placed, where it stands now, and selects it. */
export async function setDown() {
  const { placement } = ui();
  if (!placement) return;
  const spot = landing.point ?? middleSpot();
  ui().setPlacement(null);
  if (placement.kind === 'move') {
    commitMarkerMove(placement.target, placement.id, spot, placement.from);
    return;
  }
  const added =
    placement.kind === 'planet'
      ? await addPlanet(placement.draft, spot)
      : await addFleet(placement.draft, spot);
  // When it is refused, the store says why and the draft goes back to being placed.
  if (!added) ui().setPlacement(placement);
}

/* ── The full builders ───────────────────────────────────── */

const draftOfPlanet = (planet: Planet): PlanetDraft => ({
  name: planet.name,
  faction: planet.faction,
  type: planet.type,
  color: null,
  appearance: { ...planetSurface(planet) },
});

const draftOfFleet = (fleet: Fleet): FleetDraft => ({
  name: fleet.name,
  faction: fleet.faction,
  commander: fleet.commander ?? '',
  modelType: fleet.modelType,
  composition: fleet.composition ?? [],
});

export function designPlanet(planet: Planet) {
  const start = draftOfPlanet(planet);
  ui().setBuilder({
    kind: 'planet',
    editing: { systemId: planet.systemId, planetId: planet.id, start },
    draft: start,
  });
}

export function outfitFleet(fleet: Fleet) {
  const start = draftOfFleet(fleet);
  ui().setBuilder({ kind: 'fleet', editing: { fleetId: fleet.id, start }, draft: start });
}

type SharedMap = Pick<ReturnType<typeof data>, 'systems' | 'fleets'>;

/** What a builder was opened for, as it is on the map now. */
export const planetNow = (
  { systemId, planetId }: { systemId: string; planetId: string },
  { systems }: Pick<SharedMap, 'systems'> = data(),
) => systems.find((s) => s.id === systemId)?.planets.find((p) => p.id === planetId);

export const fleetNow = (
  { fleetId }: { fleetId: string },
  { fleets }: Pick<SharedMap, 'fleets'> = data(),
) => fleets.find((f) => f.id === fleetId);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const trimmed = (value: unknown) => (typeof value === 'string' ? value.trim() : value);

/**
 * Compares a draft with what it was copied from and with the map as it is now. `mine` is what was
 * changed in the builder and is not on the map yet, `theirs` what someone else changed since.
 */
function compareParts<T extends object>(draft: T, start: T, live: T) {
  const parts = Object.keys(live) as Array<keyof T>;
  const differs = (a: T, b: T) => (key: keyof T) => !same(trimmed(a[key]), trimmed(b[key]));
  return {
    mine: parts.filter(differs(draft, start)).filter(differs(draft, live)),
    theirs: parts.filter((key) => !same(start[key], live[key])),
  };
}

/** Takes over what someone else changed, except where it was changed in the builder too. */
function follow<T extends object, E extends { start: T }>(draft: T, editing: E, live: T) {
  const { start } = editing;
  const { mine, theirs } = compareParts(draft, start, live);
  const parts = theirs.filter((key) => !mine.includes(key));
  if (!parts.length) return null;
  const news = Object.fromEntries(parts.map((key) => [key, live[key]]));
  return { draft: { ...draft, ...news }, editing: { ...editing, start: { ...start, ...news } } };
}

/** While a builder is open, whatever was not changed in it follows the shared map. */
export function followMap() {
  const { builder, setBuilder } = ui();
  if (!builder?.editing) return;
  if (builder.kind === 'planet') {
    const planet = planetNow(builder.editing);
    const next = planet && follow(builder.draft, builder.editing, draftOfPlanet(planet));
    if (next) setBuilder({ kind: 'planet', ...next });
  } else {
    const fleet = fleetNow(builder.editing);
    const next = fleet && follow(builder.draft, builder.editing, draftOfFleet(fleet));
    if (next) setBuilder({ kind: 'fleet', ...next });
  }
}

/** Opens the full builder on whatever is being placed. Cancelling comes back to placing it. */
export function buildPlaced() {
  const { placement, setBuilder } = ui();
  if (placement && placement.kind !== 'move') setBuilder(placement);
}

/** Leaves the builder. A design that was worked on is not thrown away without asking. */
export function closeBuilder(changed: boolean) {
  const { setBuilder, setQuestion } = ui();
  const close = () => setBuilder(null);
  if (!changed) return close();
  setQuestion({
    title: 'Throw this design away?',
    body: 'What you changed in the builder is not kept.',
    confirm: 'Throw away',
    onConfirm: close,
  });
}

/** Closes the builder with its result: onto the map if it is new, into the map if it exists. */
export function finishBuilder() {
  const { builder, setBuilder } = ui();
  if (!builder) return;
  // If someone else deleted it, the builder says so and stays open with the design.
  if (builder.kind === 'planet') {
    if (!builder.editing) {
      setBuilder(null);
      startPlacing({ kind: 'planet', draft: builder.draft }, landing.point);
      return;
    }
    const planet = planetNow(builder.editing);
    if (planet) applyDesign(planet, builder.draft, builder.editing);
  } else {
    if (!builder.editing) {
      setBuilder(null);
      startPlacing({ kind: 'fleet', draft: builder.draft }, landing.point);
      return;
    }
    const fleet = fleetNow(builder.editing);
    if (fleet) applyFit(fleet, builder.draft, builder.editing);
  }
}

/*
 * Only what was changed in the builder goes to the map. What someone else changed as well becomes
 * a conflict to settle before saving.
 */

function applyDesign(
  planet: Planet,
  draft: PlanetDraft,
  { start, contested = [] }: Editing<PlanetDraft>,
) {
  ui().setBuilder(null);
  const { mine, theirs } = compareParts(draft, start, draftOfPlanet(planet));
  if (!mine.includes('appearance')) return;
  const clash = theirs.includes('appearance') || contested.includes('appearance');
  data().updatePlanetStats(planet.systemId, planet.id, { appearance: draft.appearance }, clash);
}

function applyFit(fleet: Fleet, draft: FleetDraft, { start, contested = [] }: Editing<FleetDraft>) {
  ui().setBuilder(null);
  const { mine, theirs } = compareParts(draft, start, draftOfFleet(fleet));
  if (!mine.length) return;
  const next = {
    ...draft,
    name: draft.name.trim(),
    commander: draft.commander.trim() || undefined,
  };
  const clash = mine.some((key) => theirs.includes(key) || contested.includes(key));
  data().updateFleetStats(fleet.id, Object.fromEntries(mine.map((key) => [key, next[key]])), clash);
}

/* ── Editing ─────────────────────────────────────────────── */

/**
 * Shares a planet out again after one share changed. Nobody drops off by sliding: the change stops
 * where the others still have a little. The planet goes to whoever now holds the most.
 */
export function setControl(planet: Planet, faction: string, value: number) {
  const current = Object.fromEntries(sharesOf(planet));
  const holders = new Set([...Object.keys(current), faction]).size;
  shareOut(planet, current, faction, Math.min(value, largestShare(holders)));
}

/** Takes one faction off a planet. Its share goes to the others. */
export function removeControl(planet: Planet, faction: string) {
  const current = Object.fromEntries(sharesOf(planet));
  if (Object.keys(current).some((id) => id !== faction)) shareOut(planet, current, faction, 0);
}

function shareOut(
  planet: Planet,
  current: Record<string, number>,
  editedFaction: string,
  editedValue: number,
) {
  const next = normalizeFactionControl({
    current,
    editedFaction,
    editedValue,
    factionOrder: useFactionStore.getState().getFactionIds(),
  });
  const shares = Object.entries(next).filter((e): e is [string, number] => Boolean(e[1]));
  const factionControl = Object.fromEntries(shares);
  // On a tie the planet stays with whoever has it.
  let faction = planet.faction;
  for (const [id, share] of shares) {
    if (share > (factionControl[faction] ?? 0)) faction = id;
  }
  data().updatePlanetStats(planet.systemId, planet.id, { factionControl, faction });
}

export function setMarkerSize(resolved: Resolved, size: number) {
  if (resolved.kind === 'fleet') data().updateFleetMarkerSize(resolved.fleet.id, size);
  else data().updateCustomSystemMarkerSize(resolved.system.id, size);
}

/** Whether a system is the same place as its one planet, or has nothing in it. */
const isOnePlace = (system: StarSystem) =>
  system.planets.length === 0 || getSolePlanet(system) !== null;

const systemName = ({ name }: StarSystem) => (/\bsystem$/i.test(name) ? name : `${name} system`);

/** What a marker stands for: a planet, or a whole system by that name. */
const placeName = (system: StarSystem) =>
  getSolePlanet(system) ? system.name : systemName(system);

/** Says when deleting takes the whole system along. Null for a single planet or a fleet. */
export const wholeSystem = (resolved: Resolved) =>
  resolved.kind === 'fleet' || getSolePlanet(resolved.system) ? null : systemName(resolved.system);

/** Moving one planet of several moves the system they share, so that is what the button says. */
export const moveLabel = (resolved: Resolved) =>
  resolved.kind === 'planet' && wholeSystem(resolved) ? 'Move the system' : 'Move';

function deleted(name: string) {
  clearSelection();
  // Nothing is shared before Save, so this can be undone.
  ui().notify(`${name} deleted`, true);
}

export function remove(resolved: Resolved) {
  if (!isCustom(resolved)) return;
  if (resolved.kind === 'fleet') {
    void data().removeCustomFleet(resolved.fleet.id);
    deleted(resolved.fleet.name);
    return;
  }
  // A menu can have been open for a while, so this goes by the system as it is now.
  const system = data().systems.find((s) => s.id === resolved.system.id);
  if (!system) return;
  if (isOnePlace(system)) removeSystem(system);
  else askToDeleteSystem(system);
}

function removeSystem(system: StarSystem) {
  void data().removeCustomSystem(system.id);
  deleted(placeName(system));
}

const planetList = ({ planets }: StarSystem) => listOf(planets.map((p) => p.name));

/** Several planets go at once, so each of them is named first. */
function askToDeleteSystem(system: StarSystem) {
  ui().setQuestion({
    title: `Delete the whole ${systemName(system)}?`,
    body: `${count(system.planets.length, 'planet')} would go with it: ${planetList(system)}.`,
    confirm: 'Delete the system',
    onConfirm: () => {
      const now = data().systems.find((s) => s.id === system.id);
      if (!now) return;
      // Someone else can add or rename a planet while the question is open.
      if (planetList(now) === planetList(system)) removeSystem(now);
      else askToDeleteSystem(now);
    },
  });
}

/** Undoes the last change and brings back what it was about, where possible. */
export function undo() {
  if (!data().canUndo || data().isWriting) return;
  data().undo();
  ui().dismissToast();
}

export function askToDiscard() {
  const { pendingChanges } = data();
  ui().setQuestion({
    title: `Discard ${count(pendingChanges.length, 'change')}?`,
    body: 'The map goes back to the shared version. This cannot be undone.',
    confirm: 'Discard',
    onConfirm: () => void data().discardAllChanges(),
  });
}

/** Leaving the account with unsaved work asks first. */
export function askToSignOut(signOut: () => Promise<unknown>) {
  const { pendingChanges, hasPendingChanges } = data();
  if (!hasPendingChanges) return void signOut();
  ui().setQuestion({
    title: 'Sign out without saving?',
    body: `${count(pendingChanges.length, 'change')} on the map would be lost.`,
    confirm: 'Discard and sign out',
    onConfirm: () => void data().discardAllChanges().then(signOut),
  });
}

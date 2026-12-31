import * as THREE from 'three';
import type {
  Deletion,
  Editing,
  Fleet,
  FleetDraft,
  MapLook,
  NewKind,
  OpenBuilder,
  PendingChange,
  Placement,
  Planet,
  PlanetDraft,
  Spot,
  StarSystem,
} from '@/types';
import { DEFAULT_PLANET_APPEARANCE, PLANET_PRESETS, planetSurface } from '@/config/planetPresets';
import { shipCatalog } from '@/data/shipCatalog';
import { useFactionStore } from '@/store/factionStore';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { handOverLater, whyLocked, type Target } from '@/store/mapLocks';
import { addCatalogShip, fitting, shipTotal, shipTotalAfter } from '@/utils/fleetComposition';
import { getSolePlanet } from '@/utils/places';
import { landing, middleSpot } from '../scene/mapView';
import { knowsNewLooks, knowsWayBack, LOOKS_ARE_UNDER } from './look';
import {
  backToMap,
  choose,
  clearSelection,
  isCustom,
  markerIdOf,
  type Resolved,
} from './selection';
import { count, listOf } from './text';

/*
 * Everything someone can do on the map, once, for all looks. Changes to planets, fleets and the
 * year are kept by the data store until Save. Factions are the exception: they are shared at once.
 */

const data = () => useGalaxyDataStore.getState();
const ui = () => useGalaxyUIStore.getState();
const vector = ({ x, z }: { x: number; z: number }) => new THREE.Vector3(x, 0, z);
const newId = (kind: string) => `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

/** The change that is being saved, or whose outcome is not known, and so locks this. */
export const lockOf = (
  { kind, id }: Target,
  { pendingChanges }: { pendingChanges: PendingChange[] } = data(),
) => pendingChanges.find((c) => c.lock && c.kind === kind && c.id === id);

/** Says why something that takes more than one step cannot begin now. The store refuses the rest. */
function isRefused(target: Target) {
  const locked = lockOf(target);
  if (locked) ui().notify(whyLocked(locked));
  return Boolean(locked);
}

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

type NewThing = Exclude<Placement, { kind: 'move' }>;

/** Whether there is anything in a draft that someone would miss. */
export function isWorkedOn(thing: NewThing) {
  if (thing.kind === 'fleet') return !same(thing.draft, newFleetDraft());
  const blank = newPlanetDraft();
  const { seed } = thing.draft.appearance;
  return !same(thing.draft, { ...blank, appearance: { ...blank.appearance, seed } });
}

function keep(thing: NewThing) {
  const { setDrafts } = ui();
  if (thing.kind === 'planet') setDrafts({ kind: 'planet', planet: thing.draft });
  else setDrafts({ kind: 'fleet', fleet: thing.draft });
}

/** The planet or fleet that was being made, if any, and otherwise an empty one. */
export function newThing(kind: NewKind): NewThing {
  const { placement, drafts } = ui();
  if (placement && placement.kind !== 'move' && placement.kind === kind) return placement;
  return kind === 'planet'
    ? { kind, draft: drafts.planet ?? newPlanetDraft() }
    : { kind, draft: drafts.fleet ?? newFleetDraft() };
}

const labelOf = ({ kind, draft }: NewThing) => draft.name.trim() || `Your ${kind}`;

const keptNote = (thing: NewThing) =>
  `${labelOf(thing)} is kept for when you add a ${thing.kind} again`;

function mentionKept(thing: NewThing) {
  if (isWorkedOn(thing)) ui().notify(keptNote(thing));
}

/** Empties a draft, wherever it is being worked on. */
export function askToStartOver(thing: NewThing) {
  ui().setQuestion({
    title: 'Throw this design away?',
    body: `You start again with an empty ${thing.kind}.`,
    confirm: 'Throw away',
    onConfirm: () => {
      const { placement, setPlacement } = ui();
      const empty: NewThing =
        thing.kind === 'planet'
          ? { kind: 'planet', draft: newPlanetDraft() }
          : { kind: 'fleet', draft: newFleetDraft() };
      keep(empty);
      if (placement?.kind === thing.kind) setPlacement(empty);
    },
  });
}

/** Everything that is half made and would be lost with this page, by name. */
export function unfinishedWork(): string[] {
  const { placement, builder, drafts, factionForms } = ui();
  const things: NewThing[] = [];
  for (const kind of ['planet', 'fleet'] as const) {
    if (drafts[kind] || placement?.kind === kind) things.push(newThing(kind));
  }
  const names = things.filter(isWorkedOn).map(labelOf);
  if (builder?.editing) {
    if (!same(builder.editing.start, builder.draft)) names.push(builder.editing.start.name);
  } else if (builder && isWorkedOn(builder)) names.push(labelOf(builder));
  const { getFactionById } = useFactionStore.getState();
  for (const [id, { edits }] of Object.entries(factionForms.edited)) {
    const faction = getFactionById(id);
    if (faction || id === NEW_FACTION_ID) {
      names.push(edits.label?.trim() || faction?.label || 'Your faction');
    }
  }
  return [...new Set(names)];
}

/** The form of a faction that does not exist yet. */
export const NEW_FACTION_ID = 'new';

/** Placing happens on the galaxy map, so starting from a close-up goes back up there first. */
export function startPlacing(placement: Placement, spot: Spot | null = null) {
  // Whatever was being placed until now can be taken up again.
  const before = ui().placement;
  if (before && before.kind !== 'move') keep(before);
  // Where it goes is chosen on the map, also for what is open up close.
  if (placement.kind === 'move') backToMap();
  else clearSelection();
  landing.point = spot;
  ui().setPlacement(placement);
  // By now a message that something is kept has done its work, and on a phone it covers the name.
  if (!ui().toast?.undo) ui().dismissToast();
}

/** Stops placing. What was being placed is kept, and said to be unless it stays in sight. */
export function cancelPlacing({ inSight = false } = {}) {
  const { placement, setPlacement } = ui();
  setPlacement(null);
  if (!placement || placement.kind === 'move') return;
  keep(placement);
  if (!inSight) mentionKept(placement);
}

export const targetOf = (resolved: Resolved): { kind: MarkerKind; id: string } => ({
  kind: resolved.kind === 'fleet' ? 'fleet' : 'system',
  id: markerIdOf(resolved),
});

export function startMoving(resolved: Resolved) {
  const { kind: target, id } = targetOf(resolved);
  const item = marked(target, id);
  if (!item || isRefused({ kind: target, id })) return;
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
  // Someone moving it can still set it down once it is saved.
  if (placement.kind === 'move' && isRefused({ kind: placement.target, id: placement.id })) return;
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
  else ui().setDrafts(placement.kind === 'planet' ? { planet: null } : { fleet: null });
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
  const editing = { fleetId: fleet.id, start, total: fleet.shipCount };
  ui().setBuilder({ kind: 'fleet', editing, draft: start });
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
const plain = (part: unknown) => (typeof part === 'string' ? part.trim() : part);

/** A fleet in the builder, with its list of ships and their total as one part. */
const fit = (draft: FleetDraft, total: number) => ({
  ...draft,
  composition: [fitting(draft.composition), total],
});

/** Which parts of a fleet were changed in the builder, and which on the map since it was opened. */
const compareFit = (
  draft: FleetDraft,
  { start, total }: { start: FleetDraft; total: number },
  live: Fleet,
) =>
  compareParts(
    fit(draft, shipTotalAfter(total, start.composition, draft.composition)),
    fit(start, total),
    fit(draftOfFleet(live), live.shipCount),
  );

/**
 * Compares a draft with what it was copied from and with the map as it is now. `mine` is what was
 * changed in the builder and is not on the map yet, `theirs` what someone else changed since.
 */
function compareParts<T extends object>(draft: T, start: T, live: T) {
  const parts = Object.keys(live) as Array<keyof T>;
  const differs = (a: T, b: T) => (key: keyof T) => !same(plain(a[key]), plain(b[key]));
  return {
    mine: parts.filter(differs(draft, start)).filter(differs(draft, live)),
    theirs: parts.filter(differs(start, live)),
  };
}

/** Takes over what someone else changed, except where it was changed in the builder too. */
function follow<T extends object, E extends { start: T }>(
  draft: T,
  editing: E,
  live: T,
  { mine, theirs }: { mine: Array<keyof T>; theirs: Array<keyof T> },
) {
  const parts = theirs.filter((key) => !mine.includes(key));
  if (!parts.length) return null;
  const news = Object.fromEntries(parts.map((key) => [key, live[key]]));
  const start = { ...editing.start, ...news };
  return { parts, draft: { ...draft, ...news }, editing: { ...editing, start } };
}

/** The design that was finished while its planet or fleet was being saved, as it is by now. */
let finished: OpenBuilder | null = null;

/** While a builder is open, whatever was not changed in it follows the shared map. */
export function followMap() {
  const { builder } = ui();
  if (!builder?.editing) return;
  const setBuilder = (next: OpenBuilder) => {
    if (finished === builder) finished = next;
    ui().setBuilder(next);
  };
  if (builder.kind === 'planet') {
    const planet = planetNow(builder.editing);
    if (!planet) return;
    const { draft, editing } = builder;
    const live = draftOfPlanet(planet);
    const next = follow(draft, editing, live, compareParts(draft, editing.start, live));
    if (next) setBuilder({ kind: 'planet', draft: next.draft, editing: next.editing });
  } else {
    const fleet = fleetNow(builder.editing);
    if (!fleet) return;
    const { draft, editing } = builder;
    const next = follow(draft, editing, draftOfFleet(fleet), compareFit(draft, editing, fleet));
    if (!next) return;
    const total = next.parts.includes('composition') ? fleet.shipCount : editing.total;
    setBuilder({ kind: 'fleet', draft: next.draft, editing: { ...next.editing, total } });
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

/** What a builder was opened for. Nothing if it makes something new. */
export function builtOn(builder: OpenBuilder): Target | undefined {
  if (!builder.editing) return;
  return builder.kind === 'planet'
    ? { kind: 'system', id: builder.editing.systemId }
    : { kind: 'fleet', id: builder.editing.fleetId };
}

/** Closes the builder with its result: onto the map if it is new, into the map if it exists. */
export function finishBuilder() {
  const { builder, setBuilder } = ui();
  if (!builder) return;
  const target = builtOn(builder);
  if (target && lockOf(target)) {
    // It stays open until then. Whoever goes on with the design finishes it anew.
    finished = builder;
    handOverLater(target, () => ui().builder === finished && finishBuilder());
    return;
  }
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
 * a conflict to settle before saving. It is measured from what the builder began with: its list of
 * ships is a whole one, which next to a newer list would seem to take back whatever is new there.
 */

function applyDesign(
  planet: Planet,
  draft: PlanetDraft,
  { start, contested = [] }: Editing<PlanetDraft>,
) {
  ui().setBuilder(null);
  const { mine, theirs } = compareParts(draft, start, draftOfPlanet(planet));
  if (!mine.includes('appearance')) return;
  const system = data().systems.find((s) => s.id === planet.systemId);
  const began = system && {
    ...system,
    planets: system.planets.map((p) =>
      p.id === planet.id ? { ...p, appearance: start.appearance } : p,
    ),
  };
  data().updatePlanetStats(
    planet.systemId,
    planet.id,
    { appearance: draft.appearance },
    contested.includes('appearance'),
    theirs.includes('appearance') ? began : undefined,
  );
}

function applyFit(
  fleet: Fleet,
  draft: FleetDraft,
  { start, total, contested = [] }: Editing<FleetDraft> & { total: number },
) {
  ui().setBuilder(null);
  const { mine, theirs } = compareFit(draft, { start, total }, fleet);
  if (!mine.length) return;
  const fields = ({ name, commander, ...rest }: FleetDraft) => ({
    ...rest,
    name: name.trim(),
    commander: commander.trim() || undefined,
  });
  const next = fields(draft);
  data().updateFleetStats(
    fleet.id,
    Object.fromEntries(mine.map((key) => [key, next[key]])),
    mine.some((key) => contested.includes(key)),
    mine.some((key) => theirs.includes(key))
      ? { ...fleet, ...fields(start), shipCount: total }
      : undefined,
  );
}

/* ── Editing ─────────────────────────────────────────────── */

/** Gives a faction this share of a planet. The others keep what is left between them. */
export const setControl = (planet: Planet, faction: string, value: number) =>
  data().updatePlanetShare(planet.systemId, planet.id, faction, value);

/** Takes one faction off a planet. Its share goes to the others. */
export const removeControl = (planet: Planet, faction: string) => setControl(planet, faction, 0);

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

function deleted(kind: MarkerKind, id: string, name: string) {
  clearSelection();
  // Nothing is shared before Save, so this can be undone.
  ui().notify(`${name} deleted`, { kind, id });
}

export function remove(resolved: Resolved) {
  if (!isCustom(resolved)) return;
  if (resolved.kind === 'fleet') {
    if (data().removeCustomFleet(resolved.fleet.id, resolved.fleet)) return;
    deleted('fleet', resolved.fleet.id, resolved.fleet.name);
    return;
  }
  // A menu can have been open for a while, so this goes by the system as it is now.
  const system = data().systems.find((s) => s.id === resolved.system.id);
  if (!system) return;
  if (isOnePlace(system)) removeSystem(system, resolved.system);
  else if (!isRefused({ kind: 'system', id: system.id })) askToDeleteSystem(system);
}

/** `seen` is what someone had before them when they chose to delete it. */
function removeSystem(system: StarSystem, seen: StarSystem) {
  if (data().removeCustomSystem(system.id, seen)) return;
  deleted('system', system.id, placeName(system));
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
      if (planetList(now) === planetList(system)) removeSystem(now, system);
      else askToDeleteSystem(now);
    },
  });
}

/** Undoes the last change and brings back what it was about, where possible. */
export function undo() {
  if (!data().canUndo) return;
  data().undo();
  ui().dismissToast();
}

/** Takes back the deletion a message is about, and nothing that was done since. */
export function undoDeletion(deletion: Deletion) {
  data().undoDeletion(deletion);
  ui().dismissToast();
}

/**
 * Changes the interface. An editor hears of half-made things that the next one does not show, and
 * whoever leaves Classic for the first time hears where to find it again.
 */
export function switchLook(look: MapLook, isAdmin: boolean) {
  const { setLook, look: before, placement, drafts, toast, notify, dismissToast } = ui();
  setLook(look);
  knowsNewLooks.set();
  const notes: string[] = [];
  if (!placement && isAdmin) {
    const kinds: NewKind[] = drafts.kind === 'planet' ? ['planet', 'fleet'] : ['fleet', 'planet'];
    const kept = kinds.map(newThing).find(isWorkedOn);
    if (kept) notes.push(keptNote(kept));
  }
  if (before === 'classic' && look !== 'classic' && !knowsWayBack.get()) {
    knowsWayBack.set();
    notes.push(`To go back to the old look, open ${LOOKS_ARE_UNDER[look]} and pick Classic`);
  }
  if (notes.length) notify(notes.join('. '));
  // Whoever is back needs no word on how to get back.
  else if (look === 'classic' && !toast?.undo) dismissToast();
}

/** Another page takes over. What is half made waits here until the map is opened again. */
export function leaveMap() {
  cancelPlacing({ inSight: true });
  const { builder } = ui();
  if (builder && !builder.editing) keep(builder);
  const start = builder?.editing?.start;
  useGalaxyUIStore.setState({
    // Changes to something that exists have no other place to wait than their builder.
    builder: start && !same(start, builder?.draft) ? builder : null,
    question: null,
    toast: null,
  });
}

/** What is not saved and would be lost with this page, in a sentence. Null when nothing is. */
export function unsaved() {
  const { pendingChanges, hasPendingChanges } = data();
  const lost = [
    ...(hasPendingChanges ? [`${count(pendingChanges.length, 'change')} on the map`] : []),
    ...unfinishedWork(),
  ];
  return lost.length ? `${listOf(lost)} would be lost.` : null;
}

/** Puts everything away that only an editor may use. The work itself is kept, out of sight. */
export function stopEditing() {
  leaveMap();
  data().showUnsaved(false);
  if (unsaved()) {
    ui().notify('You can no longer edit the map. What you did not save is kept in this tab.');
  }
}

/** Brings the work back for whoever may edit again. */
export function resumeEditing() {
  ui().dismissToast();
  data().showUnsaved(true);
}

/** The map as someone finds it who was never here. Only the look stays, as it does on a reload. */
export function forgetWork() {
  const { look } = ui();
  data().forgetChanges();
  clearSelection();
  useGalaxyUIStore.setState({ ...useGalaxyUIStore.getInitialState(), look });
  useFactionStore.setState({ failure: null, checking: [] });
}

export function askToDiscard() {
  const { pendingChanges } = data();
  // Whatever is being saved stays, even if that is over before the question is answered.
  const staying = pendingChanges.filter((c) => c.lock);
  const going = pendingChanges.length - staying.length;
  if (!going) return;
  const names = listOf(staying.map((c) => (c.kind === 'timeline' ? 'The year' : c.name)));
  const rest = staying.length
    ? ` ${names} ${staying.length === 1 ? 'stays as it is' : 'stay as they are'}, because it is not known yet whether the last save arrived.`
    : '';
  ui().setQuestion({
    title: `Discard ${count(going, 'change')}?`,
    body: `The map goes back to the shared version. This cannot be undone.${rest}`,
    confirm: 'Discard',
    onConfirm: () => data().discardAllChanges(staying),
  });
}

/** Leaving the account with unsaved work asks first. */
export function askToSignOut(signOut: () => Promise<unknown>) {
  const lost = unsaved();
  if (!lost) return void signOut();
  ui().setQuestion({
    title: 'Sign out without saving?',
    body: lost,
    confirm: 'Discard and sign out',
    onConfirm: () => {
      forgetWork();
      void signOut();
    },
  });
}

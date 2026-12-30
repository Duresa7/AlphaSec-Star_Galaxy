import * as THREE from 'three';
import type { Fleet, FleetDraft, Planet, PlanetDraft, StarSystem } from '@/types';
import { DEFAULT_PLANET_APPEARANCE, PLANET_PRESETS, planetSurface } from '@/config/planetPresets';
import { shipCatalog } from '@/data/shipCatalog';
import { useFactionStore } from '@/store/factionStore';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { normalizeFactionControl } from '@/utils/factionControl';
import { addCatalogShip, shipTotal } from '@/utils/fleetComposition';
import { landing, middleSpot } from '../scene/mapView';
import { choose, clearSelection, isCustom, markerIdOf, type Resolved } from './selection';
import { count } from './text';

/*
 * Everything someone can do on the map, once, for both looks. Changes to planets, fleets and the
 * year are kept by the data store until Save. Factions are the exception: they are shared at once.
 */

const data = () => useGalaxyDataStore.getState();
const ui = () => useGalaxyUIStore.getState();
const vector = ({ x, z }: { x: number; z: number }) => new THREE.Vector3(x, 0, z);
const newId = (kind: string) => `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

/* ── Moving ──────────────────────────────────────────────── */

type Spot = { x: number; z: number };

/** Shows a held marker under the pointer without counting it as a change yet. */
export function previewMarkerMove(kind: 'system' | 'fleet', id: string, spot: Spot) {
  if (kind === 'system') data().previewCustomSystemPosition(id, vector(spot));
  else data().previewCustomFleetPosition(id, vector(spot));
}

export function commitMarkerMove(kind: 'system' | 'fleet', id: string, spot: Spot) {
  if (kind === 'system') data().updateCustomSystemPosition(id, vector(spot));
  else data().updateCustomFleetPosition(id, vector(spot));
}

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

export const startMoving = (resolved: Resolved) =>
  startPlacing({
    kind: 'move',
    target: resolved.kind === 'fleet' ? 'fleet' : 'system',
    id: markerIdOf(resolved),
    name: resolved.kind === 'fleet' ? resolved.fleet.name : resolved.system.name,
  });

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
    commitMarkerMove(placement.target, placement.id, spot);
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

export function designPlanet(planet: Planet) {
  ui().setBuilder({
    kind: 'planet',
    editing: { systemId: planet.systemId, planetId: planet.id },
    draft: {
      name: planet.name,
      faction: planet.faction,
      type: planet.type,
      color: null,
      appearance: { ...planetSurface(planet) },
    },
  });
}

export function outfitFleet(fleet: Fleet) {
  ui().setBuilder({
    kind: 'fleet',
    editing: { fleetId: fleet.id },
    draft: {
      name: fleet.name,
      faction: fleet.faction,
      commander: fleet.commander ?? '',
      modelType: fleet.modelType,
      composition: fleet.composition ?? [],
    },
  });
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
  setBuilder(null);
  if (builder.kind === 'planet' && builder.editing) {
    const { systemId, planetId } = builder.editing;
    data().updatePlanetStats(systemId, planetId, { appearance: builder.draft.appearance });
  } else if (builder.kind === 'fleet' && builder.editing) {
    const { fleetId } = builder.editing;
    const fleet = data().fleets.find((f) => f.id === fleetId);
    if (!fleet) return;
    const { name, commander, faction, modelType, composition } = builder.draft;
    const next = {
      name: name.trim(),
      commander: commander.trim() || undefined,
      faction,
      modelType,
      // An older fleet can have a total without a ship list. Leave that total alone.
      composition: composition.length ? composition : fleet.composition && [],
    };
    // Only what changed, so the list of unsaved changes stays true.
    const patch = Object.fromEntries(
      Object.entries(next).filter(([key, value]) => fleet[key as keyof typeof next] !== value),
    );
    if (Object.keys(patch).length) data().updateFleetStats(fleetId, patch);
  } else if (builder.kind === 'planet') {
    startPlacing({ kind: 'planet', draft: builder.draft }, landing.point);
  } else {
    startPlacing({ kind: 'fleet', draft: builder.draft }, landing.point);
  }
}

/* ── Editing ─────────────────────────────────────────────── */

/** The full control split, with the planet handed to whoever now holds the most. */
export function setControl(planet: Planet, faction: string, value: number) {
  const next = normalizeFactionControl({
    current: planet.factionControl ?? { [planet.faction]: 100 },
    editedFaction: faction,
    editedValue: value,
    factionOrder: useFactionStore.getState().getFactionIds(),
  });
  const factionControl: Record<string, number> = {};
  let lead = planet.faction;
  for (const [id, share] of Object.entries(next)) {
    if (!share) continue;
    factionControl[id] = share;
    if (share > (factionControl[lead] ?? 0)) lead = id;
  }
  if (!factionControl[lead]) {
    lead = Object.entries(factionControl).sort((a, b) => b[1] - a[1])[0]?.[0] ?? planet.faction;
  }
  data().updatePlanetStats(planet.systemId, planet.id, { factionControl, faction: lead });
}

export function setMarkerSize(resolved: Resolved, size: number) {
  if (resolved.kind === 'fleet') data().updateFleetMarkerSize(resolved.fleet.id, size);
  else data().updateCustomSystemMarkerSize(resolved.system.id, size);
}

/** Nothing is shared before Save, so this happens at once and can be undone. */
export function remove(resolved: Resolved) {
  if (!isCustom(resolved)) return;
  const name = resolved.kind === 'fleet' ? resolved.fleet.name : resolved.system.name;
  if (resolved.kind === 'fleet') void data().removeCustomFleet(resolved.fleet.id);
  else void data().removeCustomSystem(resolved.system.id);
  clearSelection();
  ui().notify(`${name} deleted`, true);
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

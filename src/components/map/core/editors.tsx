import { useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { Fleet, FleetShipEntry, Planet, Refused, StarSystem } from '@/types';
import { PLANET_PRESETS, presetForPlanetType } from '@/config/planetPresets';
import { choiceOf, isMajor } from '@/config/majorPlaces';
import { CUSTOM_SHIP_CLASSES } from '@/constants/ships';
import { shipCatalog, shipName } from '@/data/shipCatalog';
import { useFactionStore } from '@/store/factionStore';
import {
  addCatalogShip,
  addOrIncrementCustomShipEntry,
  clampCustomShipQuantity,
  countShip,
  CUSTOM_SHIP_QUANTITY_MAX,
  CUSTOM_SHIP_QUANTITY_MIN,
  type ShipsChange,
} from '@/utils/fleetComposition';
import { largestShare, SMALLEST_SHARE } from '@/utils/factionControl';
import { capitalizeFirst } from '@/utils/format';
import { hasPlanetModel } from '@/utils/planetModels';
import { fleetMarkerSize, systemMarkerColor, systemMarkerSize } from '../scene/markers';
import { designPlanet, outfitFleet, removeControl, setControl, setMarkerSize } from './actions';
import { PLANET_LISTS, WORLD_LISTS, type Fact, type PlanetList } from './describe';
import { editFleet, editPlanet, presetOf } from './edits';
import { FactionIcon } from './FactionIcon';
import {
  ColorField,
  FactionSelect,
  Field,
  IconButton,
  ListField,
  Marked,
  MarkerSizeField,
  Slider,
  Switch,
  Stepper,
  TextArea,
  TextField,
  type ListChange,
} from './fields';
import { passFocus } from './focus';
import { useHolders } from './hooks';
import type { Commit } from './useDraft';
import type { Resolved } from './selection';
import { count, saysClass, splitList, unknownFaction, writtenRecord } from './text';

/* What a planet, system or fleet shows and how it is edited. Each look arranges these its own way. */

export function Facts({ facts }: { facts: Fact[] }) {
  return (
    <dl className="p-facts">
      {facts.map((f) => (
        <div key={f.label}>
          <dt>{f.label}</dt>
          <dd data-empty={f.values.length ? undefined : ''}>
            {f.values.length ? f.values.join(', ') : 'Not recorded'}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/* ── Who controls a planet ───────────────────────────────── */

export function ControlBars({ planet }: { planet: Planet }) {
  const rows = useHolders(planet);
  return (
    <div className="p-control">
      <div className="p-control-strip" aria-hidden="true">
        {rows.map(({ id, share, barColor }) => (
          <span key={id} style={{ flexGrow: share, background: barColor }} />
        ))}
      </div>
      <ul>
        {rows.map((row) => (
          <li key={row.id}>
            <FactionIcon faction={row} />
            <span>{row.label}</span>
            <b>{row.share}%</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Picks who controls a planet and says how that can change. The shares stay as they are. Someone
 * who holds less than another cannot be picked: the next change to a share would undo it.
 */
function ControllerSelect({
  planet,
  holders,
}: {
  planet: Planet;
  holders: ReturnType<typeof useHolders>;
}) {
  const factions = useFactionStore((s) => s.factions);
  const nameOfFaction = (id: string) =>
    factions.find((f) => f.id === id)?.label ?? unknownFaction(id);
  const most = Math.max(...holders.map((h) => h.share));
  const shareOf = (id: string) => holders.find((h) => h.id === id)?.share;
  const own = shareOf(planet.faction);
  const name = nameOfFaction(planet.faction);
  const ids = new Set([planet.faction, ...factions.map((f) => f.id), ...holders.map((h) => h.id)]);
  const rank = new Map(factions.map((f, i) => [f.id, i]));
  const choices = [...ids].sort(
    (a, b) => (rank.get(a) ?? factions.length) - (rank.get(b) ?? factions.length),
  );
  return (
    <>
      <Field label="Controlled by">
        {(id) => (
          <Marked faction={planet.faction}>
            <select
              id={id}
              className="p-input"
              value={planet.faction}
              onChange={(e) => editPlanet(planet, { faction: e.target.value })}
            >
              {choices.map((choice) => {
                const outranked = (shareOf(choice) ?? most) < most;
                return (
                  <option
                    key={choice}
                    value={choice}
                    disabled={outranked && choice !== planet.faction}
                  >
                    {nameOfFaction(choice)}
                    {outranked && ' (holds less)'}
                  </option>
                );
              })}
            </select>
          </Marked>
        )}
      </Field>
      {(own === undefined || own < most) && (
        <p className="p-hint">
          {own === undefined
            ? `${name} holds no share. It keeps the planet until you pick someone else.`
            : `${name} holds less than another. The next change to a share gives the planet to whoever holds the most.`}
        </p>
      )}
    </>
  );
}

export function ControlEditor({ planet }: { planet: Planet }) {
  const factions = useFactionStore((s) => s.factions);
  // Keep the row order fixed while dragging, otherwise sliders swap places under the hand.
  const present = useHolders(planet).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  const absent = factions.filter((f) => !present.some((p) => p.id === f.id));
  const alone = present.length === 1;
  return (
    <div className="p-control">
      <ControllerSelect planet={planet} holders={present} />
      {present.map(({ id, label, share, icon, barColor }) => (
        <div key={id} className="p-holder" style={{ ['--tone' as string]: barColor }}>
          <Slider
            label={
              <>
                <FactionIcon faction={{ id, icon, barColor }} />
                {label}
              </>
            }
            min={SMALLEST_SHARE}
            max={largestShare(present.length)}
            step={1}
            value={share}
            disabled={alone}
            format={(n) => `${n}%`}
            onChange={(n) => setControl(planet, id, n)}
          />
          {!alone && (
            <IconButton
              label={`Remove ${label} from this planet`}
              onClick={() => removeControl(planet, id)}
            >
              <X aria-hidden="true" />
            </IconButton>
          )}
        </div>
      ))}
      {absent.length > 0 && largestShare(present.length + 1) >= SMALLEST_SHARE && (
        <select
          className="p-input"
          aria-label="Add a faction to this planet"
          value=""
          onChange={(e) => {
            if (e.target.value) setControl(planet, e.target.value, alone ? 20 : 10);
          }}
        >
          <option value="">Add a faction…</option>
          {absent.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

/* ── Planets ─────────────────────────────────────────────── */

/** The same change to a list that is kept as one line of text. */
const inText = (change: ListChange, text?: string) => change(splitList(text)).join(', ') || null;
const inList = (change: ListChange, list: string[] = []) => {
  const next = change(list);
  return next.length ? next : null;
};

export function PlanetNameFields({ planet, system }: { planet: Planet; system: StarSystem }) {
  return (
    <>
      {system.isCustom && (
        <TextField
          label="Name"
          value={planet.name}
          maxLength={30}
          onChange={(name, contested) =>
            name ? editPlanet(planet, { name }, contested) : undefined
          }
        />
      )}
      <TextField
        label="Type"
        value={planet.customType ?? ''}
        placeholder={capitalizeFirst(planet.type.replace('_', ' '))}
        onChange={(customType, contested) =>
          editPlanet(planet, { customType: customType || null }, contested)
        }
      />
    </>
  );
}

/** What a planet has several of. Some of it is kept as one line of text. */
export function PlanetListField({ planet, list }: { planet: Planet; list: PlanetList }) {
  const [label, placeholder] = PLANET_LISTS[list];
  const items = planet[list];
  return (
    <ListField
      label={label}
      items={Array.isArray(items) ? items : splitList(items)}
      placeholder={placeholder}
      onChange={(change, contested) =>
        editPlanet(
          planet,
          (p) =>
            list === 'hyperlanes' || list === 'notable'
              ? { [list]: inList(change, p[list]) }
              : { [list]: inText(change, p[list]) },
          contested,
        )
      }
    />
  );
}

export const PlanetWorldFields = ({ planet }: { planet: Planet }) =>
  WORLD_LISTS.map((list) => <PlanetListField key={list} planet={planet} list={list} />);

export const NotablePlacesField = ({ planet }: { planet: Planet }) => (
  <PlanetListField planet={planet} list="notable" />
);

export function PlanetRecordField({ planet }: { planet: Planet }) {
  return (
    <TextArea
      label="Planetary record"
      value={writtenRecord(planet.description)}
      placeholder="What should people know about this place?"
      rows={5}
      onChange={(description, contested) => editPlanet(planet, { description }, contested)}
    />
  );
}

type Preset = (typeof PLANET_PRESETS)[number];

const swatch = ({ appearance: { colorLow, colorMid, colorHigh } }: Preset) =>
  `radial-gradient(circle at 34% 30%, ${colorHigh}, ${colorMid} 45%, ${colorLow} 95%)`;

export function PresetPicker({
  activeId,
  onPick,
}: {
  activeId: string | null;
  onPick: (preset: Preset) => void;
}) {
  return (
    <div className="p-presets" role="group" aria-label="Kind of world">
      {PLANET_PRESETS.map((preset) => (
        <button
          key={preset.id}
          type="button"
          aria-pressed={activeId === preset.id}
          title={preset.description}
          onClick={() => onPick(preset)}
        >
          <span style={{ background: swatch(preset) }} aria-hidden="true" />
          {preset.label}
        </button>
      ))}
    </div>
  );
}

export function LookEditor({ planet, system }: { planet: Planet; system: StarSystem }) {
  const factionColor = useFactionStore((s) => s.getFactionMarkerColor);
  const { appearance } = planet;
  const active = appearance ? presetOf(appearance) : presetForPlanetType(planet.type).id;
  return (
    <div className="p-look">
      {hasPlanetModel(planet.id) ? (
        <p className="p-hint">This planet has its own 3D model.</p>
      ) : (
        <>
          <PresetPicker
            activeId={active}
            onPick={({ appearance: picked }) =>
              editPlanet(planet, {
                appearance: { ...picked, seed: appearance?.seed ?? picked.seed },
              })
            }
          />
          <div className="p-inline">
            <button type="button" className="p-button" onClick={() => designPlanet(planet)}>
              Open planet builder
            </button>
            {appearance && (
              <button
                type="button"
                className="p-link"
                onClick={() => editPlanet(planet, { appearance: null })}
              >
                Reset surface
              </button>
            )}
          </div>
        </>
      )}
      {/* A system has one marker, and its first planet gives it its colour. */}
      {system.planets[0]?.id === planet.id && (
        <div className="p-inline">
          <ColorField
            label="Marker colour"
            value={systemMarkerColor(system, factionColor).toLowerCase()}
            onChange={(customColor) => editPlanet(planet, { customColor })}
          />
          {planet.customColor && (
            <button
              type="button"
              className="p-link"
              onClick={() => editPlanet(planet, { customColor: null })}
            >
              Reset colour
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function MarkerSizeOf({ resolved, label }: { resolved: Resolved; label?: string }) {
  return (
    <MarkerSizeField
      label={label}
      value={
        resolved.kind === 'fleet'
          ? fleetMarkerSize(resolved.fleet)
          : systemMarkerSize(resolved.system)
      }
      onChange={(n) => setMarkerSize(resolved, n)}
    />
  );
}

/** Whether a place keeps its name when the whole galaxy is in view. */
export function MajorPlaceSwitch({ resolved }: { resolved: Resolved }) {
  if (resolved.kind === 'fleet') return null;
  const planet = resolved.kind === 'planet' ? resolved.planet : resolved.system.planets[0];
  if (!planet) return null;
  const major = isMajor(planet);
  return (
    <Switch
      checked={major}
      onChange={() => editPlanet(planet, { major: choiceOf(planet, !major) })}
    >
      Major place
    </Switch>
  );
}

/* ── Fleets ──────────────────────────────────────────────── */

export function LeadShipSelect({
  value,
  onChange,
  label = 'Lead ship',
}: {
  value: Fleet['modelType'];
  onChange: (modelType: Fleet['modelType']) => void;
  label?: string;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <select
          id={id}
          className="p-input"
          value={value}
          onChange={(e) => {
            const ship = shipCatalog.find((s) => s.modelType === e.target.value);
            if (ship) onChange(ship.modelType);
          }}
        >
          {!shipCatalog.some((s) => s.modelType === value) && (
            <option value={value}>{shipName(value)}</option>
          )}
          {shipCatalog.map((ship) => (
            <option key={ship.id} value={ship.modelType}>
              {ship.name}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function FleetNameFields({ fleet }: { fleet: Fleet }) {
  return (
    <>
      <TextField
        label="Name"
        value={fleet.name}
        maxLength={30}
        onChange={(name, contested) => (name ? editFleet(fleet, { name }, contested) : undefined)}
      />
      <TextField
        label="Commander"
        value={fleet.commander ?? ''}
        placeholder="Unknown"
        maxLength={40}
        onChange={(v, contested) => editFleet(fleet, { commander: v || undefined }, contested)}
      />
      <FactionSelect value={fleet.faction} onChange={(faction) => editFleet(fleet, { faction })} />
      <LeadShipSelect
        value={fleet.modelType}
        onChange={(modelType) => editFleet(fleet, { modelType })}
      />
    </>
  );
}

export function FleetShipsFields({ fleet }: { fleet: Fleet }) {
  const entries = fleet.composition ?? [];
  return (
    <>
      {entries.length === 0 && (
        <>
          <div className="p-inline">
            <span>Ships in total</span>
            <Stepper
              label="Ships in total"
              value={fleet.shipCount}
              onChange={(shipCount, contested) =>
                editFleet(fleet, { shipCount, composition: undefined }, contested)
              }
            />
          </div>
          <UnlistedShips total={fleet.shipCount} />
        </>
      )}
      <ShipsEditor
        entries={entries}
        onChange={(change, contested) =>
          editFleet(fleet, (f) => ({ composition: change(f.composition ?? []) }), contested)
        }
      />
      <button type="button" className="p-button" onClick={() => outfitFleet(fleet)}>
        Open fleet builder
      </button>
    </>
  );
}

/** An older fleet can have a total without saying which ships. The first one listed replaces it. */
export function UnlistedShips({ total }: { total: number }) {
  if (!total) return null;
  return <p className="p-hint">Adding ships here replaces the total of {count(total, 'ship')}.</p>;
}

/** What kind of ship it is, unless its name says so already. */
function ShipClass({ of: ship }: { of: FleetShipEntry }) {
  return saysClass(nameOfShip(ship), ship.shipClass) ? null : <small>{ship.shipClass}</small>;
}

const nameOfShip = ({ name, catalogId }: FleetShipEntry) =>
  name || shipCatalog.find((ship) => ship.id === catalogId)?.name || 'Unnamed ship';

/**
 * Two old entries can share an ID, so a row is known by everything but its number, and by its turn.
 * It keeps that when someone else adds or removes another ship, so a number being typed stays with
 * the right one.
 */
export function shipKeys(entries: FleetShipEntry[]) {
  const seen = new Map<string, number>();
  return entries.map((entry) => {
    const ship = JSON.stringify({ ...entry, quantity: undefined });
    const turn = (seen.get(ship) ?? 0) + 1;
    seen.set(ship, turn);
    return `${ship} ${turn}`;
  });
}

export function ShipList({ fleet }: { fleet: Fleet }) {
  if (!fleet.composition?.length) return <p className="p-empty">No ship list yet.</p>;
  const keys = shipKeys(fleet.composition);
  return (
    <ul className="p-ships">
      {fleet.composition.map((entry, i) => (
        <li key={keys[i]}>
          <span>
            {nameOfShip(entry)}
            <ShipClass of={entry} />
          </span>
          <b>
            {Number.isFinite(entry.quantity) ? entry.quantity.toLocaleString('en-US') : 'Unknown'}
          </b>
        </li>
      ))}
    </ul>
  );
}

/** The ships in a fleet with their numbers. */
export function ShipRows({
  entries,
  onChange,
}: {
  entries: FleetShipEntry[];
  /** Null takes the ship out of the fleet. */
  onChange: (ship: FleetShipEntry, quantity: number | null, contested?: boolean) => Refused | void;
}) {
  const keys = shipKeys(entries);
  const list = useRef<HTMLUListElement>(null);
  const remove = (entry: FleetShipEntry, i: number) => {
    const around = list.current?.parentElement;
    if (onChange(entry, null)) return;
    // On to the ship that takes its place, the last one before it, or where to add another.
    passFocus(() => {
      const left = list.current?.querySelectorAll<HTMLElement>('.p-icon');
      return left?.length
        ? left[Math.min(i, left.length - 1)]
        : around?.querySelector<HTMLElement>('.p-own-ship input');
    });
  };
  return (
    <ul ref={list} className="p-ships">
      {entries.map((entry, i) => (
        <li key={keys[i]} data-spot={entry.modelType ?? undefined}>
          <span>
            {nameOfShip(entry)}
            <ShipClass of={entry} />
          </span>
          <Stepper
            label={`${nameOfShip(entry)} count`}
            value={entry.quantity}
            min={1}
            onChange={(quantity, contested) => onChange(entry, quantity, contested)}
          />
          <IconButton label={`Remove ${nameOfShip(entry)}`} onClick={() => remove(entry, i)}>
            <X aria-hidden="true" />
          </IconButton>
        </li>
      ))}
    </ul>
  );
}

export function OwnShipForm({ onAdd }: { onAdd: (add: ShipsChange) => Refused | void }) {
  const [name, setName] = useState('');
  const [shipClass, setShipClass] = useState<string>(CUSTOM_SHIP_CLASSES[0]);
  const [quantity, setQuantity] = useState(CUSTOM_SHIP_QUANTITY_MIN);
  const add = () => {
    if (!name.trim()) return;
    const refused = onAdd((entries) =>
      addOrIncrementCustomShipEntry(entries, { name, shipClass, quantityToAdd: quantity }),
    );
    if (refused) return;
    setName('');
    setQuantity(CUSTOM_SHIP_QUANTITY_MIN);
  };
  return (
    <div
      className="p-own-ship"
      role="group"
      aria-label="Your own ship"
      onKeyDown={(e) => {
        // Not a form of its own, because it can sit inside one.
        if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return;
        e.preventDefault();
        if (e.target.inputMode !== 'numeric') add();
      }}
    >
      <TextField label="Ship name" live value={name} onChange={setName} maxLength={30} />
      <Field label="Class">
        {(id) => (
          <select
            id={id}
            className="p-input"
            value={shipClass}
            onChange={(e) => setShipClass(e.target.value)}
          >
            {CUSTOM_SHIP_CLASSES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        )}
      </Field>
      <div className="p-inline">
        <Stepper
          label="How many"
          value={quantity}
          min={CUSTOM_SHIP_QUANTITY_MIN}
          max={CUSTOM_SHIP_QUANTITY_MAX}
          onChange={(n) => setQuantity(clampCustomShipQuantity(n))}
        />
        <button type="button" className="p-button" disabled={!name.trim()} onClick={add}>
          Add ship
        </button>
      </div>
    </div>
  );
}

export function ShipsEditor({
  entries,
  onChange,
}: {
  entries: FleetShipEntry[];
  onChange: Commit<ShipsChange>;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="p-ships-edit">
      {entries.length > 0 && (
        <ShipRows
          entries={entries}
          onChange={(ship, quantity, contested) =>
            onChange(countShip(entries, ship, quantity), contested)
          }
        />
      )}
      <div className="p-add-ships" role="group" aria-label="Add ships">
        {shipCatalog
          .filter((ship) => !entries.some((e) => e.catalogId === ship.id))
          .map((ship) => (
            <button
              key={ship.id}
              type="button"
              className="p-pill"
              onClick={() => onChange((ships) => addCatalogShip(ships, ship))}
            >
              <Plus aria-hidden="true" />
              {ship.name}
            </button>
          ))}
        <button
          type="button"
          className="p-pill"
          aria-expanded={adding}
          onClick={() => setAdding(!adding)}
        >
          <Plus aria-hidden="true" />
          Your own ship
        </button>
      </div>
      {adding && (
        <OwnShipForm
          onAdd={(add) => {
            const refused = onChange(add);
            if (!refused) setAdding(false);
            return refused;
          }}
        />
      )}
    </div>
  );
}

import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { Fleet, FleetShipEntry, Planet, StarSystem } from '@/types';
import { PLANET_PRESETS, presetForPlanetType } from '@/config/planetPresets';
import { CUSTOM_SHIP_CLASSES } from '@/constants/ships';
import { shipCatalog } from '@/data/shipCatalog';
import { useFactionStore } from '@/store/factionStore';
import {
  addCatalogShip,
  addOrIncrementCustomShipEntry,
  clampCustomShipQuantity,
  CUSTOM_SHIP_QUANTITY_MAX,
  CUSTOM_SHIP_QUANTITY_MIN,
} from '@/utils/fleetComposition';
import { capitalizeFirst } from '@/utils/format';
import { hasPlanetModel } from '@/utils/planetModels';
import { fleetMarkerSize, systemMarkerColor, systemMarkerSize } from '../scene/markers';
import { designPlanet, outfitFleet, setControl, setMarkerSize } from './actions';
import type { Fact } from './describe';
import { editFleet, editPlanet, presetOf } from './edits';
import {
  ColorField,
  Dot,
  FactionSelect,
  Field,
  IconButton,
  ListField,
  MarkerSizeField,
  Slider,
  Stepper,
  TextArea,
  TextField,
} from './fields';
import type { Resolved } from './selection';
import { splitList, writtenRecord } from './text';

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

const controlOf = (planet: Planet) =>
  Object.entries(planet.factionControl ?? { [planet.faction]: 100 })
    .filter((e): e is [string, number] => (e[1] ?? 0) > 0)
    .sort((a, b) => b[1] - a[1]);

export function ControlBars({ planet }: { planet: Planet }) {
  const factions = useFactionStore((s) => s.factions);
  const rows = controlOf(planet).map(([id, share]) => {
    const faction = factions.find((f) => f.id === id);
    return { id, share, label: faction?.label ?? 'Unknown', color: faction?.barColor ?? '#808080' };
  });
  return (
    <div className="p-control">
      <div className="p-control-strip" aria-hidden="true">
        {rows.map(({ id, share, color }) => (
          <span key={id} style={{ flexGrow: share, background: color }} />
        ))}
      </div>
      <ul>
        {rows.map(({ id, share, label, color }) => (
          <li key={id}>
            <Dot color={color} />
            <span>{label}</span>
            <b>{share}%</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ControlEditor({ planet }: { planet: Planet }) {
  const factions = useFactionStore((s) => s.factions);
  const control = Object.fromEntries(controlOf(planet));
  // Keep the row order fixed while dragging, otherwise sliders swap places under the hand.
  const present = factions.filter((f) => control[f.id] > 0);
  const absent = factions.filter((f) => !(control[f.id] > 0));
  return (
    <div className="p-control">
      {present.map((f) => (
        <div key={f.id} style={{ ['--tone' as string]: f.barColor }}>
          <Slider
            label={f.label}
            max={100}
            step={1}
            value={control[f.id]}
            disabled={present.length === 1}
            format={(n) => `${n}%`}
            onChange={(n) => setControl(planet, f.id, n)}
          />
        </div>
      ))}
      {absent.length > 0 && (
        <select
          className="p-input"
          aria-label="Add a faction to this planet"
          value=""
          onChange={(e) => {
            if (e.target.value) setControl(planet, e.target.value, present.length === 1 ? 20 : 10);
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

const text = (items: string[]) => items.join(', ') || null;

export function PlanetNameFields({ planet, system }: { planet: Planet; system: StarSystem }) {
  return (
    <>
      {system.isCustom && (
        <TextField
          label="Name"
          value={planet.name}
          maxLength={30}
          onChange={(name) => name && editPlanet(planet, { name })}
        />
      )}
      <TextField
        label="Type"
        value={planet.customType ?? ''}
        placeholder={capitalizeFirst(planet.type.replace('_', ' '))}
        onChange={(customType) => editPlanet(planet, { customType: customType || null })}
      />
    </>
  );
}

export function PlanetWorldFields({ planet }: { planet: Planet }) {
  return (
    <>
      <ListField
        label="Climate"
        items={splitList(planet.climate)}
        placeholder="Such as temperate"
        onChange={(v) => editPlanet(planet, { climate: text(v) })}
      />
      <ListField
        label="Terrain"
        items={splitList(planet.terrain)}
        placeholder="Such as forests"
        onChange={(v) => editPlanet(planet, { terrain: text(v) })}
      />
      <ListField
        label="Inhabitants"
        items={splitList(planet.nativeInhabitants)}
        placeholder="Who lives here"
        onChange={(v) => editPlanet(planet, { nativeInhabitants: text(v) })}
      />
      <ListField
        label="Hyperlanes"
        items={planet.hyperlanes ?? []}
        placeholder="Routes that pass by"
        onChange={(v) => editPlanet(planet, { hyperlanes: v.length ? v : null })}
      />
    </>
  );
}

export function NotablePlacesField({ planet }: { planet: Planet }) {
  return (
    <ListField
      label="Points of interest"
      items={planet.notable ?? []}
      placeholder="Such as a city or ruin"
      onChange={(v) => editPlanet(planet, { notable: v.length ? v : null })}
    />
  );
}

export function PlanetRecordField({ planet }: { planet: Planet }) {
  return (
    <TextArea
      label="Planetary record"
      value={writtenRecord(planet.description)}
      placeholder="What should people know about this place?"
      rows={5}
      onChange={(description) => editPlanet(planet, { description })}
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
        <p className="p-hint">
          This planet uses its own 3D model, so its surface cannot be restyled.
        </p>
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
    </div>
  );
}

export function MarkerSizeOf({ resolved }: { resolved: Resolved }) {
  return (
    <MarkerSizeField
      value={
        resolved.kind === 'fleet'
          ? fleetMarkerSize(resolved.fleet)
          : systemMarkerSize(resolved.system)
      }
      onChange={(n) => setMarkerSize(resolved, n)}
    />
  );
}

/* ── Fleets ──────────────────────────────────────────────── */

export function LeadShipSelect({
  value,
  onChange,
}: {
  value: Fleet['modelType'];
  onChange: (modelType: Fleet['modelType']) => void;
}) {
  return (
    <Field label="Lead ship">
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
        onChange={(name) => name && editFleet(fleet, { name })}
      />
      <TextField
        label="Commander"
        value={fleet.commander ?? ''}
        placeholder="Unknown"
        maxLength={40}
        onChange={(v) => editFleet(fleet, { commander: v || undefined })}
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
        <div className="p-inline">
          <span>Ships in total</span>
          <Stepper
            label="Ships in total"
            value={fleet.shipCount}
            onChange={(shipCount) => editFleet(fleet, { shipCount })}
          />
        </div>
      )}
      <ShipsEditor
        entries={entries}
        onChange={(composition) => editFleet(fleet, { composition })}
      />
      <button type="button" className="p-button" onClick={() => outfitFleet(fleet)}>
        Open fleet builder
      </button>
    </>
  );
}

export function ShipList({ fleet }: { fleet: Fleet }) {
  if (!fleet.composition?.length) return <p className="p-empty">No ship list yet.</p>;
  return (
    <ul className="p-ships">
      {fleet.composition.map((entry) => (
        <li key={entry.catalogId}>
          <span>
            {entry.name}
            <small>{entry.shipClass}</small>
          </span>
          <b>{entry.quantity.toLocaleString('en-US')}</b>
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
  onChange: (entries: FleetShipEntry[]) => void;
}) {
  return (
    <ul className="p-ships">
      {entries.map((entry) => (
        <li key={entry.catalogId}>
          <span>
            {entry.name}
            <small>{entry.shipClass}</small>
          </span>
          <Stepper
            label={`${entry.name} count`}
            value={entry.quantity}
            min={1}
            onChange={(quantity) =>
              onChange(entries.map((e) => (e === entry ? { ...e, quantity } : e)))
            }
          />
          <IconButton
            label={`Remove ${entry.name}`}
            onClick={() => onChange(entries.filter((e) => e !== entry))}
          >
            <X aria-hidden="true" />
          </IconButton>
        </li>
      ))}
    </ul>
  );
}

export function OwnShipForm({ onAdd }: { onAdd: (add: AddShip) => void }) {
  const [name, setName] = useState('');
  const [shipClass, setShipClass] = useState<string>(CUSTOM_SHIP_CLASSES[0]);
  const [quantity, setQuantity] = useState(CUSTOM_SHIP_QUANTITY_MIN);
  const add = () => {
    if (!name.trim()) return;
    onAdd((entries) =>
      addOrIncrementCustomShipEntry(entries, { name, shipClass, quantityToAdd: quantity }),
    );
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

type AddShip = (entries: FleetShipEntry[]) => FleetShipEntry[];

export function ShipsEditor({
  entries,
  onChange,
}: {
  entries: FleetShipEntry[];
  onChange: (entries: FleetShipEntry[]) => void;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="p-ships-edit">
      {entries.length > 0 && <ShipRows entries={entries} onChange={onChange} />}
      <div className="p-add-ships" role="group" aria-label="Add ships">
        {shipCatalog
          .filter((ship) => !entries.some((e) => e.catalogId === ship.id))
          .map((ship) => (
            <button
              key={ship.id}
              type="button"
              className="p-pill"
              onClick={() => onChange(addCatalogShip(entries, ship))}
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
            onChange(add(entries));
            setAdding(false);
          }}
        />
      )}
    </div>
  );
}

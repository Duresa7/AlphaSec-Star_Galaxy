import type { Fleet, Planet, StarSystem } from '@/types';
import { capitalizeFirst } from '@/utils/format';
import {
  patchFleet,
  patchPlanet,
  setComposition,
  setMarkerSize,
  type Resolved,
} from '../core/store';
import {
  Field,
  FactionSelect,
  ListField,
  MarkerSizeField,
  ShipsEditor,
  Stepper,
  TextArea,
  TextField,
} from './parts';
import { SHIP_MODELS, splitList } from './text';
import type { Fact } from './describe';
import { fleetMarkerSize, systemMarkerSize } from '../scene/projection';
import type { ShipModelType } from '@/types';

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

/* The editing forms, cut into sections so each version can arrange them its own way. */

const patcher = (planet: Planet) => (patch: Partial<Planet>) =>
  patchPlanet(planet.systemId, planet.id, patch);

export function PlanetNameFields({ planet, system }: { planet: Planet; system: StarSystem }) {
  const patch = patcher(planet);
  return (
    <>
      {system.isCustom && (
        <TextField label="Name" value={planet.name} onChange={(name) => patch({ name })} />
      )}
      <TextField
        label="Type"
        value={planet.customType ?? ''}
        placeholder={capitalizeFirst(planet.type.replace('_', ' '))}
        onChange={(v) => patch({ customType: v || undefined })}
      />
    </>
  );
}

export function PlanetWorldFields({ planet }: { planet: Planet }) {
  const patch = patcher(planet);
  const text = (items: string[]) => items.join(', ') || undefined;
  return (
    <>
      <ListField
        label="Climate"
        items={splitList(planet.climate)}
        placeholder="Such as temperate"
        onChange={(v) => patch({ climate: text(v) })}
      />
      <ListField
        label="Terrain"
        items={splitList(planet.terrain)}
        placeholder="Such as forests"
        onChange={(v) => patch({ terrain: text(v) })}
      />
      <ListField
        label="Inhabitants"
        items={splitList(planet.nativeInhabitants)}
        placeholder="Who lives here"
        onChange={(v) => patch({ nativeInhabitants: text(v) })}
      />
      <ListField
        label="Hyperlanes"
        items={planet.hyperlanes ?? []}
        placeholder="Routes that pass by"
        onChange={(v) => patch({ hyperlanes: v.length ? v : undefined })}
      />
    </>
  );
}

export function PlanetRecordFields({ planet }: { planet: Planet }) {
  const patch = patcher(planet);
  return (
    <>
      <TextArea
        label="Planetary record"
        value={planet.description}
        placeholder="What should people know about this place?"
        rows={5}
        onChange={(description) => patch({ description })}
      />
      <ListField
        label="Points of interest"
        items={planet.notable ?? []}
        placeholder="Such as a city or ruin"
        onChange={(v) => patch({ notable: v.length ? v : undefined })}
      />
    </>
  );
}

export function FleetNameFields({ fleet }: { fleet: Fleet }) {
  return (
    <>
      <TextField
        label="Name"
        value={fleet.name}
        onChange={(name) => patchFleet(fleet.id, { name })}
      />
      <TextField
        label="Commander"
        value={fleet.commander ?? ''}
        placeholder="Unknown"
        onChange={(v) => patchFleet(fleet.id, { commander: v || undefined })}
      />
      <FactionSelect
        value={fleet.faction}
        onChange={(faction) => patchFleet(fleet.id, { faction })}
      />
      <ModelSelect
        value={fleet.modelType}
        onChange={(modelType) => patchFleet(fleet.id, { modelType })}
      />
    </>
  );
}

export function ModelSelect({
  value,
  onChange,
}: {
  value: ShipModelType;
  onChange: (v: ShipModelType) => void;
}) {
  return (
    <Field label="Ship model shown up close">
      {(id) => (
        <select
          id={id}
          className="p-input"
          value={value}
          onChange={(e) => onChange(e.target.value as ShipModelType)}
        >
          {Object.entries(SHIP_MODELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      )}
    </Field>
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
            min={1}
            onChange={(shipCount) => patchFleet(fleet.id, { shipCount })}
          />
        </div>
      )}
      <ShipsEditor entries={entries} onChange={(next) => setComposition(fleet.id, next)} />
    </>
  );
}

export function MarkerSizeOf({ resolved }: { resolved: Resolved }) {
  return resolved.kind === 'fleet' ? (
    <MarkerSizeField
      value={fleetMarkerSize(resolved.fleet)}
      onChange={(n) => setMarkerSize('fleet', resolved.fleet.id, n)}
    />
  ) : (
    <MarkerSizeField
      value={systemMarkerSize(resolved.system)}
      onChange={(n) => setMarkerSize('system', resolved.system.id, n)}
    />
  );
}

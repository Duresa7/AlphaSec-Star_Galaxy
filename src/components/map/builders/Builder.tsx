import { useMemo, useState, type ReactNode } from 'react';
import { Dices, Plus, X } from 'lucide-react';
import type { FleetDraft, OpenBuilder, PlanetAppearance, PlanetDraft } from '@/types';
import { SURFACE_STYLE_OPTIONS } from '@/config/planetPresets';
import { shipCatalog, shipOfModel } from '@/data/shipCatalog';
import { ShipPreview } from '@/components/three/ShipPreview';
import { useFactionStore } from '@/store/factionStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { addCatalogShip, escortModels, leadModel, shipTotal } from '@/utils/fleetComposition';
import { canPlace, closeBuilder, finishBuilder } from '../core/actions';
import { Dialog } from '../core/Dialog';
import { OwnShipForm, PresetPicker, ShipRows } from '../core/editors';
import { presetOf } from '../core/edits';
import {
  ColorField,
  FactionSelect,
  Field,
  IconButton,
  Slider,
  Stepper,
  TextField,
} from '../core/fields';
import { count } from '../core/text';
import { FleetStage, PlanetStage } from './Stage';
import './builder.css';

/**
 * The full planet and fleet builders: the thing itself on one side, live, and every choice about
 * it on the other. The draft lives in the interface store, so nothing on the map changes until
 * the builder is finished.
 */

const percent = (max: number) => (value: number) => `${Math.round((value / max) * 100)}%`;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="b-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function Frame({
  title,
  stage,
  caption,
  done,
  ready,
  missing,
  changed,
  children,
}: {
  title: string;
  stage: ReactNode;
  caption: ReactNode;
  done: string;
  ready: boolean;
  /** What still has to be filled in. */
  missing: string;
  changed: boolean;
  children: ReactNode;
}) {
  return (
    <Dialog label={title} className="map-builder" onClose={() => closeBuilder(changed)}>
      <div className="b-stage">
        {stage}
        <div className="b-caption">{caption}</div>
      </div>
      <form
        className="b-side"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) finishBuilder();
        }}
      >
        <header>
          <h2 className="p-heading" tabIndex={-1}>
            {title}
          </h2>
          <IconButton label="Close the builder" onClick={() => closeBuilder(changed)}>
            <X aria-hidden="true" />
          </IconButton>
        </header>
        <div className="b-choices">{children}</div>
        <footer>
          {!ready && <p className="p-hint">{missing}</p>}
          <button type="button" className="p-button" onClick={() => closeBuilder(changed)}>
            Cancel
          </button>
          <button type="submit" className="p-button p-primary" disabled={!ready}>
            {done}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

function PlanetBuilder({
  draft,
  editing,
  changed,
  onChange,
}: {
  draft: PlanetDraft;
  editing: boolean;
  changed: boolean;
  onChange: (patch: Partial<PlanetDraft>) => void;
}) {
  const factionColor = useFactionStore((s) => s.getFactionMarkerColor);
  const look = draft.appearance;
  const set = (patch: Partial<PlanetAppearance>) => onChange({ appearance: { ...look, ...patch } });
  return (
    <Frame
      title={editing ? `Design ${draft.name}` : 'New planet'}
      stage={<PlanetStage appearance={look} name={draft.name} />}
      caption={
        <>
          <span>Drag to turn it, scroll to come closer</span>
          <button
            type="button"
            className="p-button"
            title="A different world with the same settings"
            onClick={() => set({ seed: Math.floor(Math.random() * 100000) })}
          >
            <Dices aria-hidden="true" />
            Shuffle the land
          </button>
          <span>World {String(look.seed).padStart(5, '0')}</span>
        </>
      }
      done={editing ? 'Use this design' : 'Choose where it goes'}
      ready={editing || canPlace(draft)}
      missing="It needs a name first."
      changed={changed}
    >
      {!editing && (
        <Section title="Identity">
          <TextField
            label="Name"
            live
            value={draft.name}
            maxLength={30}
            placeholder="Name this planet"
            autoFocus
            onChange={(name) => onChange({ name })}
          />
          <FactionSelect value={draft.faction} onChange={(faction) => onChange({ faction })} />
        </Section>
      )}
      <Section title="Start from">
        <PresetPicker
          activeId={presetOf(look)}
          onPick={(preset) =>
            onChange({
              type: preset.planetType,
              appearance: { ...preset.appearance, seed: look.seed },
            })
          }
        />
        <div className="b-pair" role="group" aria-label="Drawn as">
          {(
            [
              ['procedural', 'Rendered'],
              ['holo', 'Schematic'],
            ] as const
          ).map(([renderStyle, label]) => (
            <button
              key={renderStyle}
              type="button"
              aria-pressed={look.renderStyle === renderStyle}
              onClick={() => set({ renderStyle })}
            >
              {label}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Surface">
        <Field label="Shape of the land">
          {(id) => (
            <select
              id={id}
              className="p-input"
              value={look.surface}
              onChange={(e) => {
                const option = SURFACE_STYLE_OPTIONS.find((o) => o.value === e.target.value);
                if (option) set({ surface: option.value });
              }}
            >
              {SURFACE_STYLE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          )}
        </Field>
        <div className="b-colors">
          <ColorField
            label="Lowland"
            value={look.colorLow}
            onChange={(colorLow) => set({ colorLow })}
          />
          <ColorField
            label="Midland"
            value={look.colorMid}
            onChange={(colorMid) => set({ colorMid })}
          />
          <ColorField
            label="Highland"
            value={look.colorHigh}
            onChange={(colorHigh) => set({ colorHigh })}
          />
        </div>
        <Slider
          label="Water"
          max={0.9}
          value={look.waterLevel}
          format={percent(0.9)}
          onChange={(waterLevel) => set({ waterLevel })}
        />
        <Slider
          label="Ice caps"
          value={look.iceCaps}
          format={percent(1)}
          onChange={(iceCaps) => set({ iceCaps })}
        />
        <Slider
          label="Gloss"
          value={1 - look.roughness}
          format={percent(1)}
          onChange={(gloss) => set({ roughness: 1 - gloss })}
        />
      </Section>
      <Section title="Atmosphere">
        <Slider
          label="Glow"
          max={1.5}
          value={look.atmosphere}
          format={percent(1.5)}
          onChange={(atmosphere) => set({ atmosphere })}
        />
        <Slider
          label="Clouds"
          value={look.clouds}
          format={percent(1)}
          onChange={(clouds) => set({ clouds })}
        />
        <div className="b-colors">
          <ColorField
            label="Glow colour"
            value={look.atmosphereColor}
            onChange={(atmosphereColor) => set({ atmosphereColor })}
          />
          <ColorField
            label="Cloud colour"
            value={look.cloudColor}
            onChange={(cloudColor) => set({ cloudColor })}
          />
        </div>
      </Section>
      <Section title="Lights and rings">
        <Slider
          label="Lights at night"
          value={look.nightLights}
          format={percent(1)}
          onChange={(nightLights) => set({ nightLights })}
        />
        <Slider
          label="Rings"
          value={look.rings}
          format={percent(1)}
          onChange={(rings) => set({ rings })}
        />
        <div className="b-colors">
          <ColorField
            label="Light colour"
            value={look.nightLightColor}
            onChange={(nightLightColor) => set({ nightLightColor })}
          />
          <ColorField
            label="Ring colour"
            value={look.ringColor}
            onChange={(ringColor) => set({ ringColor })}
          />
        </div>
      </Section>
      {!editing && (
        <Section title="On the map">
          <div className="p-inline">
            <ColorField
              label="Marker colour"
              value={(draft.color ?? factionColor(draft.faction)).toLowerCase()}
              onChange={(color) => onChange({ color })}
            />
            {draft.color ? (
              <button type="button" className="p-link" onClick={() => onChange({ color: null })}>
                Follow the faction
              </button>
            ) : (
              <span className="p-hint">Follows the faction</span>
            )}
          </div>
        </Section>
      )}
    </Frame>
  );
}

function FleetBuilder({
  draft,
  editing,
  changed,
  onChange,
}: {
  draft: FleetDraft;
  editing: boolean;
  changed: boolean;
  onChange: (patch: Partial<FleetDraft>) => void;
}) {
  const { composition, modelType, faction } = draft;
  // Until someone picks a lead ship, the one there are most of leads.
  const [picked, setPicked] = useState(() => modelType !== leadModel(composition, faction));
  const update = (patch: Partial<FleetDraft>) => {
    const next = { ...draft, ...patch };
    onChange(picked ? patch : { ...patch, modelType: leadModel(next.composition, next.faction) });
  };
  const setShips = (next: FleetDraft['composition']) => update({ composition: next });
  const quantityOf = (id: string) => composition.find((e) => e.catalogId === id)?.quantity ?? 0;
  const setQuantity = (id: string, quantity: number) =>
    setShips(
      quantity
        ? composition.map((e) => (e.catalogId === id ? { ...e, quantity } : e))
        : composition.filter((e) => e.catalogId !== id),
    );
  const escorts = useMemo(() => escortModels(composition, modelType), [composition, modelType]);
  const own = composition.filter((e) => !shipCatalog.some((ship) => ship.id === e.catalogId));
  const total = shipTotal(composition, 0);
  return (
    <Frame
      title={editing ? `Fit out ${draft.name || 'this fleet'}` : 'New fleet'}
      stage={<FleetStage lead={modelType} escorts={escorts} name={draft.name} />}
      caption={
        <>
          <span>Drag to turn it, scroll to come closer</span>
          <b>{count(total, 'ship')}</b>
          <span>Led by {shipOfModel(modelType).name}</span>
        </>
      }
      done={editing ? 'Use this fleet' : 'Choose where it goes'}
      ready={editing ? Boolean(draft.name.trim()) : canPlace(draft)}
      missing={draft.name.trim() ? 'Add at least one ship.' : 'It needs a name first.'}
      changed={changed}
    >
      <Section title="Identity">
        <TextField
          label="Name"
          live
          value={draft.name}
          maxLength={30}
          placeholder="Name this fleet"
          autoFocus={!editing}
          onChange={(name) => update({ name })}
        />
        <TextField
          label="Commander"
          live
          value={draft.commander}
          maxLength={40}
          placeholder="Unknown"
          onChange={(commander) => update({ commander })}
        />
        <FactionSelect value={faction} onChange={(id) => update({ faction: id })} />
      </Section>
      <Section title="Ships">
        <ul className="b-ships">
          {shipCatalog.map((ship) => {
            const quantity = quantityOf(ship.id);
            return (
              <li key={ship.id} data-in={quantity ? '' : undefined}>
                <ShipPreview ship={ship} />
                <div>
                  <h4>{ship.name}</h4>
                  <small>{ship.shipClass}</small>
                </div>
                {quantity ? (
                  <Stepper
                    label={`${ship.name} count`}
                    value={quantity}
                    onChange={(n) => setQuantity(ship.id, n)}
                  />
                ) : (
                  <button
                    type="button"
                    className="p-button"
                    aria-label={`Add ${ship.name}`}
                    onClick={() => setShips(addCatalogShip(composition, ship))}
                  >
                    <Plus aria-hidden="true" />
                    Add
                  </button>
                )}
                <p>{ship.description}</p>
              </li>
            );
          })}
        </ul>
        <Field label="Lead ship, shown up close">
          {(id) => (
            <select
              id={id}
              className="p-input"
              value={picked ? modelType : ''}
              onChange={(e) => {
                const ship = shipCatalog.find((s) => s.modelType === e.target.value);
                setPicked(Boolean(ship));
                onChange({ modelType: ship?.modelType ?? leadModel(composition, faction) });
              }}
            >
              <option value="">Whichever there are most of</option>
              {shipCatalog.map((ship) => (
                <option key={ship.id} value={ship.modelType}>
                  {ship.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      </Section>
      <Section title="Your own ships">
        {own.length > 0 && (
          <ShipRows
            entries={own}
            onChange={(next) =>
              setShips(
                composition.flatMap((entry) => {
                  const at = own.indexOf(entry);
                  if (at < 0) return [entry];
                  return next.filter((e) => e.catalogId === entry.catalogId);
                }),
              )
            }
          />
        )}
        <OwnShipForm onAdd={(add) => setShips(add(composition))} />
      </Section>
    </Frame>
  );
}

export default function Builder({ builder }: { builder: OpenBuilder }) {
  const setBuilder = useGalaxyUIStore((s) => s.setBuilder);
  const [start] = useState(builder.draft);
  const changed = JSON.stringify(start) !== JSON.stringify(builder.draft);
  if (builder.kind === 'planet') {
    return (
      <PlanetBuilder
        draft={builder.draft}
        editing={Boolean(builder.editing)}
        changed={changed}
        onChange={(patch) => setBuilder({ ...builder, draft: { ...builder.draft, ...patch } })}
      />
    );
  }
  return (
    <FleetBuilder
      draft={builder.draft}
      editing={Boolean(builder.editing)}
      changed={changed}
      onChange={(patch) => setBuilder({ ...builder, draft: { ...builder.draft, ...patch } })}
    />
  );
}

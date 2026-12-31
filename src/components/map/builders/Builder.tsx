import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Dices, Plus, X } from 'lucide-react';
import type {
  FleetDraft,
  FleetShipEntry,
  OpenBuilder,
  Planet,
  PlanetAppearance,
  PlanetDraft,
} from '@/types';
import { SURFACE_STYLE_OPTIONS } from '@/config/planetPresets';
import { isDetailed } from '@/components/three/worlds/bake';
import { shipCatalog, shipName } from '@/data/shipCatalog';
import { useFactionStore } from '@/store/factionStore';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import {
  addCatalogShip,
  escortModels,
  leadModel,
  replaceShip,
  shipTotal,
  shipTotalAfter,
} from '@/utils/fleetComposition';
import {
  builtOn,
  canPlace,
  closeBuilder,
  finishBuilder,
  fleetNow,
  followMap,
  planetNow,
} from '../core/actions';
import { Dialog } from '../core/Dialog';
import { OwnShipForm, PresetPicker, shipKeys, ShipRows, UnlistedShips } from '../core/editors';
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
import { passFocus } from '../core/focus';
import { useLockNote } from '../core/hooks';
import { count } from '../core/text';
import { shipLabel } from '../upclose/roster';
import { TargetLines } from '../upclose/TargetLines';
import { pointsAt, stageTargets, useMark } from '../upclose/targets';
import { useDress } from '../upclose/tone';
import '../upclose/upclose.css';
import { LivePreviews, ShipPreview } from './ShipPreview';
import { WorldControls, WorldStart } from './planet/WorldChoices';
import { FleetStage, PlanetStage } from './Stage';
import './builder.css';

/**
 * The full planet and fleet builders: the thing itself on one side, live, and every choice about
 * it on the other. The draft lives in the interface store, so nothing on the map changes until
 * the builder is finished. Until then, whatever was not changed here follows the shared map.
 */

interface BuilderProps<Draft> {
  draft: Draft;
  editing: boolean;
  changed: boolean;
  /** Someone else deleted what this builder was opened for. */
  gone: string | null;
  /** Why what it was opened for cannot be changed just now. */
  locked: string | null;
  onChange: (patch: Partial<Draft>, contested?: boolean) => void;
}

const percent = (max: number) => (value: number) => `${Math.round((value / max) * 100)}%`;

function Section({
  title,
  off,
  children,
}: {
  title: string;
  /** Left out, because nothing in it would do anything. */
  off?: boolean;
  children: ReactNode;
}) {
  if (off) return null;
  return (
    <section className="b-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function Frame({
  title,
  faction,
  stage,
  caption,
  done,
  ready,
  missing,
  changed,
  gone,
  locked,
  children,
  over,
}: {
  title: string;
  /** Whose it is. The builder takes on its colour, and in Modern the case of its datapad. */
  faction: string;
  stage: ReactNode;
  caption: ReactNode;
  done: string;
  ready: boolean;
  /** What still has to be filled in. */
  missing: string;
  changed: boolean;
  gone: string | null;
  locked: string | null;
  children: ReactNode;
  /** What lies over the stage and the choices. */
  over?: ReactNode;
}) {
  const dress = useDress(faction);
  const usable = ready && !gone && !locked;
  return (
    <Dialog
      label={title}
      className="up map-builder"
      onClose={() => closeBuilder(changed)}
      {...dress}
    >
      <div className="b-stage">
        {stage}
        <div className="b-caption">{caption}</div>
      </div>
      <form
        className="b-side"
        onSubmit={(e) => {
          e.preventDefault();
          if (usable) finishBuilder();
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
        <div className="b-choices" data-window="">
          {children}
        </div>
        <footer>
          {gone ? (
            <p className="p-error" role="alert">
              {gone}
            </p>
          ) : (
            (locked || !ready) && <p className="p-hint">{locked ?? missing}</p>
          )}
          <button type="button" className="p-button" onClick={() => closeBuilder(changed)}>
            Cancel
          </button>
          <button type="submit" className="p-button p-primary" disabled={!usable}>
            {done}
          </button>
        </footer>
      </form>
      {over}
    </Dialog>
  );
}

function PlanetBuilder({
  draft,
  editing,
  changed,
  gone,
  locked,
  control,
  onChange,
}: BuilderProps<PlanetDraft> & {
  /** Who holds how much of it, once it is on the map. */
  control?: Planet['factionControl'];
}) {
  const factionColor = useFactionStore((s) => s.getFactionMarkerColor);
  const look = draft.appearance;
  const detailed = isDetailed(look);
  const set = (patch: Partial<PlanetAppearance>) => onChange({ appearance: { ...look, ...patch } });
  return (
    <Frame
      title={editing ? `Design ${draft.name}` : 'New planet'}
      faction={draft.faction}
      stage={
        <PlanetStage
          appearance={look}
          name={draft.name}
          faction={draft.faction}
          control={control}
        />
      }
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
      gone={gone}
      locked={locked}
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
      <WorldStart draft={draft} onChange={onChange} />
      {detailed && <WorldControls look={look} onChange={set} />}
      <Section title="Simple planets">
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
      <Section title="Surface" off={detailed}>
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
      <Section title="Atmosphere" off={detailed}>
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
      <Section title="Lights and rings" off={detailed}>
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
  gone,
  locked,
  unlisted,
  onChange,
}: BuilderProps<FleetDraft> & {
  /** Ships an older fleet is said to have, without saying of which how many. */
  unlisted: number;
}) {
  const { composition, modelType, faction } = draft;
  // Until someone picks a lead ship, the one there are most of leads.
  const [chosen, setChosen] = useState(false);
  const picked = chosen || modelType !== leadModel(composition, faction);
  const update = (
    patch: Partial<Pick<FleetDraft, 'composition' | 'faction'>>,
    contested?: boolean,
  ) => {
    const next = { ...draft, ...patch };
    onChange(
      picked ? patch : { ...patch, modelType: leadModel(next.composition, next.faction) },
      contested,
    );
  };
  const list = useRef<HTMLUListElement>(null);
  /** A ship has a counter or a button to add it, and using the one brings the other. */
  const passFocusTo = (id: string) =>
    passFocus(() =>
      list.current?.querySelector<HTMLElement>(
        `[data-row="${id}"] :is(.p-stepper button:last-child, .p-button)`,
      ),
    );
  const setShip = (entry: FleetShipEntry, next: FleetShipEntry | null, contested?: boolean) =>
    update({ composition: replaceShip(composition, entry, next) }, contested);
  const escorts = useMemo(() => escortModels(composition, modelType), [composition, modelType]);
  const flying = new Set([modelType, ...escorts]);
  const lit = useMark(stageTargets).key ?? modelType;
  // An older list can hold the same ship twice. The second one is listed below, not left out.
  const inCatalog = shipCatalog.map((ship) => composition.find((e) => e.catalogId === ship.id));
  const own = composition.filter((e) => !inCatalog.includes(e));
  const keys = shipKeys(composition);
  const total = shipTotal(composition, unlisted);
  return (
    <Frame
      title={editing ? `Fit out ${draft.name || 'this fleet'}` : 'New fleet'}
      faction={faction}
      stage={<FleetStage lead={modelType} escorts={escorts} name={draft.name} faction={faction} />}
      over={
        <TargetLines
          targets={stageTargets}
          rest={modelType}
          on
          nameOf={(key) => shipLabel(draft, key)}
        />
      }
      caption={
        <>
          <span>Drag to turn it, scroll to come closer</span>
          <b>{count(total, 'ship')}</b>
          <span>Led by {shipName(modelType)}</span>
        </>
      }
      done={editing ? 'Use this fleet' : 'Choose where it goes'}
      ready={editing ? Boolean(draft.name.trim()) : canPlace(draft)}
      missing={draft.name.trim() ? 'Add at least one ship.' : 'It needs a name first.'}
      changed={changed}
      gone={gone}
      locked={locked}
    >
      <Section title="Identity">
        <TextField
          label="Name"
          live
          value={draft.name}
          maxLength={30}
          placeholder="Name this fleet"
          autoFocus={!editing}
          onChange={(name) => onChange({ name })}
        />
        <TextField
          label="Commander"
          live
          value={draft.commander}
          maxLength={40}
          placeholder="Unknown"
          onChange={(commander) => onChange({ commander })}
        />
        <FactionSelect value={faction} onChange={(id) => update({ faction: id })} />
      </Section>
      <Section title="Ships">
        {composition.length === 0 && <UnlistedShips total={unlisted} />}
        <LivePreviews>
          <ul ref={list} className="b-ships">
            {shipCatalog.map((ship, i) => {
              const entry = inCatalog[i];
              return (
                <li
                  key={ship.id}
                  data-row={ship.id}
                  data-in={entry ? '' : undefined}
                  data-lit={entry && lit === ship.modelType ? '' : undefined}
                  {...pointsAt(stageTargets, flying.has(ship.modelType) ? ship.modelType : null)}
                >
                  <ShipPreview ship={ship} />
                  <div>
                    <h4>{ship.name}</h4>
                    <small>{ship.shipClass}</small>
                  </div>
                  {entry ? (
                    <Stepper
                      key={keys[composition.indexOf(entry)]}
                      label={`${ship.name} count`}
                      value={entry.quantity}
                      onChange={(quantity, contested) => {
                        setShip(entry, quantity ? { ...entry, quantity } : null, contested);
                        if (!quantity) passFocusTo(ship.id);
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      className="p-button"
                      aria-label={`Add ${ship.name}`}
                      onClick={() => {
                        update({ composition: addCatalogShip(composition, ship) });
                        passFocusTo(ship.id);
                      }}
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
        </LivePreviews>
        <Field label="Lead ship, shown up close">
          {(id) => (
            <select
              id={id}
              className="p-input"
              value={picked ? modelType : ''}
              onChange={(e) => {
                const ship = shipCatalog.find((s) => s.modelType === e.target.value);
                setChosen(Boolean(ship));
                onChange({ modelType: ship?.modelType ?? leadModel(composition, faction) });
              }}
            >
              <option value="">Whichever there are most of</option>
              {picked && !shipCatalog.some((ship) => ship.modelType === modelType) && (
                <option value={modelType}>{shipName(modelType)}</option>
              )}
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
        {own.length > 0 && <ShipRows entries={own} onChange={setShip} />}
        <OwnShipForm onAdd={(add) => update({ composition: add(composition) })} />
      </Section>
    </Frame>
  );
}

/** Notes which parts were typed over while someone else changed them, to ask about later. */
function noteContested<T extends { contested?: PropertyKey[] }>(
  editing: T | undefined,
  patch: object,
  contested?: boolean,
) {
  if (!editing || !contested) return editing;
  return { ...editing, contested: [...(editing.contested ?? []), ...Object.keys(patch)] };
}

export default function Builder({ builder }: { builder: OpenBuilder }) {
  const setBuilder = useGalaxyUIStore((s) => s.setBuilder);
  const [opened] = useState(builder.draft);
  const { draft, editing } = builder;
  const planet = useGalaxyDataStore((s) =>
    builder.kind === 'planet' && builder.editing ? planetNow(builder.editing, s) : undefined,
  );
  const fleet = useGalaxyDataStore((s) =>
    builder.kind === 'fleet' && builder.editing ? fleetNow(builder.editing, s) : undefined,
  );
  const changed = JSON.stringify(editing?.start ?? opened) !== JSON.stringify(draft);
  const gone =
    editing && !planet && !fleet
      ? `Someone else deleted ${editing.start.name}, so there is nothing left to use this on.`
      : null;
  useEffect(() => {
    followMap();
    return useGalaxyDataStore.subscribe(followMap);
  }, []);

  const locked = useLockNote(builtOn(builder));
  const props = { editing: Boolean(editing), changed, gone, locked };
  if (builder.kind === 'planet') {
    return (
      <PlanetBuilder
        {...props}
        draft={builder.draft}
        control={planet?.factionControl}
        onChange={(patch) => setBuilder({ ...builder, draft: { ...builder.draft, ...patch } })}
      />
    );
  }
  return (
    <FleetBuilder
      {...props}
      draft={builder.draft}
      unlisted={shipTotalAfter(
        builder.editing?.total ?? 0,
        builder.editing?.start.composition,
        builder.draft.composition,
      )}
      onChange={(patch, contested) =>
        setBuilder({
          ...builder,
          draft: { ...builder.draft, ...patch },
          editing: noteContested(builder.editing, patch, contested),
        })
      }
    />
  );
}

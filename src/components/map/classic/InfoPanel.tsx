import { useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode } from 'react';
import { Maximize2, Minus, Move, Palette, X } from 'lucide-react';
import type { Fleet, FleetShipEntry, Planet, StarSystem } from '@/types';
import { shipName } from '@/data/shipCatalog';
import { useRole } from '@/hooks/useRole';
import { useFactionStore } from '@/store/factionStore';
import { splitList } from '@/utils/splitList';
import { hasPlanetModel } from '@/utils/planetModels';
import {
  designPlanet,
  moveLabel,
  remove,
  startMoving,
  targetOf,
  wholeSystem,
} from '../core/actions';
import {
  PLANET_LISTS,
  planetAlert,
  planetType,
  strength,
  systemFacts,
  systemNotables,
  WORLD_LISTS,
  type PlanetList,
} from '../core/describe';
import {
  ControlEditor,
  FleetShipsFields,
  LeadShipSelect,
  MarkerSizeOf,
  PlanetListField,
  shipKeys,
} from '../core/editors';
import { editFleet, editPlanet } from '../core/edits';
import { FactionSelect, IconButton, PanelHeading } from '../core/fields';
import { FactionIcon } from '../core/FactionIcon';
import {
  choose,
  flyToSelection,
  idOf,
  isCustom,
  nameOf,
  useCloseUp,
  type Resolved,
} from '../core/selection';
import { useFaction, useHolders } from '../core/hooks';
import { LockNote } from '../core/LockNote';
import { count, writtenRecord } from '../core/text';
import { Inline } from '../datapad/inline';
import { systemMarkerColor } from '../scene/markers';

/* The panel on the right: everything about what was picked, and where it is edited. */

export function InfoPanel({
  resolved,
  onCollapse,
  onClose,
}: {
  resolved: Resolved;
  onCollapse: () => void;
  onClose: () => void;
}) {
  const { isAdmin: admin } = useRole();
  const closeUp = useCloseUp();
  const body = useRef<HTMLDivElement>(null);
  const id = idOf(resolved);
  const whole = wholeSystem(resolved);
  useLayoutEffect(() => {
    body.current?.scrollTo(0, 0);
  }, [id]);
  return (
    <aside className="cls-info" aria-label="Details">
      <div className="cls-panel" ref={body} key={id}>
        {resolved.kind === 'fleet' ? (
          <FleetInfo fleet={resolved.fleet} editable={admin && Boolean(resolved.fleet.isCustom)} />
        ) : resolved.kind === 'planet' ? (
          <PlanetInfo planet={resolved.planet} system={resolved.system} editable={admin} />
        ) : (
          <SystemInfo system={resolved.system} />
        )}
        {admin && !closeUp && <MarkerSizeOf resolved={resolved} label="Top-Down Marker Size" />}
        {(admin || !closeUp) && (
          <div className="cls-row">
            {!closeUp && (
              <button type="button" className="cls-button" onClick={flyToSelection}>
                <Maximize2 aria-hidden="true" />
                Fly there
              </button>
            )}
            {admin && (
              <button type="button" className="cls-button" onClick={() => startMoving(resolved)}>
                <Move aria-hidden="true" />
                {moveLabel(resolved)}
              </button>
            )}
          </div>
        )}
        {admin && isCustom(resolved) && (
          <button
            type="button"
            className="cls-button"
            data-kind="danger"
            onClick={() => remove(resolved)}
          >
            Delete {whole ? `the ${whole}` : `custom ${resolved.kind}`}
          </button>
        )}
      </div>
      {/* Outside the panel: it scrolls, and these must stay reachable. */}
      <div className="cls-close">
        <IconButton label="Hide panel" onClick={onCollapse}>
          <Minus aria-hidden="true" />
        </IconButton>
        <IconButton label="Close panel" onClick={onClose}>
          <X aria-hidden="true" />
        </IconButton>
      </div>
    </aside>
  );
}

export function CollapsedPanel({ resolved, onOpen }: { resolved: Resolved; onOpen: () => void }) {
  return (
    <button type="button" className="cls-collapsed" title="Expand panel" onClick={onOpen}>
      {nameOf(resolved)}
    </button>
  );
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <header>
        <h3 className="cls-label">{title}</h3>
        {action}
      </header>
      {children}
    </section>
  );
}

/** Reads like it always did, and turns into its field when it is pressed. */
function ListSpot({
  planet,
  list,
  editable,
  children,
}: {
  planet: Planet;
  list: PlanetList;
  editable: boolean;
  children: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const spot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (editing) spot.current?.querySelector('input')?.focus();
  }, [editing]);
  if (!editable) return children;
  const value = planet[list];
  const now = (Array.isArray(value) ? value : splitList(value)).join(', ');
  if (!editing) {
    return (
      <button
        type="button"
        className="cls-spot"
        aria-label={`${PLANET_LISTS[list][0]}: ${now || 'empty'}. Edit`}
        title="Click to edit"
        onClick={() => setEditing(true)}
      >
        {children}
      </button>
    );
  }
  const leave = (e: FocusEvent) => {
    // Removing an item takes its button along, and the focus with it. That is not leaving.
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setEditing(false);
  };
  return (
    <div ref={spot} className="cls-editing" onBlur={leave}>
      <PlanetListField planet={planet} list={list} />
      <button type="button" className="cls-link" onClick={() => setEditing(false)}>
        Done
      </button>
    </div>
  );
}

function SpecRow({
  planet,
  list,
  editable,
}: {
  planet: Planet;
  list: (typeof WORLD_LISTS)[number];
  editable: boolean;
}) {
  const value = planet[list];
  const items = Array.isArray(value) ? value : splitList(value);
  const [label] = PLANET_LISTS[list];
  return (
    <div className="cls-spec">
      <span>{label}</span>
      <ListSpot planet={planet} list={list} editable={editable}>
        <span className="cls-chips" data-empty={items.length ? undefined : ''}>
          {items.length
            ? items.map((item, i) => <span key={`${i}-${item}`}>{item}</span>)
            : list === 'hyperlanes'
              ? 'None'
              : 'Unknown'}
        </span>
      </ListSpot>
    </div>
  );
}

function PlanetInfo({
  planet,
  system,
  editable,
}: {
  planet: Planet;
  system: StarSystem;
  editable: boolean;
}) {
  const faction = useFaction(planet.faction);
  const alert = planetAlert(planet);
  const [sharing, setSharing] = useState(false);
  return (
    <div className="cls-planet" style={{ ['--tone' as string]: faction.barColor }}>
      <header className="cls-name">
        <h2 className="sr-only">{planet.name}</h2>
        <Inline
          label="Name"
          value={planet.name}
          placeholder="Unnamed"
          maxLength={30}
          editable={editable && Boolean(system.isCustom)}
          onChange={(name, contested) =>
            name ? editPlanet(planet, { name }, contested) : undefined
          }
        />
      </header>
      <div className="cls-badges">
        <Inline
          label="Type"
          className="cls-badge"
          value={planetType(planet)}
          placeholder="Type"
          editable={editable}
          onChange={(type, contested) =>
            editPlanet(planet, { customType: type || null }, contested)
          }
        />
        <span className="cls-holder cls-tone">
          <i aria-hidden="true" />
          {faction.label}
        </span>
      </div>
      {system.planets.length > 1 && (
        <button
          type="button"
          className="cls-link"
          onClick={() => choose({ kind: 'system', id: system.id })}
        >
          See the {system.name} system
        </button>
      )}
      <LockNote target={{ kind: 'system', id: system.id }} />
      <hr />
      <div className="cls-specs">
        {WORLD_LISTS.map((list) => (
          <SpecRow key={list} planet={planet} list={list} editable={editable} />
        ))}
      </div>
      {editable && (
        <>
          {/* A system has one marker, and its first planet gives it its colour. */}
          {system.planets[0]?.id === planet.id && (
            <>
              <hr />
              <PlanetColor planet={planet} system={system} />
            </>
          )}
          <hr />
          <Section title="Surface Design">
            <div className="cls-row">
              {hasPlanetModel(planet.id) ? (
                <em>Uses a bundled 3D model.</em>
              ) : (
                <>
                  <button type="button" className="cls-button" onClick={() => designPlanet(planet)}>
                    <Palette aria-hidden="true" />
                    {planet.appearance ? 'Edit Design' : 'Design Surface'}
                  </button>
                  {planet.appearance && (
                    <button
                      type="button"
                      className="cls-link"
                      onClick={() => editPlanet(planet, { appearance: null })}
                    >
                      Reset surface
                    </button>
                  )}
                </>
              )}
            </div>
          </Section>
        </>
      )}
      <hr />
      <Section
        title="Faction Control"
        action={
          editable && (
            <button type="button" className="cls-link" onClick={() => setSharing(!sharing)}>
              {sharing ? 'Done' : 'Edit Influence'}
            </button>
          )
        }
      >
        {editable && sharing ? <ControlEditor planet={planet} /> : <Shares planet={planet} />}
      </Section>
      <hr />
      <Section title="Planetary Record">
        <Description planet={planet} editable={editable} />
      </Section>
      <hr />
      <Section title="Points of Interest">
        <ListSpot planet={planet} list="notable" editable={editable}>
          <Places items={planet.notable ?? []} editable={editable} />
        </ListSpot>
      </Section>
      {alert && (
        <p className="cls-alert" data-kind={planet.type}>
          {alert}
        </p>
      )}
    </div>
  );
}

function PlanetColor({ planet, system }: { planet: Planet; system: StarSystem }) {
  const factionColor = useFactionStore((s) => s.getFactionMarkerColor);
  return (
    <Section title="Planet Color">
      <div className="cls-row">
        <input
          type="color"
          aria-label="Planet color"
          value={systemMarkerColor(system, factionColor).toLowerCase()}
          onChange={(e) => editPlanet(planet, { customColor: e.target.value })}
        />
        <small>{planet.customColor ? 'Custom' : 'Default'}</small>
        {planet.customColor && (
          <button
            type="button"
            className="cls-link"
            onClick={() => editPlanet(planet, { customColor: null })}
          >
            Reset
          </button>
        )}
      </div>
    </Section>
  );
}

function Shares({ planet }: { planet: Planet }) {
  return (
    <ul className="cls-shares">
      {useHolders(planet).map(({ id, label, share, barColor }) => (
        <li key={id} style={{ ['--tone' as string]: barColor }}>
          <i aria-hidden="true" />
          <span>{label}</span>
          <div aria-hidden="true">
            <b style={{ width: `${share}%` }} />
          </div>
          <strong className="cls-tone">{share}%</strong>
        </li>
      ))}
    </ul>
  );
}

const LONG_RECORD = 160;

function Description({ planet, editable }: { planet: Planet; editable: boolean }) {
  const [open, setOpen] = useState(false);
  const record = writtenRecord(planet.description);
  const long = record.length > LONG_RECORD;
  return (
    <div className="cls-record" data-clamped={long && !open ? '' : undefined}>
      <Inline
        label="Planetary record"
        long
        value={record}
        placeholder={editable ? 'Write about this place' : 'No planetary records on file.'}
        editable={editable}
        onChange={(description, contested) => editPlanet(planet, { description }, contested)}
      />
      {long && (
        <button type="button" className="cls-link" onClick={() => setOpen(!open)}>
          {open ? 'Collapse' : 'Read Full Record'}
        </button>
      )}
    </div>
  );
}

function Places({ items, editable }: { items: string[]; editable: boolean }) {
  if (!items.length) {
    return <em>{editable ? 'Click to register locations...' : 'No surface data available.'}</em>;
  }
  return (
    <span className="cls-places">
      {items.map((place, i) => (
        <span key={`${i}-${place}`}>
          <i aria-hidden="true">{String(i + 1).padStart(2, '0')}</i>
          {place}
        </span>
      ))}
    </span>
  );
}

function SystemInfo({ system }: { system: StarSystem }) {
  const faction = useFaction(system.faction);
  const places = systemNotables(system);
  return (
    <div className="cls-stack" style={{ ['--tone' as string]: faction.barColor }}>
      <header className="cls-plain">
        <PanelHeading focusKey={system.id}>{system.name}</PanelHeading>
      </header>
      <Badges label={faction.label} custom={Boolean(system.isCustom)} />
      <hr className="cls-divider" />
      <LockNote target={{ kind: 'system', id: system.id }} />
      <dl className="cls-grid">
        {systemFacts(system).map(({ label, values }) => (
          <Row key={label} label={label}>
            {values.join(', ')}
          </Row>
        ))}
      </dl>
      {system.description && <p>{writtenRecord(system.description)}</p>}
      <Section title={count(system.planets.length, 'Planet')}>
        <ul className="cls-planets">
          {system.planets.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => choose({ kind: 'system', id: system.id, planetId: p.id })}
              >
                {p.name}
                <small>{planetType(p)}</small>
              </button>
            </li>
          ))}
        </ul>
      </Section>
      {places.length > 0 && (
        <Section title="Notable Locations">
          <span className="cls-chips">
            {places.map((place, i) => (
              <span key={`${i}-${place}`}>{place}</span>
            ))}
          </span>
        </Section>
      )}
    </div>
  );
}

function Badges({ label, custom }: { label: string; custom: boolean }) {
  return (
    <div className="cls-badges">
      <span className="cls-badge" data-kind="faction">
        {label}
      </span>
      {custom && (
        <span className="cls-badge" data-kind="custom">
          Custom
        </span>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function FleetInfo({ fleet, editable }: { fleet: Fleet; editable: boolean }) {
  const faction = useFaction(fleet.faction);
  const { filled, total, label } = strength(fleet);
  const vessels = count(fleet.shipCount, 'Vessel');
  return (
    <div className="cls-stack" style={{ ['--tone' as string]: faction.barColor }}>
      <header className="cls-plain">
        <i aria-hidden="true" />
        <h2>{fleet.name}</h2>
      </header>
      <Badges label={faction.label} custom={Boolean(fleet.isCustom)} />
      <hr className="cls-divider" />
      <LockNote target={targetOf({ kind: 'fleet', fleet })} />
      {editable ? (
        <div className="cls-grid">
          <dl>
            <Row label="Name">
              <Inline
                label="Name"
                value={fleet.name}
                placeholder="Fleet Name"
                maxLength={30}
                editable
                onChange={(name, contested) =>
                  name ? editFleet(fleet, { name }, contested) : undefined
                }
              />
            </Row>
            <Row label="Commander">
              <Inline
                label="Commander"
                value={fleet.commander ?? ''}
                placeholder="Unknown Commander"
                maxLength={40}
                editable
                onChange={(name, contested) =>
                  editFleet(fleet, { commander: name || undefined }, contested)
                }
              />
            </Row>
            <Row label="Ships">{vessels}</Row>
          </dl>
          <FactionSelect
            value={fleet.faction}
            onChange={(id) => editFleet(fleet, { faction: id })}
          />
          <LeadShipSelect
            label="Model"
            value={fleet.modelType}
            onChange={(modelType) => editFleet(fleet, { modelType })}
          />
          {fleet.flagship && (
            <dl>
              <Row label="Flagship">{fleet.flagship}</Row>
            </dl>
          )}
        </div>
      ) : (
        <dl className="cls-grid">
          <Row label="Ship Count">{vessels}</Row>
          <Row label="Faction">{faction.label}</Row>
          <Row label="Model">{shipName(fleet.modelType)}</Row>
          {fleet.flagship && <Row label="Flagship">{fleet.flagship}</Row>}
          {fleet.commander && <Row label="Commander">{fleet.commander}</Row>}
        </dl>
      )}
      {(editable || Boolean(fleet.composition?.length)) && (
        <Section title="Fleet Composition">
          {editable ? <FleetShipsFields fleet={fleet} /> : <Ships fleet={fleet} />}
        </Section>
      )}
      <Section title="Fleet Strength">
        <div className="cls-strength" role="img" aria-label={`${filled} of ${total}`}>
          {Array.from({ length: total }, (_, i) => (
            <i key={i} data-on={i < filled ? '' : undefined} />
          ))}
        </div>
        <small className="cls-force">{label}</small>
      </Section>
    </div>
  );
}

function Ships({ fleet }: { fleet: Fleet }) {
  const entries: FleetShipEntry[] = fleet.composition ?? [];
  const keys = shipKeys(entries);
  const faction = useFaction(fleet.faction);
  return (
    <ul className="cls-ships">
      {entries.map((ship, i) => (
        <li key={keys[i]}>
          {ship.isCustomEntry || !ship.modelType ? (
            <FactionIcon faction={{ ...faction, id: fleet.faction }} />
          ) : (
            <i aria-hidden="true">{ship.modelType.slice(0, 3)}</i>
          )}
          <span>
            {ship.name || 'Unnamed ship'}
            <small>{ship.shipClass}</small>
          </span>
          <b>{Number.isFinite(ship.quantity) ? ship.quantity.toLocaleString('en-US') : '?'}</b>
        </li>
      ))}
    </ul>
  );
}

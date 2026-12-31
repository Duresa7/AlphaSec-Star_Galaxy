import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, Maximize2, Move, Trash2 } from 'lucide-react';
import type { Fleet, Planet, StarSystem } from '@/types';
import { useRole } from '@/hooks/useRole';
import { shipCatalog, shipName } from '@/data/shipCatalog';
import { moveLabel, remove, startMoving, targetOf, wholeSystem } from '../core/actions';
import { LockNote } from '../core/LockNote';
import {
  fleetFacts,
  planetAlert,
  planetFacts,
  planetType,
  systemFacts,
  systemNotables,
} from '../core/describe';
import {
  ControlEditor,
  Facts,
  FleetShipsFields,
  LeadShipSelect,
  LookEditor,
  MarkerSizeOf,
  NotablePlacesField,
  PlanetWorldFields,
} from '../core/editors';
import { editFleet, editPlanet } from '../core/edits';
import { FactionIcon } from '../core/FactionIcon';
import { FactionSelect, PanelHeading } from '../core/fields';
import { useFaction } from '../core/hooks';
import {
  backToMap,
  choose,
  factionOf,
  idOf,
  isCloseUp,
  isCustom,
  type Resolved,
} from '../core/selection';
import { Sheet } from '../core/Sheet';
import { count, writtenRecord } from '../core/text';
import { EdgeTag, Picture, Shares, ShipEntry, Sign, Strength } from '../upclose/parts';
import { numberOf, useRoster } from '../upclose/roster';
import { closeUpTargets, pointsAt, useMark } from '../upclose/targets';
import { useDress } from '../upclose/tone';
import { Chips, Fold, Inline, LongText } from './inline';
import './datapad.css';

/*
 * The datapad you hold while you look at something up close. Its case shows who made it, and it has
 * two or three pages, on keys along the bottom.
 */

interface Page {
  name: string;
  content: ReactNode;
}

interface PadProps {
  resolved: Resolved;
  /** In pixels. A phone has a sheet of its own size instead. */
  width?: number;
  sheet?: { heights: number[]; snap: number; onSnap: (at: number) => void };
  onBack: () => void;
}

export function Datapad(props: PadProps) {
  const { resolved } = props;
  const { isAdmin } = useRole();
  const id = idOf(resolved);
  if (resolved.kind === 'fleet') {
    const admin = isAdmin && Boolean(resolved.fleet.isCustom);
    return <FleetPad key={id} {...props} fleet={resolved.fleet} admin={admin} />;
  }
  if (resolved.kind === 'planet') {
    const { planet, system } = resolved;
    return <PlanetPad key={id} {...props} planet={planet} system={system} admin={isAdmin} />;
  }
  return <SystemPad key={id} {...props} system={resolved.system} />;
}

/* ── The thing itself ────────────────────────────────────── */

function Pad({
  resolved,
  width,
  sheet,
  onBack,
  head,
  pages,
  tip,
}: PadProps & { head: ReactNode; pages: Page[]; tip: boolean }) {
  const reduce = useReducedMotion();
  const dress = useDress(factionOf(resolved));
  const [chosen, setPage] = useState(0);
  // Whoever can no longer edit has one page less.
  const at = Math.min(chosen, pages.length - 1);
  const screen = useRef<HTMLDivElement>(null);
  const keys = useRef<HTMLDivElement>(null);
  const ids = useId();
  useLayoutEffect(() => {
    screen.current?.scrollTo(0, 0);
  }, [at]);

  // A ship picked in the picture is looked up in the list.
  const { key, from } = useMark(closeUpTargets);
  const list = resolved.kind === 'fleet' ? pages.findIndex((p) => p.name === 'Ships') : -1;
  useEffect(() => {
    if (!key || from !== 'view' || closeUpTargets.picked !== key || list < 0) return;
    setPage(list);
    const frame = requestAnimationFrame(() =>
      screen.current
        ?.querySelector(`[data-spot="${CSS.escape(key)}"]`)
        ?.scrollIntoView({ block: 'nearest' }),
    );
    return () => cancelAnimationFrame(frame);
  }, [key, from, list]);

  // Whoever goes back with the keyboard goes on from the map.
  useLayoutEffect(() => {
    const pad = screen.current?.parentElement;
    return () => {
      if (isCloseUp() || !pad?.contains(document.activeElement)) return;
      document.querySelector<HTMLElement>('.map-surface')?.focus({ preventScroll: true });
    };
  }, []);

  const turn = (to: number) => {
    setPage(to);
    keys.current?.querySelectorAll('button')[to]?.focus();
  };
  const body = (
    <>
      <div className="pad-top" aria-hidden="true">
        <Sign faction={factionOf(resolved)} />
        <Lettering seed={resolved.kind} />
        <i />
      </div>
      <div className="pad-screen" ref={screen} data-window="">
        <div className="pad-bar">
          <button type="button" className="up-key" onClick={onBack}>
            <ArrowLeft aria-hidden="true" />
            Galaxy
          </button>
          {tip && <span>Click text to edit it</span>}
        </div>
        <LockNote target={targetOf(resolved)} />
        <div className="pad-head">{head}</div>
        <div
          className="pad-page"
          key={at}
          role="tabpanel"
          id={`${ids}page`}
          aria-labelledby={`${ids}${at}`}
        >
          {pages[at].content}
        </div>
      </div>
      <div
        ref={keys}
        className="pad-keys"
        role="tablist"
        aria-label="Pages"
        onKeyDown={(e) => {
          const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
          if (!step) return;
          e.preventDefault();
          turn((at + step + pages.length) % pages.length);
        }}
      >
        {pages.map(({ name }, i) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`${ids}${i}`}
            aria-controls={`${ids}page`}
            aria-selected={at === i}
            tabIndex={at === i ? 0 : -1}
            onClick={() => setPage(i)}
          >
            {name}
          </button>
        ))}
      </div>
    </>
  );
  if (sheet) {
    return (
      <>
        {resolved.kind !== 'system' && sheet.snap === 0 && (
          <div className="up pad-tag" {...dress} data-bottom="">
            <div style={{ bottom: sheet.heights[0] }}>
              <EdgeTag resolved={resolved} />
            </div>
          </div>
        )}
        <div className="up pad-hold" {...dress}>
          <Sheet
            className="mod-sheet pad"
            label="Details"
            heights={sheet.heights}
            snap={Math.min(sheet.snap, sheet.heights.length - 1)}
            onSnap={sheet.onSnap}
            onDismiss={onBack}
          >
            {body}
          </Sheet>
        </div>
      </>
    );
  }
  return (
    <motion.aside
      className="up pad"
      aria-label="Details"
      data-case=""
      {...dress}
      style={{ ...dress.style, width }}
      initial={{ opacity: 0, transform: reduce ? 'none' : 'translateX(36px)' }}
      animate={{ opacity: 1, transform: reduce ? 'none' : 'translateX(0px)' }}
      exit={{
        opacity: 0,
        transform: reduce ? 'none' : 'translateX(20px)',
        transition: { duration: 0.16, ease: [0.23, 1, 0.32, 1] },
      }}
      transition={{ duration: 0.26, ease: [0.23, 1, 0.32, 1] }}
    >
      {body}
    </motion.aside>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="pad-row">
      <h3>{label}</h3>
      {children}
    </section>
  );
}

/**
 * A choice from a list that reads as plain words until it is pressed. It stays open while the
 * keyboard goes through the list, and closes when it is left.
 */
function Choice({
  label,
  value,
  editable,
  className,
  children,
  field,
}: {
  label: string;
  value: string;
  editable: boolean;
  className: string;
  /** What is shown. */
  children: ReactNode;
  /** What it is picked with. */
  field: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  useEffect(() => {
    if (editing) holder.current?.querySelector('select')?.focus();
    else if (returning.current) button.current?.focus();
    returning.current = false;
  }, [editing]);
  if (!editable) return <p className={className}>{children}</p>;
  if (!editing) {
    return (
      <button
        ref={button}
        type="button"
        className={`${className} pad-choice`}
        aria-label={`${label}: ${value}. Edit`}
        onClick={() => setEditing(true)}
      >
        {children}
      </button>
    );
  }
  return (
    <div
      ref={holder}
      className="pad-choosing"
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setEditing(false)}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' && e.key !== 'Enter') return;
        e.preventDefault();
        e.stopPropagation();
        returning.current = true;
        setEditing(false);
      }}
    >
      {field}
    </div>
  );
}

const Side = ({ faction: id }: { faction: string }) => {
  const faction = useFaction(id);
  return (
    <>
      <FactionIcon faction={faction} />
      <span>{faction.label}</span>
    </>
  );
};

/** Where it is on the map, and everything that can be done with that. */
function OnTheMap({ resolved, admin }: { resolved: Resolved; admin: boolean }) {
  const whole = wholeSystem(resolved);
  return (
    <div className="pad-actions">
      <div>
        <button type="button" className="up-key" onClick={backToMap}>
          <Maximize2 aria-hidden="true" />
          See it on the map
        </button>
        {admin && (
          <button type="button" className="up-key" onClick={() => startMoving(resolved)}>
            <Move aria-hidden="true" />
            {moveLabel(resolved)}
          </button>
        )}
      </div>
      {admin && <MarkerSizeOf resolved={resolved} />}
      {admin && isCustom(resolved) && (
        <button type="button" className="up-key pad-delete" onClick={() => remove(resolved)}>
          <Trash2 aria-hidden="true" />
          Delete {whole ? `the ${whole}` : `this ${resolved.kind}`}
        </button>
      )}
    </div>
  );
}

/** Whoever cannot edit needs no page for one button. */
const withMap = (pages: Page[], resolved: Resolved): Page[] => [
  ...pages,
  { name: 'On the map', content: <OnTheMap resolved={resolved} admin /> },
];

/* ── A fleet ─────────────────────────────────────────────── */

const SHOWN = 3;

function FleetPad({ fleet, admin, ...pad }: PadProps & { fleet: Fleet; admin: boolean }) {
  const { isAdmin } = useRole();
  const faction = useFaction(fleet.faction);
  const roster = useRoster(fleet);
  const { key: marked } = useMark(closeUpTargets);
  const lead = roster.find((e) => e.leads);
  const others = roster.filter((e) => e !== lead);
  const leadName = shipName(fleet.modelType);
  const catalog = shipCatalog.find((s) => s.modelType === fleet.modelType);
  const flagship = fleetFacts(fleet).filter((f) => f.label === 'Flagship');
  const overview = (
    <>
      <Row label="Commander">
        <Inline
          label="Commander"
          className="pad-value"
          value={fleet.commander ?? ''}
          placeholder={admin ? 'Add a commander' : 'Unknown'}
          editable={admin}
          maxLength={40}
          onChange={(v, contested) => editFleet(fleet, { commander: v || undefined }, contested)}
        />
      </Row>
      <Row label="Strength">
        <Strength fleet={fleet} />
      </Row>
      {flagship.length > 0 && <Facts facts={flagship} />}
      <div
        className="pad-lead"
        data-lit={marked === null || marked === fleet.modelType ? '' : undefined}
        {...pointsAt(closeUpTargets, fleet.modelType)}
      >
        <Picture still={catalog?.still ?? null} shipClass={catalog?.shipClass ?? ''} />
        <Row label="Lead ship">
          <Choice
            label="Lead ship"
            value={leadName}
            editable={admin}
            className="pad-value"
            field={
              <LeadShipSelect
                value={fleet.modelType}
                onChange={(modelType) => editFleet(fleet, { modelType })}
              />
            }
          >
            <span>{leadName}</span>
          </Choice>
          {lead && <small>{`${numberOf(lead.quantity)} in this fleet`}</small>}
        </Row>
      </div>
      <section className="pad-few">
        <header>
          <h3>
            <b>{numberOf(fleet.shipCount)}</b> {fleet.shipCount === 1 ? 'ship' : 'ships'} in total
          </h3>
        </header>
        {others.length > 0 && (
          <ul>
            {others.slice(0, SHOWN).map((entry) => (
              <li key={entry.key}>
                <ShipEntry entry={entry} targets={closeUpTargets} compact />
              </li>
            ))}
          </ul>
        )}
        {others.length > SHOWN && (
          <p className="p-hint">{count(others.length - SHOWN, 'other kind')} on the next page</p>
        )}
      </section>
      {!isAdmin && <OnTheMap resolved={pad.resolved} admin={false} />}
    </>
  );
  const ships = (
    <Fold
      title="Ships"
      editable={admin}
      summary={
        roster.length ? (
          <ul className="pad-ships">
            {roster.map((entry) => (
              <li key={entry.key}>
                <ShipEntry entry={entry} targets={closeUpTargets} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="p-empty">
            {fleet.shipCount
              ? `${count(fleet.shipCount, 'ship')} in total, with no list of which.`
              : 'No ships in this fleet yet.'}
          </p>
        )
      }
    >
      <FleetShipsFields fleet={fleet} />
    </Fold>
  );
  const pages = [
    { name: 'Overview', content: overview },
    { name: 'Ships', content: ships },
  ];
  return (
    <Pad
      {...pad}
      tip={admin}
      head={
        <>
          <h2 className="sr-only">{fleet.name}</h2>
          <Inline
            label="Name"
            className="pad-name"
            value={fleet.name}
            placeholder="Unnamed"
            maxLength={30}
            editable={admin}
            onChange={(name, contested) =>
              name ? editFleet(fleet, { name }, contested) : undefined
            }
          />
          <Choice
            label="Faction"
            value={faction.label}
            editable={admin}
            className="pad-side"
            field={
              <FactionSelect
                value={fleet.faction}
                onChange={(id) => editFleet(fleet, { faction: id })}
              />
            }
          >
            <Side faction={fleet.faction} />
          </Choice>
        </>
      }
      pages={isAdmin ? withMap(pages, pad.resolved) : pages}
    />
  );
}

/* ── A planet ────────────────────────────────────────────── */

function PlanetPad({
  planet,
  system,
  admin,
  ...pad
}: PadProps & { planet: Planet; system: StarSystem; admin: boolean }) {
  const alert = planetAlert(planet);
  const pages = [
    {
      name: 'Overview',
      content: (
        <>
          {alert && <p className="in-alert">{alert}</p>}
          <Fold
            title="Who controls it"
            editable={admin}
            summary={<Shares planet={planet} targets={closeUpTargets} />}
          >
            <ControlEditor planet={planet} />
          </Fold>
          <Row label="Record">
            <LongText
              label="Planetary record"
              value={writtenRecord(planet.description)}
              placeholder={admin ? 'Write about this place' : 'Nothing has been written yet.'}
              editable={admin}
              onChange={(description, contested) => editPlanet(planet, { description }, contested)}
            />
          </Row>
          {!admin && <OnTheMap resolved={pad.resolved} admin={false} />}
        </>
      ),
    },
    {
      name: 'The world',
      content: (
        <>
          <Fold
            title="The world"
            editable={admin}
            summary={<Facts facts={planetFacts(planet, system)} />}
          >
            <div className="in-stack">
              <PlanetWorldFields planet={planet} />
            </div>
          </Fold>
          <Fold
            title="Points of interest"
            editable={admin}
            summary={<Chips items={planet.notable ?? []} />}
          >
            <NotablePlacesField planet={planet} />
          </Fold>
          {admin && (
            <section className="in-block">
              <header>
                <h3>Look</h3>
              </header>
              <LookEditor planet={planet} system={system} />
            </section>
          )}
        </>
      ),
    },
  ];
  return (
    <Pad
      {...pad}
      tip={admin}
      head={
        <>
          <h2 className="sr-only">{planet.name}</h2>
          <Inline
            label="Name"
            className="pad-name"
            value={planet.name}
            placeholder="Unnamed"
            maxLength={30}
            editable={admin && Boolean(system.isCustom)}
            onChange={(name, contested) =>
              name ? editPlanet(planet, { name }, contested) : undefined
            }
          />
          <div className="in-by">
            <p className="pad-side">
              <Side faction={planet.faction} />
            </p>
            <Inline
              label="Type"
              value={planetType(planet)}
              placeholder="Type"
              editable={admin}
              onChange={(v, contested) => editPlanet(planet, { customType: v || null }, contested)}
            />
          </div>
          {system.planets.length > 1 && (
            <button
              type="button"
              className="p-link"
              onClick={() => choose({ kind: 'system', id: system.id })}
            >
              Back to the {system.name} system
            </button>
          )}
        </>
      }
      pages={admin ? withMap(pages, pad.resolved) : pages}
    />
  );
}

/* ── A system of several planets ─────────────────────────── */

function SystemPad({ system, ...pad }: PadProps & { system: StarSystem }) {
  const { isAdmin: admin } = useRole();
  const { key: marked } = useMark(closeUpTargets);
  const pages = [
    {
      name: 'Overview',
      content: (
        <>
          <section className="in-block">
            <header>
              <h3>{count(system.planets.length, 'planet')}</h3>
            </header>
            <ul className="pad-planets">
              {system.planets.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    data-lit={marked === p.id ? '' : undefined}
                    onClick={() => choose({ kind: 'system', id: system.id, planetId: p.id })}
                    {...pointsAt(closeUpTargets, p.id)}
                  >
                    <span>{p.name}</span>
                    <small>{planetType(p)}</small>
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <Row label="Record">
            <LongText
              label="Description"
              value={writtenRecord(system.description)}
              placeholder="Nothing has been written yet."
              editable={false}
              onChange={() => {}}
            />
          </Row>
          {!admin && <OnTheMap resolved={pad.resolved} admin={false} />}
        </>
      ),
    },
    {
      name: 'The system',
      content: (
        <>
          <Facts facts={systemFacts(system)} />
          <Row label="Points of interest">
            <Chips items={systemNotables(system)} />
          </Row>
        </>
      ),
    },
  ];
  return (
    <Pad
      {...pad}
      tip={false}
      head={
        <>
          <PanelHeading focusKey={system.id}>{system.name}</PanelHeading>
          <p className="pad-side">
            <Side faction={system.faction} />
          </p>
        </>
      }
      pages={admin ? withMap(pages, pad.resolved) : pages}
    />
  );
}

/* ── Lettering ───────────────────────────────────────────── */

/**
 * Marks as you see them on the edge of a panel. They are made up, say nothing and are hidden from
 * screen readers: whatever matters is written out in words.
 */
const MARKS = [
  'M1 1h6v4H3v4',
  'M1 9V1h6M4 5h3',
  'M1 1v8h6V4',
  'M1 1h6L1 9h6',
  'M7 1H1v8M4 5l3 4',
  'M1 5h6M4 1v8',
  'M1 9l3-8 3 8',
  'M1 1h6v8M1 5v4',
];
const LETTERS = 10;

function Lettering({ seed }: { seed: string }) {
  let n = [...seed].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) >>> 0, 7);
  const picked = Array.from({ length: LETTERS }, () => {
    n = (Math.imul(n, 1103515245) + 12345) >>> 0;
    return MARKS[(n >>> 17) % MARKS.length];
  });
  return (
    <svg className="pad-letters" viewBox={`0 0 ${LETTERS * 11} 10`} aria-hidden="true">
      {picked.map((d, i) => (
        <path key={i} d={d} transform={`translate(${i * 11} 0)`} />
      ))}
    </svg>
  );
}

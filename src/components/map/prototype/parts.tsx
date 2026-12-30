import { useState, type ReactNode } from 'react';
import { ArrowLeft, Maximize2, Move, Trash2, X } from 'lucide-react';
import type { Fleet } from '@/types';
import { shipCatalog } from '@/data/shipCatalog';
import { moveLabel, remove, startMoving, wholeSystem } from '../core/actions';
import { strength } from '../core/describe';
import { FleetShipsFields, LeadShipSelect, MarkerSizeOf } from '../core/editors';
import { editFleet } from '../core/edits';
import { FactionIcon } from '../core/FactionIcon';
import { FactionSelect, IconButton } from '../core/fields';
import { useFaction } from '../core/hooks';
import { backToMap, factionOf, isCustom, type Resolved } from '../core/selection';
import { Inline } from '../modern/Modern';
import { count, useRoster } from './fleetHooks';

/* What a fleet shows and does, once. Each direction arranges and dresses it. */

export function FleetName({ fleet, admin }: { fleet: Fleet; admin: boolean }) {
  return (
    <>
      <h2 className="sr-only">{fleet.name}</h2>
      <Inline
        label="Name"
        className="sv-name"
        value={fleet.name}
        placeholder="Unnamed"
        maxLength={30}
        editable={admin}
        onChange={(name, contested) => name && editFleet(fleet, { name }, contested)}
      />
    </>
  );
}

/** Which side it is on. For admins, pressing it opens the list of factions right there. */
export function Side({ fleet, admin }: { fleet: Fleet; admin: boolean }) {
  const faction = useFaction(fleet.faction);
  const [editing, setEditing] = useState(false);
  if (editing && admin) {
    return (
      <div
        className="sv-side-edit"
        onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setEditing(false)}
      >
        <FactionSelect value={fleet.faction} onChange={(id) => editFleet(fleet, { faction: id })} />
      </div>
    );
  }
  const shown = (
    <>
      <FactionIcon faction={faction} />
      <span>{faction.label}</span>
    </>
  );
  return admin ? (
    <button
      type="button"
      className="sv-side sv-editable"
      aria-label={`Faction: ${faction.label}. Edit`}
      onClick={() => setEditing(true)}
    >
      {shown}
    </button>
  ) : (
    <p className="sv-side">{shown}</p>
  );
}

export function Commander({ fleet, admin }: { fleet: Fleet; admin: boolean }) {
  return (
    <Inline
      label="Commander"
      className="sv-value"
      value={fleet.commander ?? ''}
      placeholder={admin ? 'Add a commander' : 'Unknown'}
      editable={admin}
      maxLength={40}
      onChange={(v, contested) => editFleet(fleet, { commander: v || undefined }, contested)}
    />
  );
}

export function LeadShip({ fleet, admin }: { fleet: Fleet; admin: boolean }) {
  const [editing, setEditing] = useState(false);
  const name = shipCatalog.find((s) => s.modelType === fleet.modelType)?.name ?? 'Unknown ship';
  if (editing && admin) {
    return (
      <div
        className="sv-side-edit"
        onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setEditing(false)}
      >
        <LeadShipSelect
          value={fleet.modelType}
          onChange={(modelType) => editFleet(fleet, { modelType })}
        />
      </div>
    );
  }
  return admin ? (
    <button
      type="button"
      className="sv-value sv-editable"
      aria-label={`Lead ship: ${name}. Edit`}
      onClick={() => setEditing(true)}
    >
      {name}
    </button>
  ) : (
    <p className="sv-value">{name}</p>
  );
}

export function Strength({ fleet }: { fleet: Fleet }) {
  const { filled, total, label } = strength(fleet);
  return (
    <div className="sv-strength">
      <div role="img" aria-label={`Strength ${filled} of ${total}`}>
        {Array.from({ length: total }, (_, i) => (
          <i key={i} data-on={i < filled ? '' : undefined} />
        ))}
      </div>
      <span>{label}</span>
    </div>
  );
}

/** Up to three kinds of ships, close to them, where the full list is out of sight. */
export function Tags({ fleet, bottom }: { fleet: Fleet; bottom?: number }) {
  const shown = useRoster(fleet).filter((e) => e.type);
  return (
    <ul className="sv-tags" style={{ bottom }}>
      {shown.slice(0, 3).map((e) => (
        <li key={e.key} data-ship={e.type} data-from="top">
          <b>{count(e.quantity)}</b> {e.name}
        </li>
      ))}
    </ul>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="sv-row">
      <h3>{label}</h3>
      {children}
    </div>
  );
}

/** The heading over the ships, with the switch between reading and changing them. */
export function ShipsBlock({
  fleet,
  admin,
  children,
}: {
  fleet: Fleet;
  admin: boolean;
  children: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <section className="sv-ships">
      <header>
        <h3>Ships</h3>
        <b>{fleet.shipCount.toLocaleString('en-US')} in total</b>
        {admin && (
          <button
            type="button"
            className="p-link"
            aria-label={editing ? 'Finish editing ships' : 'Edit ships'}
            onClick={() => setEditing(!editing)}
          >
            {editing ? 'Done' : 'Edit'}
          </button>
        )}
      </header>
      {editing && admin ? (
        <div className="sv-ships-edit">
          <FleetShipsFields fleet={fleet} />
        </div>
      ) : (
        children
      )}
    </section>
  );
}

export function Back({ onBack, onClose }: { onBack: () => void; onClose: () => void }) {
  return (
    <div className="sv-back">
      <button type="button" className="sv-key" onClick={onBack}>
        <ArrowLeft aria-hidden="true" />
        Galaxy
      </button>
      <IconButton label="Close" onClick={onClose}>
        <X aria-hidden="true" />
      </IconButton>
    </div>
  );
}

export function Actions({ resolved, admin }: { resolved: Resolved; admin: boolean }) {
  const whole = wholeSystem(resolved);
  return (
    <div className="sv-actions">
      <div>
        <button type="button" className="sv-key" onClick={backToMap}>
          <Maximize2 aria-hidden="true" />
          See it on the map
        </button>
        {admin && (
          <button type="button" className="sv-key" onClick={() => startMoving(resolved)}>
            <Move aria-hidden="true" />
            {moveLabel(resolved)}
          </button>
        )}
      </div>
      {admin && <MarkerSizeOf resolved={resolved} />}
      {admin && isCustom(resolved) && (
        <button type="button" className="sv-key sv-delete" onClick={() => remove(resolved)}>
          <Trash2 aria-hidden="true" />
          Delete {whole ? `the ${whole}` : `this ${resolved.kind}`}
        </button>
      )}
    </div>
  );
}

/** The faction's own sign, large, as the mark of whoever built the thing. */
export function Sign({ resolved }: { resolved: Resolved }) {
  return <FactionIcon faction={useFaction(factionOf(resolved))} className="sv-sign" large />;
}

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
export function Marks({ seed, length = 9 }: { seed: string; length?: number }) {
  let n = [...seed].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) >>> 0, 7);
  const picked = Array.from({ length }, () => {
    n = (Math.imul(n, 1103515245) + 12345) >>> 0;
    return MARKS[(n >>> 17) % MARKS.length];
  });
  return (
    <svg
      className="sv-marks"
      viewBox={`0 0 ${length * 11} 10`}
      style={{ width: length * 8.25, height: 7.5 }}
      aria-hidden="true"
    >
      {picked.map((d, i) => (
        <path key={i} d={d} transform={`translate(${i * 11} 0)`} />
      ))}
    </svg>
  );
}

import type { Fleet, Planet } from '@/types';
import { strength } from '../core/describe';
import { FactionIcon } from '../core/FactionIcon';
import { useFaction, useHolders } from '../core/hooks';
import type { Resolved } from '../core/selection';
import { ClassSign } from './ClassSign';
import { numberOf, shipLabel, type RosterEntry } from './roster';
import { closeUpTargets, holderKey, pointsAt, useMark, usePicked, type Targets } from './targets';

/* What a ship view shows, once. Modern lays it out on a datapad, Console across its desk. */

/** How strong a fleet is, as a word and as a row of lights. */
export function Strength({ fleet }: { fleet: Fleet }) {
  const { filled, total, label } = strength(fleet);
  return (
    <div className="up-strength">
      <div role="img" aria-label={`Strength ${filled} of ${total}`}>
        {Array.from({ length: total }, (_, i) => (
          <i key={i} data-on={i < filled ? '' : undefined} />
        ))}
      </div>
      <span>{label}</span>
    </div>
  );
}

export const Picture = ({ still, shipClass }: Pick<RosterEntry, 'still' | 'shipClass'>) => (
  <span className="up-picture">
    {still ? (
      <img src={still} alt="" width={432} height={264} />
    ) : (
      <ClassSign shipClass={shipClass} />
    )}
  </span>
);

/**
 * One kind of ship. Pointing at it, or picking it, points out its ships in the picture. One that is
 * not in the picture says why instead.
 */
export function ShipEntry({
  entry,
  targets,
  compact = false,
}: {
  entry: RosterEntry;
  targets: Targets;
  /** Leaves out what the whole list says. */
  compact?: boolean;
}) {
  const { key: marked } = useMark(targets);
  const picked = usePicked(targets);
  const { type, name, shipClass, quantity, leads, absent } = entry;
  const body = (
    <>
      <Picture still={entry.still} shipClass={shipClass} />
      <b data-unknown={Number.isFinite(quantity) ? undefined : ''}>{numberOf(quantity)}</b>
      <span className="up-name">
        {name}
        {!compact && <small>{leads ? `${shipClass}, leads the fleet` : shipClass}</small>}
        {!compact && absent && <small>{absent}</small>}
      </span>
    </>
  );
  if (!type) return <div className="up-entry">{body}</div>;
  return (
    <button
      type="button"
      className="up-entry"
      aria-pressed={picked === type}
      aria-label={`${numberOf(quantity)} ${name}, ${shipClass}${leads ? ', leads the fleet' : ''}. Point out`}
      data-lit={marked === type || (marked === null && leads) ? '' : undefined}
      onClick={() => targets.pick(type)}
      {...pointsAt(targets, type)}
    >
      {body}
    </button>
  );
}

/** Who holds how much of a planet. Each row points at its part of the ring on the table. */
export function Shares({ planet, targets }: { planet: Planet; targets: Targets }) {
  const rows = useHolders(planet);
  const { key: marked } = useMark(targets);
  const picked = usePicked(targets);
  return (
    <div className="up-shares">
      <div className="p-control-strip" aria-hidden="true">
        {rows.map(({ id, share, barColor }) => (
          <span key={id} style={{ flexGrow: share, background: barColor }} />
        ))}
      </div>
      <ul>
        {rows.map((row, i) => {
          const key = holderKey(row.id);
          return (
            <li key={row.id}>
              <button
                type="button"
                className="up-share"
                aria-pressed={picked === key}
                aria-label={`${row.label}, ${row.share}%. Point out`}
                data-lit={marked === key || (marked === null && i === 0) ? '' : undefined}
                onClick={() => targets.pick(key)}
                {...pointsAt(targets, key)}
              >
                <FactionIcon faction={row} />
                <span>{row.label}</span>
                <b>{row.share}%</b>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Stands on the edge of a panel whose list is out of sight, folded away or further down on a phone,
 * and says what the line leads to.
 */
export function EdgeTag({ resolved }: { resolved: Exclude<Resolved, { kind: 'system' }> }) {
  return resolved.kind === 'fleet' ? (
    <FleetTag fleet={resolved.fleet} />
  ) : (
    <PlanetTag planet={resolved.planet} />
  );
}

function FleetTag({ fleet }: { fleet: Fleet }) {
  const type = useMark(closeUpTargets).key ?? fleet.modelType;
  return (
    <p className="up-edge" data-spot={type} data-from="top">
      {type === fleet.modelType && <small>Lead ship</small>}
      {shipLabel(fleet, type)}
    </p>
  );
}

function PlanetTag({ planet }: { planet: Planet }) {
  const { key } = useMark(closeUpTargets);
  const holders = useHolders(planet);
  const { id, label, share } = holders.find((h) => holderKey(h.id) === key) ?? holders[0];
  return (
    <p className="up-edge" data-spot={holderKey(id)} data-from="top">
      <small>Controlled by</small>
      {label}, {share}%
    </p>
  );
}

/** The faction's own sign, large, as the mark of whoever built the thing. */
export function Sign({ faction }: { faction: string }) {
  return <FactionIcon faction={useFaction(faction)} className="up-sign" large />;
}

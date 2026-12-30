import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Fleet } from '@/types';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { Facts } from '../core/editors';
import { fleetFacts } from '../core/describe';
import { useIsPhone } from '../core/hooks';
import { factionOf, useCloseUp, type Resolved } from '../core/selection';
import { useDirection, type Staged } from './direction';
import { Lines } from './Lines';
import {
  count,
  pointsAt,
  useArrived,
  useBuilderTone,
  useOpenAtOnce,
  useRoster,
  useTone,
} from './fleetHooks';
import { Row, Strength, Tags } from './parts';
import { Switcher } from './Switcher';
import './prototype.css';

/** The same three ideas in the desk. Without `readout` it is what lies over the view. */
export default function ConsoleView({
  resolved,
  readout,
  folded = false,
}: {
  resolved: Resolved | null;
  readout?: Staged;
  folded?: boolean;
}) {
  if (readout) {
    return resolved?.kind === 'fleet' ? (
      <Readout fleet={resolved.fleet} direction={readout} />
    ) : null;
  }
  return <Over resolved={resolved} folded={folded} />;
}

function Over({ resolved, folded }: { resolved: Resolved | null; folded: boolean }) {
  const direction = useDirection();
  const closeUp = useCloseUp();
  const builder = useGalaxyUIStore((s) => s.builder);
  useOpenAtOnce();
  useBuilderTone(direction, builder?.draft.faction ?? (resolved && factionOf(resolved)));
  return (
    <>
      {closeUp && resolved?.kind === 'fleet' && direction === 'targeting' && (
        <DeskLines fleet={resolved.fleet} resolved={resolved} folded={folded} />
      )}
      {(closeUp || builder) && <Switcher />}
    </>
  );
}

/**
 * The lines come out of the desk. Where its list of ships is out of sight, folded away or further
 * down on a phone, the ships stand on the edge of the desk.
 */
function DeskLines({
  fleet,
  resolved,
  folded,
}: {
  fleet: Fleet;
  resolved: Resolved;
  folded: boolean;
}) {
  const phone = useIsPhone();
  const [edge, setEdge] = useState<Element | null>(null);
  useEffect(() => setEdge(document.querySelector('.con-plates')), []);
  const tone = useTone(factionOf(resolved));
  const arrived = useArrived(resolved);
  return (
    <div className="sv" data-view="targeting" style={tone}>
      {(folded || phone) &&
        edge &&
        createPortal(
          <div className="sv sv-on-desk" data-view="targeting" style={tone}>
            <Tags fleet={fleet} />
          </div>,
          edge,
        )}
      <Lines on={arrived} />
    </div>
  );
}

function Readout({ fleet, direction }: { fleet: Fleet; direction: Staged }) {
  const roster = useRoster(fleet);
  const phone = useIsPhone();
  const tone = useTone(fleet.faction);
  const facts = fleetFacts(fleet).filter((f) => f.label !== 'Ships');
  return (
    <div
      className="sv sv-desk"
      data-view={direction}
      data-window=""
      style={{ ...tone, ['--kinds' as string]: roster.length }}
    >
      <section className="sv-desk-who">
        <Facts facts={facts} />
        <Row label="Strength">
          <Strength fleet={fleet} />
        </Row>
      </section>
      <ul className="sv-desk-ships" aria-label={`Ships, ${count(fleet.shipCount)} in total`}>
        {roster.map((e) => (
          <li
            key={e.key}
            data-ship={direction === 'targeting' && !phone ? (e.type ?? undefined) : undefined}
            data-from="top"
            {...pointsAt(e.type)}
          >
            {direction === 'datapad' && e.still && (
              <img src={e.still} alt="" width={432} height={264} />
            )}
            <b>{count(e.quantity)}</b>
            <span>
              {e.name}
              <small>{e.leads ? `${e.shipClass}, leads the fleet` : e.shipClass}</small>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

import type { Fleet } from '@/types';
import { fleetFacts } from '../core/describe';
import { Facts } from '../core/editors';
import { ShipEntry, Strength } from '../upclose/parts';
import { useRoster } from '../upclose/roster';
import { closeUpTargets } from '../upclose/targets';
import './readout.css';

/** A fleet across the desk: who commands it, and beside that every kind of ship it has. */
export function FleetReadout({ fleet }: { fleet: Fleet }) {
  const roster = useRoster(fleet);
  return (
    <div className="con-fleet" style={{ ['--kinds' as string]: roster.length || 1 }}>
      <section className="con-fleet-who" aria-label="Command">
        <Facts facts={fleetFacts(fleet)} />
        <div className="con-power">
          <span>Strength</span>
          <Strength fleet={fleet} />
        </div>
      </section>
      {roster.length ? (
        <ul aria-label="Ships">
          {roster.map((entry) => (
            <li key={entry.key}>
              <ShipEntry entry={entry} targets={closeUpTargets} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="p-empty">No ship list yet.</p>
      )}
    </div>
  );
}

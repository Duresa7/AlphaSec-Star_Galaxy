import { useState, type ReactNode } from 'react';
import type { Fleet } from '@/types';
import { useRole } from '@/hooks/useRole';
import { useGalaxyUIStore } from '@/store/galaxyUIStore';
import { factionOf, useCloseUp, type Resolved } from '../core/selection';
import { Sheet } from '../core/Sheet';
import { PlanetPanel } from '../modern/Modern';
import { useDirection, type Staged } from './direction';
import {
  count,
  pointsAt,
  useArrived,
  useBuilderTone,
  useOpenAtOnce,
  useRoster,
  useTone,
  useWide,
  type RosterEntry,
} from './fleetHooks';
import { Lines } from './Lines';
import {
  Actions,
  Back,
  Commander,
  FleetName,
  LeadShip,
  Marks,
  Row,
  ShipsBlock,
  Side,
  Sign,
  Strength,
  Tags,
} from './parts';
import { Switcher } from './Switcher';
import './prototype.css';

interface SheetSize {
  heights: number[];
  snap: number;
  onSnap: (at: number) => void;
}
interface ViewProps {
  resolved: Resolved;
  sheet: SheetSize | null;
  onBack: () => void;
  onClose: () => void;
}
type FleetProps = ViewProps & { fleet: Fleet; admin: boolean };

export default function ShipView({
  staged,
  resolved,
  ...props
}: Omit<ViewProps, 'resolved'> & { staged: Staged | null; resolved: Resolved | null }) {
  const closeUp = useCloseUp();
  const direction = useDirection();
  const builder = useGalaxyUIStore((s) => s.builder);
  useOpenAtOnce();
  useBuilderTone(direction, builder?.draft.faction ?? (resolved && factionOf(resolved)));
  return (
    <>
      {staged && resolved && <Stage key={staged} staged={staged} resolved={resolved} {...props} />}
      {(closeUp || builder) && <Switcher />}
    </>
  );
}

function Stage({ staged, ...props }: ViewProps & { staged: Staged }) {
  const { resolved } = props;
  const { isAdmin } = useRole();
  const tone = useTone(factionOf(resolved));
  const arrived = useArrived(resolved);
  const fleet = resolved.kind === 'fleet' ? resolved.fleet : null;
  const common = { ...props, admin: isAdmin && Boolean(fleet?.isCustom) };
  const View = { targeting: Targeting, holotable: Holotable, datapad: Datapad }[staged];
  return (
    <div
      className="sv"
      data-view={staged}
      data-make={makeOf(factionOf(resolved))}
      data-arrived={arrived ? '' : undefined}
      style={tone}
    >
      <div className="sv-tint" aria-hidden="true" />
      {fleet ? (
        <View key={fleet.id} {...common} fleet={fleet} />
      ) : (
        <PlanetView staged={staged} {...props} admin={isAdmin} />
      )}
      {staged === 'targeting' && fleet && <Lines on={arrived} />}
    </div>
  );
}

/** Who built it. Factions people made themselves share one plain make in their own colour. */
const makeOf = (faction: string) =>
  ({ galactic_republic: 'republic', sith_empire: 'sith', hutt_cartel: 'hutt' })[faction] ?? 'plain';

/** On a phone everything goes into the sheet people know, dressed the same way. */
function InSheet({
  sheet,
  onClose,
  children,
}: Pick<ViewProps, 'sheet' | 'onClose'> & { children: ReactNode }) {
  if (!sheet) return children;
  return (
    <Sheet
      className="mod-sheet sv-sheet"
      label="Details"
      heights={sheet.heights}
      snap={Math.min(sheet.snap, sheet.heights.length - 1)}
      onSnap={sheet.onSnap}
      onDismiss={onClose}
    >
      <div className="sv-sheet-body">{children}</div>
    </Sheet>
  );
}

/* ── 1. A targeting computer ─────────────────────────────── */

function Callout({ entry, tied }: { entry: RosterEntry; tied: boolean }) {
  return (
    <li
      className="sv-callout"
      data-ship={(tied && entry.type) || undefined}
      {...pointsAt(entry.type)}
    >
      <b>{count(entry.quantity)}</b>
      <span>
        {entry.name}
        <small>{entry.leads ? `${entry.shipClass}, leads the fleet` : entry.shipClass}</small>
      </span>
    </li>
  );
}

function Targeting({ fleet, resolved, admin, sheet, onBack, onClose }: FleetProps) {
  const wide = useWide();
  const roster = useRoster(fleet);
  const callouts = roster.length ? (
    <ul data-window="">
      {roster.map((entry) => (
        <Callout key={entry.key} entry={entry} tied={!sheet} />
      ))}
    </ul>
  ) : (
    <p className="p-empty">No ship list yet.</p>
  );
  const plate = (
    <section className="sv-plate" aria-label="Fleet">
      <header>
        <Sign resolved={resolved} />
        <div>
          <FleetName fleet={fleet} admin={admin} />
          <Side fleet={fleet} admin={admin} />
        </div>
      </header>
      <Row label="Commander">
        <Commander fleet={fleet} admin={admin} />
      </Row>
      <Row label="Strength">
        <Strength fleet={fleet} />
      </Row>
      <Row label="Lead ship">
        <LeadShip fleet={fleet} admin={admin} />
      </Row>
    </section>
  );
  if (sheet) {
    return (
      <>
        {sheet.snap === 0 && <Tags fleet={fleet} bottom={sheet.heights[0] + 10} />}
        <InSheet sheet={sheet} onClose={onClose}>
          <Back onBack={onBack} onClose={onClose} />
          {plate}
          <ShipsBlock fleet={fleet} admin={admin}>
            {callouts}
          </ShipsBlock>
          <Actions resolved={resolved} admin={admin} />
        </InSheet>
      </>
    );
  }
  return (
    <>
      <div className="sv-scope" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>
      {wide && plate}
      <aside
        className="sv-column"
        data-window=""
        data-all={wide ? undefined : ''}
        aria-label="Details"
      >
        <Back onBack={onBack} onClose={onClose} />
        {!wide && plate}
        <ShipsBlock fleet={fleet} admin={admin}>
          {callouts}
        </ShipsBlock>
        <Actions resolved={resolved} admin={admin} />
      </aside>
    </>
  );
}

/* ── 2. A holotable ──────────────────────────────────────── */

function Holotable({ fleet, resolved, admin, sheet, onBack, onClose }: FleetProps) {
  const wide = useWide();
  const roster = useRoster(fleet);
  const who = (
    <section className="sv-slate" data-side="left" aria-label="Fleet">
      <Marks seed={fleet.id} length={12} />
      <FleetName fleet={fleet} admin={admin} />
      <Side fleet={fleet} admin={admin} />
      <Row label="Commander">
        <Commander fleet={fleet} admin={admin} />
      </Row>
      <Row label="Strength">
        <Strength fleet={fleet} />
      </Row>
      <Row label="Lead ship">
        <LeadShip fleet={fleet} admin={admin} />
      </Row>
    </section>
  );
  const what = (
    <>
      <ShipsBlock fleet={fleet} admin={admin}>
        {roster.length ? (
          <ul>
            {roster.map((e) => (
              <li key={e.key} className="sv-line-up" {...pointsAt(e.type)}>
                <span>
                  {e.name}
                  <small>{e.shipClass}</small>
                </span>
                <b>{count(e.quantity)}</b>
              </li>
            ))}
          </ul>
        ) : (
          <p className="p-empty">No ship list yet.</p>
        )}
      </ShipsBlock>
      <Actions resolved={resolved} admin={admin} />
    </>
  );
  if (sheet) {
    return (
      <InSheet sheet={sheet} onClose={onClose}>
        <Back onBack={onBack} onClose={onClose} />
        {who}
        {what}
      </InSheet>
    );
  }
  return (
    <>
      {wide && who}
      <aside
        className="sv-slate"
        data-side="right"
        data-all={wide ? undefined : ''}
        aria-label="Details"
      >
        <Back onBack={onBack} onClose={onClose} />
        {!wide && who}
        {what}
      </aside>
    </>
  );
}

/* ── 3. A datapad ────────────────────────────────────────── */

const PAGES = ['Overview', 'Ships', 'On the map'] as const;

function Pad({
  resolved,
  sheet,
  onBack,
  onClose,
  keys,
  children,
}: ViewProps & { keys?: ReactNode; children: ReactNode }) {
  const body = (
    <>
      <div className="sv-pad-top" aria-hidden="true">
        <Sign resolved={resolved} />
        <Marks seed={resolved.kind} length={10} />
        <i />
      </div>
      <div className="sv-screen">
        <Back onBack={onBack} onClose={onClose} />
        {children}
      </div>
      {keys}
    </>
  );
  return sheet ? (
    <InSheet sheet={sheet} onClose={onClose}>
      {body}
    </InSheet>
  ) : (
    <aside className="sv-pad" aria-label="Details">
      {body}
    </aside>
  );
}

const Picture = ({ entry }: { entry: RosterEntry }) =>
  entry.still ? (
    <img src={entry.still} alt="" width={432} height={264} />
  ) : (
    <span className="sv-no-picture">No picture</span>
  );

function Datapad({ fleet, admin, ...view }: FleetProps) {
  const roster = useRoster(fleet);
  const [page, setPage] = useState<(typeof PAGES)[number]>('Overview');
  const pages = admin ? PAGES : PAGES.slice(0, 2);
  const lead = roster.find((e) => e.leads);
  return (
    <Pad
      {...view}
      keys={
        <div className="sv-pages" role="tablist" aria-label="Pages">
          {pages.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={page === name}
              onClick={() => setPage(name)}
            >
              {name}
            </button>
          ))}
        </div>
      }
    >
      <div className="sv-id">
        <FleetName fleet={fleet} admin={admin} />
        <Side fleet={fleet} admin={admin} />
      </div>
      <div className="sv-page" key={page} role="tabpanel" aria-label={page}>
        {page === 'Overview' && (
          <>
            <Row label="Commander">
              <Commander fleet={fleet} admin={admin} />
            </Row>
            <Row label="Strength">
              <Strength fleet={fleet} />
            </Row>
            <div className="sv-lead">
              {lead?.still && <img src={lead.still} alt="" width={432} height={264} />}
              <Row label="Lead ship">
                <LeadShip fleet={fleet} admin={admin} />
              </Row>
            </div>
            <section className="sv-few">
              <header>
                <b>{count(fleet.shipCount)}</b> ships in total
                <button type="button" className="p-link" onClick={() => setPage('Ships')}>
                  See them all
                </button>
              </header>
              <ul>
                {roster.slice(0, 3).map((e) => (
                  <li key={e.key}>
                    <Picture entry={e} />
                    <b>{count(e.quantity)}</b>
                    <span>{e.name}</span>
                  </li>
                ))}
              </ul>
            </section>
            {!admin && <Actions resolved={view.resolved} admin={false} />}
          </>
        )}
        {page === 'Ships' && (
          <ShipsBlock fleet={fleet} admin={admin}>
            {roster.length ? (
              <ul className="sv-cards">
                {roster.map((e) => (
                  <li key={e.key}>
                    <Picture entry={e} />
                    <span>
                      {e.name}
                      <small>{e.leads ? `${e.shipClass}, leads the fleet` : e.shipClass}</small>
                    </span>
                    <b>{count(e.quantity)}</b>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="p-empty">No ship list yet.</p>
            )}
          </ShipsBlock>
        )}
        {page === 'On the map' && <Actions resolved={view.resolved} admin={admin} />}
      </div>
    </Pad>
  );
}

/* ── How an opened planet would follow ───────────────────── */

function PlanetView({ staged, admin, ...view }: ViewProps & { staged: Staged; admin: boolean }) {
  const { resolved, sheet, onBack, onClose } = view;
  if (resolved.kind !== 'planet') return null;
  const body = (
    <>
      <div className="sv-planet">
        <PlanetPanel planet={resolved.planet} system={resolved.system} admin={admin} />
      </div>
      <Actions resolved={resolved} admin={admin} />
    </>
  );
  if (staged === 'datapad') return <Pad {...view}>{body}</Pad>;
  if (sheet) {
    return (
      <InSheet sheet={sheet} onClose={onClose}>
        <Back onBack={onBack} onClose={onClose} />
        {body}
      </InSheet>
    );
  }
  return (
    <>
      {staged === 'targeting' && (
        <div className="sv-scope" data-planet="" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
      )}
      <aside
        className={staged === 'targeting' ? 'sv-column' : 'sv-slate'}
        data-side="right"
        aria-label="Details"
      >
        <Back onBack={onBack} onClose={onClose} />
        {body}
      </aside>
    </>
  );
}

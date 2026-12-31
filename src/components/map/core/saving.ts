import { useMemo, type MouseEvent } from 'react';
import type { Clash, Fleet, FleetShipEntry, Holding, MapConflict, PendingChange } from '@/types';
import { useFactionStore } from '@/store/factionStore';
import { SESSION_ERROR, useGalaxyDataStore } from '@/store/galaxyDataStore';
import { askToDiscard } from './actions';
import { sharesOf } from '@/utils/factionControl';
import { shipKey } from '@/utils/fleetComposition';
import { whyLocked } from '@/store/mapLocks';
import { count, unknownFaction } from './text';

const FIELD_WORDS: Record<string, string> = {
  position: 'position',
  markerSize: 'marker size',
  factionControl: 'faction control',
  nativeInhabitants: 'inhabitants',
  notable: 'points of interest',
  appearance: 'surface',
  customColor: 'marker colour',
  customType: 'type',
  shipCount: 'ships',
  composition: 'ships',
  modelType: 'lead ship',
  description: 'record',
  major: 'major place',
};

/** "climate, marker size", or what happened to the whole thing. */
export function changeSummary({ kind, change, fields }: PendingChange) {
  if (kind === 'timeline') return 'changed';
  if (change === 'created') return 'new';
  if (change === 'deleted') return 'deleted';
  return [...new Set(fields.map((f) => FIELD_WORDS[f] ?? f))].join(', ') || 'edited';
}

export const changeName = ({ kind, name }: Pick<PendingChange, 'kind' | 'name'>) =>
  kind === 'timeline' ? 'Year' : name;

export interface SavingAction {
  label: string;
  run: () => void;
  primary?: boolean;
}

export interface SavingState {
  tone: 'ready' | 'busy' | 'bad' | 'warn';
  title: string;
  detail: string;
  /** Empty while there is something more pressing than the list of changes. */
  changes: PendingChange[];
  canUndo: boolean;
  busy: boolean;
  actions: SavingAction[];
}

/**
 * For the bar of unsaved work. Pressing it leaves the cursor in the field, so the bar cannot change
 * shape between press and release and put another button under the pointer. The click then finishes
 * the edit, so it counts what was just typed.
 */
export const finishTypingFirst = {
  onMouseDown: (e: MouseEvent) => e.preventDefault(),
  onClickCapture: () => {
    const field = document.activeElement;
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.blur();
  },
};

/** Hands someone their own version of a planet or fleet before it leaves the map. */
function downloadDraft({ kind, id, name, savedCopy }: MapConflict) {
  const { systems, fleets } = useGalaxyDataStore.getState();
  const draft = savedCopy ?? (kind === 'system' ? systems : fleets).find((item) => item.id === id);
  if (!draft) return;
  const json = JSON.stringify({ ...draft, stored: undefined }, null, 2);
  const link = document.createElement('a');
  link.download = `${name}.json`;
  link.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  link.click();
  URL.revokeObjectURL(link.href);
}

/** Names for things that can look the same, each with as many of its details as it takes. */
function tellApart(details: Map<string, string[]>) {
  const nameOf = (all: string[], n: number) =>
    n > 1 ? `${all[0]} (${all.slice(1, n).join(', ')})` : all[0];
  return new Map(
    [...details].map(([key, own]) => {
      const others = [...details].filter(([other]) => other !== key).map(([, all]) => all);
      let n = 1;
      while (n < own.length && others.some((all) => nameOf(all, n) === nameOf(own, n))) n++;
      return [key, nameOf(own, n)];
    }),
  );
}

/** "3 Wasp instead of an unknown number", where that number has no name after it. */
const insteadOf = (mine: string, theirs: string) =>
  `${mine} instead of ${theirs.replace(/ of$/, '')}`;

/** "70% Neutral instead of 20%", for every entry that is not the same in both. */
function differences(
  mine: Map<string, string>,
  theirs: Map<string, string>,
  details: Map<string, string[]>,
) {
  const names = tellApart(details);
  return [...names].flatMap(([key, name]) => {
    const [ours, others] = [mine.get(key) ?? 'no', theirs.get(key) ?? 'none'];
    return mine.get(key) === theirs.get(key) ? [] : [insteadOf(`${ours} ${name}`, others)];
  });
}

function describeHolders({ planet, mine, theirs }: Extract<Clash, { about: 'holders' }>) {
  const { getFactionById } = useFactionStore.getState();
  const labelOf = (id: string) => getFactionById(id)?.label ?? unknownFaction(id);
  const ids = [
    ...new Set([...sharesOf(mine), ...sharesOf(theirs)].map(([id]) => id)),
    ...[mine.faction, theirs.faction],
  ];
  const details = new Map(ids.map((id) => [id, [labelOf(id), id]]));
  const percent = (holding: Holding) =>
    new Map(sharesOf(holding).map(([id, share]) => [id, `${share}%`]));
  const shares = differences(percent(mine), percent(theirs), details).join(', ');
  if (mine.faction === theirs.faction) {
    return `Keeping yours replaces the shares they gave ${planet}: ${shares}.`;
  }
  const names = tellApart(details);
  const control = `Keeping yours puts ${names.get(mine.faction)} in control of ${planet} instead of ${names.get(theirs.faction)}`;
  return shares ? `${control}, with ${shares}.` : `${control}.`;
}

type Ships = Pick<Fleet, 'composition' | 'shipCount'>;

/** What can tell a ship from another, the shortest first. */
const detailsOf = (ship: FleetShipEntry) => [
  ship.name || ship.catalogId,
  ship.shipClass || 'no class',
  ship.isCustomEntry ? 'added by hand' : ship.catalogId,
];
const numberOf = ({ quantity }: Pick<FleetShipEntry, 'quantity'>) =>
  Number.isFinite(quantity) ? String(quantity) : 'an unknown number of';

function describeNumbers({ ships }: Extract<Clash, { about: 'numbers' }>) {
  const names = tellApart(new Map(ships.map(({ mine }) => [shipKey(mine), detailsOf(mine)])));
  const list = ships.map(({ mine, theirs }) =>
    insteadOf(`${numberOf(mine)} ${names.get(shipKey(mine))}`, numberOf(theirs)),
  );
  return `Keeping yours leaves ${list.join(', ')}.`;
}

function describeShips({ mine, theirs }: { mine: Ships; theirs: Ships }) {
  const both = [...(mine.composition ?? []), ...(theirs.composition ?? [])];
  const details = new Map(both.map((ship) => [shipKey(ship), detailsOf(ship)]));
  // An old list can hold the same ship more than once.
  const numbers = ({ composition = [] }: Ships) => {
    const found = new Map<string, string[]>();
    for (const ship of composition) {
      found.set(shipKey(ship), [...(found.get(shipKey(ship)) ?? []), numberOf(ship)].sort());
    }
    return new Map([...found].map(([key, all]) => [key, all.join(' and ')]));
  };
  const total = ({ composition, shipCount }: Ships) =>
    `${count(shipCount, 'ship')}${composition?.length || !shipCount ? '' : ' without a list'}`;
  const list = [
    ...differences(numbers(mine), numbers(theirs), details),
    ...(total(mine) === total(theirs) ? [] : [`${total(mine)} in all instead of ${total(theirs)}`]),
  ];
  return `Keeping yours replaces their ships${list.length ? `: ${list.join(', ')}` : ''}.`;
}

/**
 * What keeping one's own does to something that only one of two people can have decided. The first
 * words already say what is lost, and then everything that differs is named.
 */
function describeClash(clash: Clash) {
  if (clash.about === 'look')
    return `Keeping yours replaces the new look they gave ${clash.planet}.`;
  if (clash.about === 'numbers') return describeNumbers(clash);
  return clash.about === 'ships' ? describeShips(clash) : describeHolders(clash);
}

/** The ways a shared map can disagree with someone's own changes. */
function describeConflict(conflict: MapConflict, deleting: boolean) {
  const { resolveConflict } = useGalaxyDataStore.getState();
  const name = changeName(conflict);
  const keepCopy = { label: 'Download mine', run: () => downloadDraft(conflict) };
  const theirs = (label: string, primary = false): SavingAction => ({
    label,
    primary,
    run: () => resolveConflict(conflict, 'remote'),
  });
  const mine = (label: string): SavingAction => ({
    label,
    primary: true,
    run: () => resolveConflict(conflict, 'local'),
  });
  if (conflict.collision) {
    return {
      title: `${name} clashes with something already shared`,
      detail: 'Both were given the same ID, so yours cannot be saved. Download it to keep a copy.',
      actions: [keepCopy, theirs('Use the shared one', true)],
    };
  }
  if (conflict.deleted) {
    return {
      title: `Someone else deleted ${name}`,
      detail: 'It is gone from the shared map, and saving cannot bring it back.',
      actions: [keepCopy, theirs('Let it go', true)],
    };
  }
  if (conflict.unsure) {
    return {
      title: `${name} may have been saved already`,
      detail:
        'The last try got no answer, and it is not on the shared map now. Either it never arrived, or someone deleted it since. Place it again only if it should be there.',
      actions: [keepCopy, theirs('Leave it out'), mine('Place it again')],
    };
  }
  if (deleting) {
    return {
      title: `Someone else changed ${name}, which you deleted`,
      detail: 'Deleting it now also removes their newer version.',
      actions: [theirs('Bring theirs back'), mine('Delete it anyway')],
    };
  }
  return {
    title: `Someone else also changed ${name}`,
    detail: conflict.clashes?.length
      ? `${conflict.clashes.map(describeClash).join(' ')} Any other changes of yours go on top of theirs.`
      : 'Keeping yours puts your changes on top of their newer version.',
    actions: [theirs('Use theirs'), mine('Keep mine')],
  };
}

const RENEWING =
  'Your sign-in could not be renewed just now. The map comes back by itself, usually within a minute.';

/** Why the map is not there, for the screen that takes its place. */
export function useLoadProblem() {
  const loadError = useGalaxyDataStore((s) => s.loadError);
  const detail =
    loadError === SESSION_ERROR ? RENEWING : 'The shared planets and fleets did not arrive.';
  return `${detail} Nothing that was saved is lost.`;
}

const summaryOf = (changes: PendingChange[]) =>
  changes.map((c) => `${changeName(c)}: ${changeSummary(c)}`).join('. ');

/** Everything about unsaved work, in the words all looks use. Null when there is none. */
export function useSaving(): SavingState | null {
  const changes = useGalaxyDataStore((s) => s.pendingChanges);
  const canUndo = useGalaxyDataStore((s) => s.canUndo);
  const conflicts = useGalaxyDataStore((s) => s.conflicts);
  const isLoading = useGalaxyDataStore((s) => s.isLoading);
  const writeError = useGalaxyDataStore((s) => s.writeError);
  const loadError = useGalaxyDataStore((s) => s.loadError);

  return useMemo((): SavingState | null => {
    const { saveAllChanges, initializeData, dismissWriteError } = useGalaxyDataStore.getState();
    const base = { changes: [], canUndo: false, busy: false };
    if (loadError) {
      const detail = changes.length
        ? 'Saving is paused. Your changes are still here.'
        : 'What you see may be out of date.';
      return {
        ...base,
        tone: 'bad',
        title: 'Lost the shared map',
        detail: loadError === SESSION_ERROR ? `${detail} ${RENEWING}` : detail,
        actions: [{ label: 'Try again', primary: true, run: () => void initializeData() }],
      };
    }
    const [conflict] = conflicts;
    if (conflict) {
      const deleting = changes.some(
        (c) => c.kind === conflict.kind && c.id === conflict.id && c.change === 'deleted',
      );
      const { title, detail, actions } = describeConflict(conflict, deleting);
      const left =
        conflicts.length > 1
          ? `Saving waits for this and ${count(conflicts.length - 1, 'more choice')}.`
          : changes.length
            ? 'Saving waits for your choice.'
            : '';
      return { ...base, tone: 'warn', title, detail: `${detail} ${left}`.trim(), actions };
    }
    if (!changes.length) {
      if (!writeError) return null;
      return {
        ...base,
        tone: 'bad',
        title: 'That did not work',
        detail: writeError,
        actions: [{ label: 'Close', run: dismissWriteError }],
      };
    }
    const open = changes.filter((c) => !c.lock);
    const checking = changes.filter((c) => c.lock === 'checking');
    const waits = checking.map(whyLocked).join(' ');
    if (!open.length) {
      // There is nothing to press. It ends by itself.
      const saving = checking.length < changes.length;
      return {
        ...base,
        changes,
        tone: saving ? 'busy' : 'bad',
        title: saving ? 'Saving' : `${count(checking.length, 'change')} being checked`,
        detail: waits || summaryOf(changes),
        busy: true,
        actions: saving
          ? [
              { label: 'Discard', run: askToDiscard },
              { label: 'Saving…', primary: true, run: () => {} },
            ]
          : [],
      };
    }
    return {
      changes,
      canUndo,
      busy: isLoading,
      tone: writeError || waits ? 'bad' : 'ready',
      title: writeError
        ? `${count(open.length, 'change')} not saved`
        : count(open.length, 'unsaved change'),
      detail: [writeError ?? (waits ? '' : summaryOf(open)), waits].filter(Boolean).join(' '),
      actions: [
        { label: 'Discard', run: askToDiscard },
        {
          label: writeError ? 'Try again' : 'Save',
          primary: true,
          run: () => void saveAllChanges(),
        },
      ],
    };
  }, [changes, canUndo, conflicts, isLoading, writeError, loadError]);
}

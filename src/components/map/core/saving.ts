import { useMemo, type MouseEvent } from 'react';
import type { Clash, Fleet, Holding, MapConflict, PendingChange } from '@/types';
import { useFactionStore } from '@/store/factionStore';
import { SESSION_ERROR, useGalaxyDataStore } from '@/store/galaxyDataStore';
import { askToDiscard } from './actions';
import { sharesOf } from '@/utils/factionControl';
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

const AT_MOST = 3;

const first = (items: string[]) =>
  items.length > AT_MOST
    ? `${items.slice(0, AT_MOST - 1).join(', ')} and ${items.length - AT_MOST + 1} more`
    : items.join(', ');

function describeHolding(holding: Holding, inControl = '') {
  const { getFactionById } = useFactionStore.getState();
  const nameOf = (id: string) => getFactionById(id)?.label ?? unknownFaction(id);
  const shares = sharesOf(holding).map(([id, share]) => `${nameOf(id)} ${share}%`);
  return `${nameOf(holding.faction)}${inControl} (${first(shares) || 'no shares'})`;
}

function describeShips({ composition = [], shipCount }: Pick<Fleet, 'composition' | 'shipCount'>) {
  if (!composition.length) {
    return shipCount ? `${count(shipCount, 'ship')} without a list` : 'no ships';
  }
  const ships = composition.map(
    ({ name, catalogId, quantity }) =>
      `${Number.isFinite(quantity) ? quantity : 'an unknown number of'} ${name || catalogId}`,
  );
  return `${first(ships)} (${count(shipCount, 'ship')})`;
}

/**
 * What keeping one's own does to something that only one of two people can have decided. A small
 * screen cuts a long question off, so the first words already say what is lost.
 */
function describeClash(clash: Clash) {
  if (clash.about === 'look') {
    return `Keeping yours replaces the new look they gave ${clash.planet}.`;
  }
  if (clash.about === 'ships') {
    return `Keeping yours replaces their ships, ${describeShips(clash.theirs)}, with ${describeShips(clash.mine)}.`;
  }
  const { planet, mine, theirs } = clash;
  return `Keeping yours puts ${describeHolding(mine, ` in control of ${planet}`)} instead of ${describeHolding(theirs)}.`;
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

/** Everything about unsaved work, in the words both looks use. Null when there is none. */
export function useSaving(): SavingState | null {
  const changes = useGalaxyDataStore((s) => s.pendingChanges);
  const canUndo = useGalaxyDataStore((s) => s.canUndo);
  const conflicts = useGalaxyDataStore((s) => s.conflicts);
  const isWriting = useGalaxyDataStore((s) => s.isWriting);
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
    if (conflict && !isWriting) {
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
    const failed = Boolean(writeError) && !isWriting;
    return {
      changes,
      canUndo,
      busy: isWriting || isLoading,
      tone: isWriting ? 'busy' : failed ? 'bad' : 'ready',
      title: isWriting
        ? 'Saving'
        : failed
          ? `${count(changes.length, 'change')} not saved`
          : count(changes.length, 'unsaved change'),
      detail: failed
        ? (writeError ?? '')
        : changes.map((c) => `${changeName(c)}: ${changeSummary(c)}`).join('. '),
      actions: [
        { label: 'Discard', run: askToDiscard },
        {
          label: isWriting ? 'Saving…' : failed ? 'Try again' : 'Save',
          primary: true,
          run: () => void saveAllChanges(),
        },
      ],
    };
  }, [changes, canUndo, conflicts, isWriting, isLoading, writeError, loadError]);
}

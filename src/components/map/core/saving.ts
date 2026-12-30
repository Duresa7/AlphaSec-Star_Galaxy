import { useMemo } from 'react';
import type { MapConflict, PendingChange } from '@/types';
import { useGalaxyDataStore } from '@/store/galaxyDataStore';
import { askToDiscard } from './actions';
import { count } from './text';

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
  currentYear: 'year',
  current_year: 'year',
};

/** "climate, marker size", or what happened to the whole thing. */
export function changeSummary({ change, fields }: PendingChange) {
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
  /** Hidden while there is something more pressing than the list of changes. */
  changes: PendingChange[];
  canUndo: boolean;
  busy: boolean;
  actions: SavingAction[];
}

/** Hands someone their version of a planet or fleet that no longer exists on the shared map. */
function downloadDraft({ kind, id, name }: MapConflict) {
  const { systems, fleets } = useGalaxyDataStore.getState();
  const draft = (kind === 'system' ? systems : fleets).find((item) => item.id === id);
  if (!draft) return;
  const json = JSON.stringify({ ...draft, stored: undefined }, null, 2);
  const link = document.createElement('a');
  link.download = `${name}.json`;
  link.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  link.click();
  URL.revokeObjectURL(link.href);
}

/** Everything about unsaved work, in the words both looks use. Null when there is none. */
export function useSaving(): SavingState | null {
  const changes = useGalaxyDataStore((s) => s.pendingChanges);
  const canUndo = useGalaxyDataStore((s) => s.canUndo);
  const conflict = useGalaxyDataStore((s) => s.conflicts[0]);
  const isWriting = useGalaxyDataStore((s) => s.isWriting);
  const isLoading = useGalaxyDataStore((s) => s.isLoading);
  const writeError = useGalaxyDataStore((s) => s.writeError);
  const loadError = useGalaxyDataStore((s) => s.loadError);

  return useMemo(() => {
    const { resolveConflict, saveAllChanges, initializeData, dismissWriteError } =
      useGalaxyDataStore.getState();
    const base = { changes: [], canUndo: false, busy: false };
    if (loadError) {
      return {
        ...base,
        tone: 'bad',
        title: 'Lost the shared map',
        detail: 'Saving is paused. Your changes are still here.',
        busy: isLoading,
        actions: [{ label: 'Try again', primary: true, run: () => void initializeData() }],
      };
    }
    if (conflict && !isWriting) {
      const name = changeName(conflict);
      if (conflict.deleted) {
        return {
          ...base,
          tone: 'warn',
          title: `Someone else deleted ${name}`,
          detail: 'It is gone from the shared map, so your changes to it cannot be saved.',
          actions: [
            { label: 'Download my version', run: () => downloadDraft(conflict) },
            { label: 'Let it go', primary: true, run: () => resolveConflict(conflict, 'remote') },
          ],
        };
      }
      return {
        ...base,
        tone: 'warn',
        title: `Someone else also changed ${name}`,
        detail: 'Keeping yours replaces their version when you save.',
        actions: [
          { label: 'Use theirs', run: () => resolveConflict(conflict, 'remote') },
          { label: 'Keep mine', primary: true, run: () => resolveConflict(conflict, 'local') },
        ],
      };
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
    const save = () => void saveAllChanges();
    return {
      changes,
      canUndo,
      busy: isWriting || isLoading,
      tone: isWriting ? 'busy' : writeError ? 'bad' : 'ready',
      title: isWriting
        ? 'Saving'
        : writeError
          ? 'Could not save'
          : count(changes.length, 'unsaved change'),
      detail:
        writeError && !isWriting
          ? 'Nothing is lost. Your changes are still here.'
          : changes.map((c) => `${changeName(c)}: ${changeSummary(c)}`).join('. '),
      actions: [
        { label: 'Discard', run: askToDiscard },
        {
          label: isWriting ? 'Saving…' : writeError ? 'Try again' : 'Save',
          primary: true,
          run: save,
        },
      ],
    };
  }, [changes, canUndo, conflict, isWriting, isLoading, writeError, loadError]);
}


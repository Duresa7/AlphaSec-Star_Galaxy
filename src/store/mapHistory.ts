import type { Fleet, PendingChange, StarSystem } from '@/types';
import { keyOf, type Target } from './mapLocks';
import { changedParts, mergeWork, sameWork } from './mapMerge';

export type Value = StarSystem | Fleet | number | undefined;
export type Operation = {
  /** Quick repeats of the same one, such as a slider being dragged, are one step to undo. */
  repeats?: string;
  apply: (current: Value) => Value;
};
export interface Draft extends Target {
  before: Value;
  after: Value;
}
type Step = Draft & { repeats?: string; time: number };

/** An item that is being saved, from the moment it is sent until its outcome is known. */
export interface Lock extends Draft {
  state: NonNullable<PendingChange['lock']>;
  /** The shared version it was sent for. The server takes it for no other. */
  base: Value;
  /** Who sent it, as the sign-in server confirmed for this save. */
  author?: string;
  /** The shared version it became. */
  made?: Value;
  /** Why it is not known whether it arrived. */
  error?: unknown;
  /** Someone deleted it since. */
  deleted: boolean;
}

export function matches(a: Target, b: Target) {
  return a.kind === b.kind && a.id === b.id;
}

const nameOf = (item: StarSystem | Fleet | number) =>
  typeof item === 'number' ? 'Timeline' : item.name;

/** What there is to save. Nothing if it ends where it began. */
export function summarize({ kind, id, before, after }: Draft): PendingChange | undefined {
  const item = after ?? before;
  if (item === undefined || sameWork(before, after)) return;
  const change = after === undefined ? 'deleted' : before === undefined ? 'created' : 'edited';
  const parts = change === 'edited' ? changedParts(before, after) : [];
  return {
    ...{ kind, id, change, name: nameOf(item) },
    fields: [...new Set(parts.flatMap((part) => part.fields))],
  };
}

/**
 * The unsaved work of one person, step by step. Two things keep it simple:
 *
 * An item is locked while it is being saved. Nothing about it changes until the outcome is known,
 * so its steps are either all shared or all still here.
 *
 * Merging ends the history of an item. What is left is one step, from what is shared to what the
 * person made of it, so taking it back can only lead to what is shared.
 */
export class MapHistory {
  private steps: Step[] = [];
  private locks = new Map<string, Lock>();

  lock(target: Target) {
    return this.locks.get(keyOf(target));
  }

  get allLocks() {
    return [...this.locks.values()];
  }

  /** From here on it is being saved. */
  close(draft: Draft, base: Value) {
    this.seal();
    const lock: Lock = { ...draft, base, state: 'saving', deleted: false };
    this.locks.set(keyOf(draft), lock);
    return lock;
  }

  open(target: Target) {
    this.locks.delete(keyOf(target));
  }

  drafts() {
    const groups = new Map<string, Draft>();
    for (const { kind, id, before, after } of this.steps) {
      const draft = groups.get(keyOf({ kind, id }));
      if (draft) draft.after = after;
      else groups.set(keyOf({ kind, id }), { kind, id, before, after });
    }
    return [...groups.values()];
  }

  /** The next step is one of its own, whatever came before. */
  private seal() {
    const last = this.steps[this.steps.length - 1];
    if (last) delete last.repeats;
  }

  record(target: Target, before: Value, { apply, repeats }: Operation) {
    const after = apply(before);
    if (sameWork(before, after)) return false;
    const time = Date.now();
    const last = this.steps[this.steps.length - 1];
    // Repeated absolute values for the same control replace one another.
    // Drag previews are separate from commits and never enter the journal.
    if (repeats && last?.repeats === repeats && matches(last, target) && time - last.time <= 600) {
      before = last.before;
      this.steps.pop();
      // Dragged back to where it was, so there is nothing to take back either.
      if (sameWork(before, after)) return true;
    }
    this.steps.push({ ...target, repeats, before, after, time });
    return true;
  }

  private takeBack(at: number) {
    const step = at < 0 ? undefined : this.steps.splice(at, 1)[0];
    this.seal();
    return step;
  }

  /** The last thing that was done, apart from what is being saved. */
  private get lastOpen() {
    return this.steps.map((step) => !this.lock(step)).lastIndexOf(true);
  }

  get canUndo() {
    return this.lastOpen >= 0;
  }

  undo() {
    return this.takeBack(this.lastOpen);
  }

  /** The step that deleted this, as long as it is the last one about it. */
  private deletionOf(target: Target) {
    const at = this.steps.map((step) => matches(step, target)).lastIndexOf(true);
    return at >= 0 && this.steps[at].after === undefined && !this.lock(target) ? at : -1;
  }

  deleted(target: Target) {
    return this.deletionOf(target) >= 0;
  }

  /** Takes back a deletion from between other changes. Nothing else depends on it. */
  undoDeletion(target: Target) {
    return this.takeBack(this.deletionOf(target));
  }

  /** Gives up the work on these items, except for what is being saved. */
  discard(isGivenUp: (target: Target) => boolean) {
    this.steps = this.steps.filter((step) => this.lock(step) || !isGivenUp(step));
    this.seal();
  }

  /** The work on one item is shared, or no longer wanted. */
  forget(target: Target) {
    this.steps = this.steps.filter((step) => !matches(step, target));
    this.seal();
  }

  /** Puts the work on one item on top of this version, as one step. */
  rebase(target: Target, theirs: Value) {
    const own = this.steps.filter((step) => matches(step, target));
    if (!own.length) return;
    const { after } = own[own.length - 1];
    this.restart(target, theirs, mergeWork<Value>(own[0].before, after, theirs).value);
  }

  /** From here on, all the work on one item is one step between these two. */
  restart(target: Target, before: Value, after: Value) {
    const last = this.steps.map((step) => matches(step, target)).lastIndexOf(true);
    this.steps = this.steps.flatMap((step, i) => {
      if (!matches(step, target)) return step;
      return i === last && !sameWork(before, after) ? { ...step, before, after } : [];
    });
    this.seal();
  }

  clear() {
    this.steps = [];
    this.locks.clear();
  }
}

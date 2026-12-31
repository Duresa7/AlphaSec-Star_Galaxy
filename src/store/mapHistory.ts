import type { Fleet, PendingChange, StarSystem } from '@/types';
import { changedParts, mergeWork, sameWork } from './mapMerge';

export type Target = Pick<PendingChange, 'kind' | 'id'>;
export type Value = StarSystem | Fleet | number | undefined;
export type Operation = {
  /** Quick repeats of the same one, such as a slider being dragged, are one step to undo. */
  repeats?: string;
  apply: (current: Value) => Value;
};
type Step = Target & {
  repeats?: string;
  before: Value;
  after: Value;
  sequence: number;
  time: number;
};

export interface Draft extends Target {
  before: Value;
  after: Value;
  /** Of its last step. */
  sequence: number;
}

export const keyOf = ({ kind, id }: Target) => `${kind}:${id}`;

export function matches(a: Target, b: Target) {
  return a.kind === b.kind && a.id === b.id;
}

const nameOf = (item: StarSystem | Fleet | number) =>
  typeof item === 'number' ? 'Timeline' : item.name;

/**
 * What there is to save. Nothing if it ends where it began, unless an earlier save got no answer:
 * then the shared map can hold something else than it seems to.
 */
export function summarize(
  { kind, id, before, after }: Draft,
  sent?: Draft,
): PendingChange | undefined {
  if (!sent && sameWork(before, after)) return;
  const item = after ?? before ?? sent?.after;
  if (item === undefined) return;
  const change = after === undefined ? 'deleted' : before === undefined ? 'created' : 'edited';
  const parts = change === 'edited' ? changedParts(before, after) : [];
  return {
    ...{ kind, id, change, name: nameOf(item) },
    fields: [...new Set(parts.flatMap((part) => part.fields))],
    ...(sent && { unanswered: true }),
  };
}

/**
 * The unsaved work of one person, step by step. Two things keep it simple:
 *
 * Merging ends the history of an item. What is left is one step, from what is shared to what the
 * person made of it, so taking it back can only lead to what is shared.
 *
 * What a save without an answer has sent stays until it is known whether it arrived. Work goes on
 * after it, but nothing takes it back, because it may be on the shared map already.
 */
export class MapHistory {
  private steps: Step[] = [];
  private sent = new Map<string, Draft>();
  private sequence = 0;
  private boundary = 0;

  get canUndo() {
    const last = this.steps[this.steps.length - 1];
    return last !== undefined && !this.isHeld(last);
  }

  private isHeld(step: Step) {
    return step.sequence <= (this.unanswered(step)?.sequence ?? 0);
  }

  drafts(through = Infinity) {
    const groups = new Map<string, Draft>();
    for (const { kind, id, before, after, sequence } of this.steps) {
      if (sequence > through) break;
      const draft = groups.get(keyOf({ kind, id }));
      if (draft) Object.assign(draft, { after, sequence });
      else groups.set(keyOf({ kind, id }), { kind, id, before, after, sequence });
    }
    return [...groups.values()];
  }

  record(target: Target, before: Value, { apply, repeats }: Operation) {
    const after = apply(before);
    if (sameWork(before, after)) return false;
    const time = Date.now();
    const last = this.steps[this.steps.length - 1];
    // Repeated absolute values for the same control replace one another.
    // Drag previews are separate from commits and never enter the journal.
    if (
      repeats &&
      last?.repeats === repeats &&
      last.sequence > this.boundary &&
      matches(last, target) &&
      time - last.time <= 600
    ) {
      before = last.before;
      this.steps.pop();
      // Dragged back to where it was, so there is nothing to take back either.
      if (sameWork(before, after)) return true;
    }
    this.steps.push({ ...target, repeats, before, after, time, sequence: ++this.sequence });
    return true;
  }

  checkpoint() {
    this.boundary = this.sequence;
    return this.drafts();
  }

  undo() {
    if (!this.canUndo) return;
    this.boundary = this.sequence;
    return this.steps.pop();
  }

  /** The step that deleted this, as long as it is the last one about it. */
  private deletionOf(target: Target) {
    const at = this.steps.map((step) => matches(step, target)).lastIndexOf(true);
    const step = this.steps[at];
    return step && step.after === undefined && !this.isHeld(step) ? at : -1;
  }

  deleted(target: Target) {
    return this.deletionOf(target) >= 0;
  }

  /** Takes back a deletion from between other changes. Nothing else depends on it. */
  undoDeletion(target: Target) {
    const at = this.deletionOf(target);
    if (at < 0) return;
    this.boundary = this.sequence;
    return this.steps.splice(at, 1)[0];
  }

  /** Gives up the work on one item, or on all of them, except for what may have arrived. */
  discard(target?: Target) {
    this.boundary = this.sequence;
    this.steps = this.steps.filter(
      (step) => (target && !matches(step, target)) || this.isHeld(step),
    );
  }

  /** Keeps what was sent until it is known whether it arrived. */
  hold(sent: Draft) {
    this.sent.set(keyOf(sent), sent);
  }

  unanswered(target: Target) {
    return this.sent.get(keyOf(target));
  }

  allUnanswered() {
    return [...this.sent.values()];
  }

  /** It is known by now what became of it. */
  release(target: Target) {
    this.sent.delete(keyOf(target));
  }

  /** The work up to there is shared, or no longer wanted. */
  forget(target: Target, through = Infinity) {
    this.steps = this.steps.filter((step) => !matches(step, target) || step.sequence > through);
  }

  /** Puts the work on one item on top of this version, as one step. */
  rebase(target: Target, theirs: Value) {
    this.boundary = this.sequence;
    const own = this.steps.filter((step) => matches(step, target));
    if (!own.length) return;
    const last = own[own.length - 1];
    const after = mergeWork<Value>(own[0].before, last.after, theirs).value;
    const { kind, id } = target;
    const merged = { kind, id, before: theirs, after, sequence: last.sequence, time: 0 };
    this.steps = this.steps.flatMap((step) => {
      if (!matches(step, target)) return step;
      return step === last && !sameWork(theirs, after) ? merged : [];
    });
  }

  clear() {
    this.steps = [];
    this.sent.clear();
  }
}

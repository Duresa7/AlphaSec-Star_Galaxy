import type { Fleet, PendingChange, StarSystem } from '@/types';

export type Target = Pick<PendingChange, 'kind' | 'id'>;
export type Value = StarSystem | Fleet | number | undefined;
export type Operation = {
  fields: string[];
  planetId?: string;
  continuous?: boolean;
  apply: (current: Value) => Value;
};
type Step = Target &
  Operation & {
    before: Value;
    after: Value;
    sequence: number;
    time: number;
  };

export interface Draft extends Target {
  before: Value;
  after: Value;
  steps: Step[];
  sequence: number;
}

export function matches(a: Target, b: Target) {
  return a.kind === b.kind && a.id === b.id;
}

export function summarize(draft: Draft): PendingChange | undefined {
  const { kind, id, before, after, steps } = draft;
  const item = after ?? before;
  if (item === undefined) return; // created and removed locally
  const change = before === undefined ? 'created' : after === undefined ? 'deleted' : 'edited';
  return {
    kind,
    id,
    change,
    name: typeof item === 'number' ? 'Timeline' : item.name,
    fields: change === 'edited' ? [...new Set(steps.flatMap((step) => step.fields))] : [],
  };
}

// Only local actions enter this journal. Each operation changes one item and
// can be replayed on a newer shared version without rolling back other fields.
export class MapHistory {
  private steps: Step[] = [];
  private sequence = 0;
  private boundary = 0;

  get canUndo() {
    return this.steps.length > 0;
  }

  drafts(through = Infinity) {
    const groups = new Map<string, Draft>();
    for (const step of this.steps) {
      if (step.sequence > through) break;
      const key = step.kind + ':' + step.id;
      const draft = groups.get(key);
      if (draft) {
        draft.steps.push(step);
        draft.after = step.after;
        draft.sequence = step.sequence;
      } else {
        const { kind, id, before, after, sequence } = step;
        groups.set(key, { kind, id, before, after, sequence, steps: [step] });
      }
    }
    return [...groups.values()];
  }

  record(target: Target, before: Value, operation: Operation) {
    const after = operation.apply(before);
    if (JSON.stringify(before) === JSON.stringify(after)) return false;
    const time = Date.now();
    const last = this.steps[this.steps.length - 1];
    // Repeated absolute values for the same control replace one another.
    // Drag previews are separate from commits and never enter the journal.
    if (
      operation.continuous &&
      last?.continuous &&
      last.sequence > this.boundary &&
      matches(last, target) &&
      last.planetId === operation.planetId &&
      last.fields.join() === operation.fields.join() &&
      time - last.time <= 600
    ) {
      before = last.before;
      this.steps.pop();
    }
    this.steps.push({ ...target, ...operation, before, after, time, sequence: ++this.sequence });
    return true;
  }

  checkpoint() {
    this.boundary = this.sequence;
    return this.drafts();
  }

  undo() {
    this.boundary = this.sequence;
    return this.steps.pop();
  }

  /** The step that deleted this, as long as it is the last one about it. */
  private deletionOf(target: Target) {
    const at = this.steps.map((step) => matches(step, target)).lastIndexOf(true);
    return at >= 0 && this.steps[at].after === undefined ? at : -1;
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

  forget(target: Target, through = Infinity) {
    this.steps = this.steps.filter((step) => !matches(step, target) || step.sequence > through);
  }

  rebase(target: Target, base: Value) {
    this.boundary = this.sequence;
    this.steps = this.steps.map((step) => {
      if (!matches(step, target)) return step;
      const before = base;
      base = step.apply(before);
      return { ...step, before, after: base };
    });
  }

  clear() {
    this.steps = [];
  }
}

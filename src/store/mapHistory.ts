import type { Fleet, PendingChange, StarSystem } from '@/types';
import { equalJSON, mergeWork } from './mapMerge';

export type Target = Pick<PendingChange, 'kind' | 'id'>;
export type Value = StarSystem | Fleet | number | undefined;
export type Operation = {
  fields: string[];
  planetId?: string;
  /** Quick repeats of the same one, such as a slider being dragged, are one step to undo. */
  repeats?: string;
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

// Only local actions enter this journal. Each operation changes one item, and `rebase` puts what
// it came to on top of a newer shared version without rolling back anything else.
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
    if (equalJSON(before, after)) return false;
    const time = Date.now();
    const last = this.steps[this.steps.length - 1];
    // Repeated absolute values for the same control replace one another.
    // Drag previews are separate from commits and never enter the journal.
    if (
      operation.repeats &&
      last?.repeats === operation.repeats &&
      last.sequence > this.boundary &&
      matches(last, target) &&
      last.planetId === operation.planetId &&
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

  /**
   * Puts the work on one item on top of this version. Every step then shows what the work up to
   * there comes to, and one that no longer makes a difference is gone.
   */
  rebase(target: Target, theirs: Value) {
    this.boundary = this.sequence;
    const own = this.steps.filter((step) => matches(step, target));
    if (!own.length) return;
    const base = own[0].before;
    let before = theirs;
    const moved = new Map<Step, Step[]>();
    own.forEach((step, i) => {
      const steps = own.slice(0, i + 1).map(({ fields, planetId, apply }) => ({
        fields,
        planetId,
        apply: (system: StarSystem) => apply(system) as StarSystem,
      }));
      const after = mergeWork<Value>(base, step.after, theirs, steps);
      const same = equalJSON(before, after);
      moved.set(step, same ? [] : [{ ...step, before, after }]);
      before = after;
    });
    this.steps = this.steps.flatMap((step) => moved.get(step) ?? step);
  }

  clear() {
    this.steps = [];
  }
}

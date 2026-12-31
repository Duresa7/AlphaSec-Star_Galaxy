import type { PendingChange } from '@/types';

export type Target = Pick<PendingChange, 'kind' | 'id'>;
export const keyOf = ({ kind, id }: Target) => `${kind}:${id}`;

/** Why something cannot be changed just now, in the words of every place that says so. */
export function whyLocked({
  kind,
  name,
  lock,
}: Pick<PendingChange, 'name' | 'lock'> & Partial<Target>) {
  const what = kind === 'timeline' ? 'the year' : name;
  return lock === 'checking'
    ? `Checking whether your last save of ${what} arrived. You can change it again as soon as that is known.`
    : `Saving ${what}. You can change it again as soon as that is done.`;
}

/*
 * What was typed into a field, or finished in a builder, while its planet or fleet was locked. It
 * waits where it was typed and is handed over once that opens again.
 */

/** `changed` says that someone else changed the same planet or fleet in the meantime. */
type HandOver = (changed: boolean) => void;
const waiting = new Map<string, Set<HandOver>>();

/** Returns a way to take it back. */
export function handOverLater(target: Target, handOver: HandOver) {
  const key = keyOf(target);
  const all = waiting.get(key) ?? new Set();
  waiting.set(key, all.add(handOver));
  return () => void all.delete(handOver);
}

export function handOver(target: Target, changed: boolean) {
  const all = waiting.get(keyOf(target));
  waiting.delete(keyOf(target));
  all?.forEach((run) => run(changed));
}

export const forgetWaiting = () => waiting.clear();

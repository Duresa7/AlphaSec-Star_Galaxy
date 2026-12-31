import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Refused } from '@/types';
import { handOverLater } from '@/store/mapLocks';

/**
 * Hands over what was typed. `contested` says that someone else changed the value while it was
 * being typed over, so that the change is not made behind their back. While the same planet or fleet
 * is being saved this is refused, and the text stays in its field until that is done. Several fields
 * can wait like that, so one that holds part of a larger value hands over what to do to that value.
 */
export type Commit<T> = (next: T, contested?: boolean) => Refused | void;

/**
 * Hands something over now, or if that is refused as soon as it can be. `changed` says that someone
 * else changed the same planet or fleet while it waited. Asking again replaces what still waits.
 */
export function useHandOver(handOver: (changed: boolean) => Refused | void) {
  const latest = useRef(handOver);
  const cancel = useRef(() => {});
  useLayoutEffect(() => {
    latest.current = handOver;
  });
  return {
    /** It is being worked on again, so it is not ready after all. */
    wait: () => cancel.current(),
    now: () => {
      cancel.current();
      const target = latest.current(false);
      // The field can be gone by then. What was typed in it is not.
      if (target) cancel.current = handOverLater(target, (changed) => latest.current(changed));
    },
  };
}

/** What was being typed in fields that have just disappeared, for `finishTyping`. */
const abandoned = new Set<() => void>();

/** Hands over what was being typed in fields that went away in this very moment. */
export function finishTyping() {
  abandoned.forEach((commit) => commit());
  abandoned.clear();
}

/**
 * For a part of the page that is going away with its fields. React tells it before them, so it waits
 * until they have all gone, which is still in the same moment.
 */
export const onceFieldsAreGone = (then: () => void) => queueMicrotask(then);

/**
 * Text that is handed over when its field is left, so one edit is one step to undo. Until the first
 * keystroke the field follows the shared value, and leaving it as it was found writes nothing.
 */
export function useDraft(
  value: string,
  onCommit: Commit<string>,
  same = (a: string, b: string) => a.trim() === b.trim(),
) {
  const [draft, setDraft] = useState<{ text: string; from: string } | null>(null);
  const { now: commit, wait } = useHandOver((changed) => {
    const isNew = draft && !same(draft.text, draft.from);
    const refused = isNew && onCommit(draft.text.trim(), changed || draft.from !== value);
    if (refused) return refused;
    setDraft(null);
  });
  const drop = () => {
    wait();
    setDraft(null);
  };
  const latest = useRef(commit);
  useLayoutEffect(() => {
    latest.current = commit;
  });
  useLayoutEffect(
    () => () => {
      const last = latest.current;
      abandoned.add(last);
      queueMicrotask(() => abandoned.delete(last));
    },
    [],
  );
  return {
    value: draft?.text ?? value,
    onChange: (text: string) => {
      wait();
      setDraft({ text, from: draft?.from ?? value });
    },
    drop,
    /** Escape puts the old words back, and only then means anything else. */
    onEscape: (e: KeyboardEvent<HTMLElement>) => {
      if (e.key !== 'Escape' || !draft) return;
      e.preventDefault();
      drop();
    },
    onBlur: commit,
  };
}

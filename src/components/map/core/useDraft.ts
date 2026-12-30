import { useState, type KeyboardEvent } from 'react';

/**
 * Hands over what was typed. `contested` says that someone else changed the value while it was
 * being typed over, so that the change is not made behind their back.
 */
export type Commit<T> = (next: T, contested?: boolean) => void;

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
  const drop = () => setDraft(null);
  return {
    value: draft?.text ?? value,
    onChange: (text: string) => setDraft({ text, from: draft?.from ?? value }),
    drop,
    /** Escape puts the old words back, and only then means anything else. */
    onEscape: (e: KeyboardEvent<HTMLElement>) => {
      if (e.key !== 'Escape' || !draft) return;
      e.preventDefault();
      drop();
    },
    onBlur: () => {
      drop();
      if (draft && !same(draft.text, draft.from)) onCommit(draft.text.trim(), draft.from !== value);
    },
  };
}

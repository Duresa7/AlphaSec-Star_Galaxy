import type { Target } from '@/store/mapLocks';
import { useLockNote } from './hooks';

/** Says why something cannot be changed just now, where it is being edited. */
export function LockNote({ target }: { target: Target }) {
  const note = useLockNote(target);
  return note && <p className="p-hint">{note}</p>;
}

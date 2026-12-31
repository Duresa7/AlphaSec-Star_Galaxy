import { equalJSON } from '@/utils/equalJSON';

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * What to store for something that was edited: what is stored now, with only the edited fields
 * replaced. A newer version of the map may have put fields there that this one does not know, and
 * those have to survive.
 */
export function overStored(stored: unknown, before: unknown, next: unknown): unknown {
  if (!isFields(stored) || !isFields(next)) return next;
  const was = isFields(before) ? before : {};
  const merged = { ...stored };
  for (const [key, value] of Object.entries(next)) {
    if (!(key in was) || !equalJSON(value, was[key])) {
      merged[key] = overStored(stored[key], was[key], value);
    }
  }
  for (const key of Object.keys(was)) if (!(key in next)) delete merged[key];
  return merged;
}

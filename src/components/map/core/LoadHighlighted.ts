import { useCommandState } from 'cmdk';
import type { SearchHit } from './search';
import { useLoadSoon } from './selection';

/**
 * Goes inside a command list, and has the model of the highlighted result on its way. It is a file
 * of its own because Classic starts without command lists.
 */
export function LoadHighlighted({ hits }: { hits: SearchHit[] }) {
  const key = useCommandState((state) => state.value);
  useLoadSoon(hits.find((hit) => hit.key === key)?.selection);
  return null;
}

export const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** What a faction has on the map. What it has none of is left out. */
export const holdings = (has: { planets: number; fleets: number; ships: number }) =>
  (['planet', 'fleet', 'ship'] as const)
    .filter((kind) => has[`${kind}s`])
    .map((kind) => count(has[`${kind}s`], kind))
    .join(', ');

/** "Vhal, Ord Vaxal and Teth Minor" */
export const listOf = (names: string[]) =>
  names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** What to call a faction that is not in the list, without passing it off as one that is. */
export const unknownFaction = (id: string) => (id ? `Unknown faction (${id})` : 'Unknown faction');

export { splitList } from '@/utils/splitList';

/** What people wrote about a place. Default text is left out when a row is read, and only there. */
export const writtenRecord = (text: string) => text;

/** Whether the name of a ship already says what kind it is, as in "Fighter" and "Fighter Wing". */
export const saysClass = (name: string, shipClass: string) => {
  const [a, b] = [name.trim().toLowerCase(), shipClass.toLowerCase()];
  return a !== '' && (a.includes(b) || b.includes(a));
};

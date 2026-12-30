export const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** "Vhal, Ord Vaxal and Teth Minor" */
export const listOf = (names: string[]) =>
  names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** What to call a faction that is not in the list, without passing it off as one that is. */
export const unknownFaction = (id: string) => (id ? `Unknown faction (${id})` : 'Unknown faction');

export const splitList = (text?: string) =>
  (text ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

/** Rows without a record come back as "Custom planet: Name", which nobody wrote. */
export const writtenRecord = (text: string) => (/^Custom planet: /.test(text) ? '' : text);

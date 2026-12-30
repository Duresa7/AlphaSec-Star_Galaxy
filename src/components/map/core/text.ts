export const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export const splitList = (text?: string) =>
  (text ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

/** Rows without a record come back as "Custom planet: Name", which nobody wrote. */
export const writtenRecord = (text: string) => (/^Custom planet: /.test(text) ? '' : text);

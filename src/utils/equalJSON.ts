// The database may reorder the keys of an object.
const sorted = (_: string, value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)))
    : value;

export const equalJSON = (a: unknown, b: unknown) =>
  a === b || JSON.stringify(a, sorted) === JSON.stringify(b, sorted);

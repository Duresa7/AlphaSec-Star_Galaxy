/** The items of a list that is kept as one line of text. */
export const splitList = (text?: string) =>
  (text ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

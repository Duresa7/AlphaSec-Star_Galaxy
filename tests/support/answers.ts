/** The end of a query for a whole table: one page that holds all of it, or an error. */
export function answers(rows: unknown[], error: unknown = null) {
  const query = {
    gt: () => query,
    order: () => query,
    limit: () => query,
    returns: () => query,
    abortSignal: () => query,
    then: (done: (result: unknown) => unknown, failed?: (reason: unknown) => unknown) =>
      Promise.resolve({ data: error ? null : rows, error, count: rows.length }).then(done, failed),
  };
  return query;
}

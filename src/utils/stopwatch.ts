/**
 * Starts to count, and returns how many milliseconds have passed. The clock of a computer can be
 * set to another time, and what counts without it can stand still while the computer sleeps. The
 * longer of the two is what may have passed.
 */
export function stopwatch() {
  const [clock, steady] = [Date.now(), performance.now()];
  return () => Math.max(Date.now() - clock, performance.now() - steady);
}

/**
 * Time left for one buyer lookup.
 *
 * The finder stops starting work at 110s. The edge isolate and the cron HTTP
 * call both die at about 150s. A lookup with no deadline of its own can start
 * inside the 110s and still be running when the wall kills the process, after
 * the credit was taken and before the lead insert. Abort the lookup with this
 * margin still left, and do not start the save once the margin is gone.
 */
export const SAVE_MARGIN_MS = 8_000;

/** Milliseconds the lookup may run, or null when a save would no longer fit. */
export function lookupBudgetMs(now: number, deadline: number, marginMs: number = SAVE_MARGIN_MS): number | null {
  if (!Number.isFinite(now) || !Number.isFinite(deadline) || !Number.isFinite(marginMs)) return null;
  const left = deadline - now - marginMs;
  if (left <= 0) return null;
  return left;
}

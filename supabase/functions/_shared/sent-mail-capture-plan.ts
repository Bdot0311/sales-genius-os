/**
 * Decisions for logging outreach the user sent from Gmail outside OutReign.
 *
 * Pure: no network, no Deno. inbox-sync can run more than once for the same
 * mailbox at the same time, and Gmail lists Sent newest-first, so the cursor
 * rules live here where a test can run them.
 */

/** Leave the newest mail for the next pass so OutReign's own rows land first. */
export const CAPTURE_SETTLE_MS = 10 * 60 * 1000;
/** Sent messages handled per mailbox per pass. The rest wait. */
export const CAPTURE_MAX_MESSAGES_PER_PASS = 60;
export const CAPTURE_LIST_PAGE_SIZE = 100;
/** Five pages is the most one pass will list. A wider window is narrowed. */
export const CAPTURE_LIST_MAX_PAGES = 5;
export const CAPTURE_LIST_MAX_IDS = CAPTURE_LIST_PAGE_SIZE * CAPTURE_LIST_MAX_PAGES;
/** First window tried. Halved when that slice does not fit in the page budget. */
export const CAPTURE_INITIAL_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Below this, a still-truncated window is left for a later pass rather than skipped. */
export const CAPTURE_MIN_WINDOW_MS = 60 * 1000;
/** List calls one pass may spend walking empty days and narrowing a dense one. */
export const CAPTURE_MAX_WINDOW_PROBES = 40;

export const CAPTURED_SENT_BY = "gmail_auto_capture";

/**
 * A pattern for ILIKE that matches this address and nothing the wildcards
 * would otherwise swallow. `_` and `%` are LIKE wildcards; `\` is the escape.
 */
export function escapeIlikeLiteral(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * PostgREST `or` list of case-insensitive exact matches.
 * Values are quoted so a comma in an address cannot split the filter, and
 * LIKE wildcards are escaped so `jo_n` does not match `john`.
 */
export function ilikeExactOr(column: string, values: string[]): string {
  return values
    .map((value) => `${column}.ilike."${escapeIlikeLiteral(value).replace(/"/g, "")}"`)
    .join(",");
}

/**
 * The saved lead for this address, or null.
 *
 * An ILIKE lookup can return a different row when the address contains `_`
 * or `%`. The row's own email is what decides, lower-cased, so a wildcard
 * hit is not used in place of the address that was actually written to.
 */
export function firstLeadIdByEmail(
  rows: { id: string; contact_email: string | null }[],
  email: string,
): string | null {
  const want = email.toLowerCase();
  for (const row of rows) {
    if (String(row.contact_email ?? "").toLowerCase() === want) return row.id;
  }
  return null;
}

/** Postgres unique_violation. The other pass inserted the same capture row. */
export function isUniqueViolation(error: { code?: string } | null | undefined): boolean {
  return error?.code === "23505";
}

/**
 * Gmail `after:` is inclusive of that unix second and `before:` is exclusive
 * of it. A message is in the query when its second is in `[after, before)`.
 */
export function messageInSentQuery(internalDateMs: number, afterMs: number, beforeMs: number): boolean {
  const sec = Math.floor(internalDateMs / 1000);
  return sec >= Math.floor(afterMs / 1000) && sec < Math.floor(beforeMs / 1000);
}

/** `in:sent after:<sec> before:<sec>`, or null when the span covers no second. */
export function sentSearchQuery(afterMs: number, beforeMs: number): string | null {
  const after = Math.floor(afterMs / 1000);
  const before = Math.floor(beforeMs / 1000);
  if (before <= after) return null;
  return `in:sent after:${after} before:${before}`;
}

/**
 * The next slice to ask Gmail for, starting at the cursor and never past the
 * settle line. Null when everything settled has already been covered.
 */
export function captureListWindow(input: {
  cursorMs: number;
  nowMs: number;
  settleMs: number;
  windowMs: number;
}): { afterMs: number; beforeMs: number } | null {
  const settleBefore = input.nowMs - input.settleMs;
  if (!(input.cursorMs < settleBefore)) return null;
  const beforeMs = Math.min(settleBefore, input.cursorMs + Math.max(0, input.windowMs));
  if (Math.floor(beforeMs / 1000) <= Math.floor(input.cursorMs / 1000)) return null;
  return { afterMs: input.cursorMs, beforeMs };
}

/** Half the window, or null once it would drop below the floor. */
export function narrowCaptureWindow(windowMs: number, minWindowMs = CAPTURE_MIN_WINDOW_MS): number | null {
  const next = Math.floor(windowMs / 2);
  if (next < minWindowMs) return null;
  return next;
}

export type ListedSentIds = { idsNewestFirst: string[]; truncated: boolean };

export type SentBatchPlan =
  | { action: "stop"; cursorMs: number; reason: "caught_up" | "list_failed" | "too_dense" }
  | { action: "process"; cursorMs: number; idsOldestFirst: string[]; windowBeforeMs: number };

/**
 * Ids to handle this pass, oldest first.
 *
 * Gmail returns newest first and will not walk backwards. Taking the first
 * pages of `after:<cursor>` and then moving the cursor drops every older
 * message those pages did not include. A truncated listing is discarded and
 * the window narrowed until the slice fits, so the ids returned are a
 * contiguous run from the cursor. An empty slice moves the cursor to the
 * end of that slice; the messages there are listed on the next query.
 */
export async function planSentBatch(
  listWindow: (afterMs: number, beforeMs: number) => Promise<ListedSentIds | null>,
  input: { cursorMs: number; nowMs: number; settleMs: number },
): Promise<SentBatchPlan> {
  let cursor = input.cursorMs;
  let probes = 0;
  const settleBefore = input.nowMs - input.settleMs;

  while (cursor < settleBefore && probes < CAPTURE_MAX_WINDOW_PROBES) {
    let windowMs = CAPTURE_INITIAL_WINDOW_MS;
    for (;;) {
      if (probes >= CAPTURE_MAX_WINDOW_PROBES) {
        return { action: "stop", cursorMs: cursor, reason: "list_failed" };
      }
      const window = captureListWindow({
        cursorMs: cursor,
        nowMs: input.nowMs,
        settleMs: input.settleMs,
        windowMs,
      });
      if (!window) return { action: "stop", cursorMs: cursor, reason: "caught_up" };
      probes++;
      const listed = await listWindow(window.afterMs, window.beforeMs);
      if (!listed) return { action: "stop", cursorMs: cursor, reason: "list_failed" };
      if (listed.truncated) {
        const next = narrowCaptureWindow(windowMs);
        if (next == null) return { action: "stop", cursorMs: cursor, reason: "too_dense" };
        windowMs = next;
        continue;
      }
      if (listed.idsNewestFirst.length === 0) {
        const advanced = Math.floor(window.beforeMs / 1000) * 1000;
        if (advanced <= cursor) return { action: "stop", cursorMs: cursor, reason: "caught_up" };
        cursor = advanced;
        break;
      }
      return {
        action: "process",
        cursorMs: cursor,
        idsOldestFirst: [...listed.idsNewestFirst].reverse(),
        windowBeforeMs: window.beforeMs,
      };
    }
  }
  if (cursor >= settleBefore) return { action: "stop", cursorMs: cursor, reason: "caught_up" };
  return { action: "stop", cursorMs: cursor, reason: "list_failed" };
}

/**
 * The per-pass cap stops between seconds, not inside one.
 *
 * `after:` cannot resume in the middle of a second. Stopping there would
 * either skip the rest of that second or reread it forever.
 */
export function shouldDeferToNextPass(input: {
  handled: number;
  maxPerPass: number;
  lastHandledMs: number;
  nextMs: number;
}): boolean {
  if (input.handled < input.maxPerPass) return false;
  if (!Number.isFinite(input.lastHandledMs)) return true;
  return Math.floor(input.nextMs / 1000) !== Math.floor(input.lastHandledMs / 1000);
}

export type CaptureCursorStep =
  | { kind: "done"; internalDate: number }
  | { kind: "retry" }
  | { kind: "fresh" }
  | { kind: "defer"; internalDate: number };

/**
 * Where the cursor sits after one pass over a fully listed window.
 *
 * It moves only through messages that were resolved, oldest first. A failed
 * fetch (`retry`) or mail that is still inside the settle delay (`fresh`)
 * stops the pass where it is, so a later message cannot carry the cursor
 * past the one that was not handled. `defer` resumes at the later second
 * the cap would not start. A window whose every listed message was resolved
 * moves to the boundary second, which this query excluded and the next
 * includes.
 */
export function cursorAfterSteps(
  cursorMs: number,
  steps: CaptureCursorStep[],
  opts: { processedAllListed: boolean; windowBeforeMs: number },
): number {
  let cursor = cursorMs;
  for (const step of steps) {
    if (step.kind === "retry" || step.kind === "fresh") return cursor;
    if (step.kind === "defer") {
      const resume = Math.floor(step.internalDate / 1000) * 1000;
      return resume > cursor ? resume : cursor;
    }
    if (Number.isFinite(step.internalDate) && step.internalDate > cursor) cursor = step.internalDate;
  }
  if (opts.processedAllListed && Number.isFinite(opts.windowBeforeMs)) {
    const boundary = Math.floor(opts.windowBeforeMs / 1000) * 1000;
    if (boundary > cursor) cursor = boundary;
  }
  return cursor;
}

import { SEND_SPACING_MS } from "./timing.ts";

/**
 * A claim older than this must not be sent. The database gives a claimed row
 * back after 15 minutes and fails it on the third expiry, so a send has to
 * start with room to spare. One action per account fits: the gap before a
 * send is at most 9 minutes.
 */
export const CLAIM_SEND_WINDOW_MS = 12 * 60_000;

export interface ClaimAccount {
  id: string;
  /** Connected, and the connection row is active. */
  ready: boolean;
  /** Sending, spacing out a claimed action, or already holding one. */
  busy: boolean;
  lastSendAt: number | null;
}

/**
 * Accounts that may take a new claim. Busy accounts are left out: the claim
 * RPC otherwise fills the limit from whichever connection has a backlog, and
 * those rows then sit claimed until they expire.
 */
export function idleClaimConnectionIds(accounts: readonly ClaimAccount[], now: number): string[] {
  const ids: string[] = [];
  for (const a of accounts) {
    if (!a.ready || a.busy) continue;
    if (a.lastSendAt != null && now < a.lastSendAt + SEND_SPACING_MS.min) continue;
    ids.push(a.id);
  }
  return ids;
}

/**
 * At most one action per account, and only for an idle account this process
 * still holds. Everything else is handed back to queued.
 */
export function partitionClaims<T extends { connection_id: string }>(
  actions: readonly T[],
  idleIds: ReadonlySet<string>,
  heldIds: ReadonlySet<string>,
): { queue: T[]; release: T[] } {
  const taken = new Set<string>();
  const queue: T[] = [];
  const release: T[] = [];
  for (const action of actions) {
    if (!heldIds.has(action.connection_id) || !idleIds.has(action.connection_id) || taken.has(action.connection_id)) {
      release.push(action);
      continue;
    }
    taken.add(action.connection_id);
    queue.push(action);
  }
  return { queue, release };
}

export type ClaimFate = "send" | "release";

/**
 * Send this claim, or put it back on the queue. `sameHeld` is
 * `held.get(connectionId) === thisHeld`: a drop and a new sign-in reuse the
 * connection id under a new object, and the old drain must not send on the
 * adapter it already stopped.
 */
export function claimFate(input: {
  claimedAtMs: number;
  now: number;
  waitMs: number;
  shuttingDown: boolean;
  sameHeld: boolean;
  windowMs?: number;
}): ClaimFate {
  if (input.shuttingDown || !input.sameHeld) return "release";
  const windowMs = input.windowMs ?? CLAIM_SEND_WINDOW_MS;
  if (input.now + input.waitMs - input.claimedAtMs > windowMs) return "release";
  return "send";
}

/** Claimed rows a drop or shutdown must hand back: the queue, plus the one in the spacing sleep. */
export function pendingClaimIds(waitingId: string | null, queuedIds: readonly string[]): string[] {
  const ids = [...queuedIds];
  if (waitingId && !ids.includes(waitingId)) ids.push(waitingId);
  return ids;
}

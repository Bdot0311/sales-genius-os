/**
 * Routing for always-on agent events (dispatch-agent-events).
 *
 * Pure helpers, kept apart from the handler so they can be tested without a
 * database: which agent build owns an event, and what each event warrants.
 */

export type AgentBuild = {
  id: string;
  agent_name?: string | null;
  role?: string | null;
  enabled?: boolean | null;
  is_primary?: boolean | null;
  allowed_tools?: string[] | null;
};

const has = (build: AgentBuild, tool: string) =>
  Array.isArray(build.allowed_tools) && build.allowed_tools.includes(tool);

/**
 * The agent that answers replies: a replies build first, then a custom build
 * named for replies that may read them, then a full-cycle build, then any
 * custom build that may read replies (the primary first). Null when no
 * enabled build handles replies, and then nothing is answered.
 */
export function pickReplyAgent(builds: AgentBuild[]): AgentBuild | null {
  const score = (b: AgentBuild): number => {
    const role = String(b.role ?? "full_cycle");
    const named = /repl/i.test(String(b.agent_name ?? ""));
    if (role === "replies") return 100;
    if (role === "custom" && has(b, "list_recent_replies") && named) return 80;
    if (role === "full_cycle") return 60;
    if (role === "custom" && has(b, "list_recent_replies")) return b.is_primary ? 45 : 40;
    return 0;
  };
  const ranked = builds
    .filter((b) => b.enabled !== false)
    .map((b) => ({ b, s: score(b) }))
    .filter((x) => x.s > 0)
    .sort((x, y) => y.s - x.s);
  return ranked[0]?.b ?? null;
}

/** The build that bounce and mailbox actions are recorded under. */
export function pickDeliverabilityAgent(builds: AgentBuild[]): AgentBuild | null {
  const enabled = builds.filter((b) => b.enabled !== false);
  return enabled.find((b) => String(b.role ?? "") === "deliverability") ??
    enabled.find((b) => /deliverab/i.test(String(b.agent_name ?? ""))) ??
    enabled.find((b) => b.is_primary) ??
    enabled[0] ??
    null;
}

/**
 * Stop follow-ups only when the address is actually gone, or the server
 * refused us.
 *
 * sync-bounces labels a temporary 4xx "mailbox unavailable" as hard, and
 * defaults an unrecognised notice to hard. "hard" alone is therefore not
 * proof. The same rule that function uses before it will condemn an address
 * applies here: a hard bounce stops the lead only when the SMTP code is 5xx.
 * A missing code is not 5xx. A block is a refusal (policy, reputation), and
 * more mail to that person only adds to it, so a block stops the lead with
 * or without a code.
 */
export function bounceStopsLead(
  bounceType: string | null | undefined,
  smtpCode?: string | null,
): boolean {
  const t = String(bounceType ?? "").toLowerCase();
  if (t === "block") return true;
  if (t !== "hard" && t !== "permanent") return false;
  return /^5/.test(String(smtpCode ?? "").trim());
}

/**
 * Alerts that mean this mailbox cannot send right now. Sending through it
 * only fails or damages the domain further, so the mailbox is paused.
 * Bounce and complaint rates are not here: those hold new sends for approval
 * (sendHoldDecision) without stopping the mailbox, since one mailbox is often
 * all someone has.
 */
const BROKEN_MAILBOX = new Set(["blacklist", "auth_failure", "mailbox_unavailable", "mailbox_quarantined"]);

export function alertPausesMailbox(alert: {
  alert_type?: string | null;
  severity?: string | null;
  sending_account_id?: string | null;
}): boolean {
  return !!alert.sending_account_id &&
    String(alert.severity ?? "") === "critical" &&
    BROKEN_MAILBOX.has(String(alert.alert_type ?? ""));
}

/**
 * A critical auth failure or blacklist is raised per domain, with no mailbox
 * id. The mailbox is still what would keep sending. Pause this user's active
 * mailboxes on that domain. A warning (one of SPF/DKIM/DMARC) does not.
 */
export function alertPausesDomain(alert: {
  alert_type?: string | null;
  severity?: string | null;
  sending_account_id?: string | null;
  domain?: string | null;
}): boolean {
  return !alert.sending_account_id &&
    !!String(alert.domain ?? "").trim() &&
    String(alert.severity ?? "") === "critical" &&
    BROKEN_MAILBOX.has(String(alert.alert_type ?? ""));
}

/** Domain of an email address, lowercased, or "" when there isn't one. */
export function emailDomain(email: string | null | undefined): string {
  const normalized = String(email ?? "").trim().toLowerCase().replace(/\.$/, "");
  const at = normalized.lastIndexOf("@");
  if (at <= 0 || at === normalized.length - 1) return "";
  return normalized.slice(at + 1);
}

/** True when the mailbox address is exactly on this sending domain. */
export function onDomain(email: string | null | undefined, domain: string | null | undefined): boolean {
  const wanted = String(domain ?? "").trim().toLowerCase().replace(/\.$/, "");
  const got = emailDomain(email);
  return wanted.length > 0 && got === wanted;
}

/**
 * ilike pattern that matches this address and no other.
 *
 * PostgREST turns `*` into `%`. PostgreSQL LIKE treats `\`, `%` and `_` as
 * special, and `_` is legal in an email, so an unescaped pattern can stop
 * the wrong lead. The caller still has to confirm the row with sameEmail:
 * the pattern is what the query asks for, the comparison is what it accepts.
 */
export function exactEmailIlikePattern(email: string): string {
  return email.replace(/[\\%_*]/g, (ch) => `\\${ch}`);
}

export function sameEmail(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = String(a ?? "").trim().toLowerCase();
  const right = String(b ?? "").trim().toLowerCase();
  return left.length > 0 && left === right;
}

/** Shown on the mailbox and matched by the alert scan so it does not re-raise. */
export const AGENT_PAUSE_REASON_PREFIX = "Paused by your agent:";

export function agentPauseReason(alertType: string): string {
  const label = String(alertType ?? "").replace(/_/g, " ").trim() || "deliverability";
  return `${AGENT_PAUSE_REASON_PREFIX} ${label} alert.`;
}

/**
 * A pause the scan should not report as a mailbox going quiet.
 * The user did it, or the agent did it a minute ago for an alert they
 * already heard about.
 */
export function isIntentionalMailboxPause(reason: string | null | undefined): boolean {
  const text = String(reason ?? "");
  return /paused manually/i.test(text) ||
    text.toLowerCase().includes(AGENT_PAUSE_REASON_PREFIX.toLowerCase());
}

/**
 * Reply-phase runs are the slow part of a dispatch. The cron allows 120s
 * and then kills the function; anything still `processing` sits there until
 * the 10-minute reclaim, which already counts the claim as an attempt.
 * Start at most one wave, and only when a full run still fits before the
 * deadline, so the rest can be put back without having been tried.
 */
export const REPLY_USERS_PER_INVOCATION = 4;
export const DISPATCH_BUDGET_MS = 90_000;
export const AGENT_RUN_TIMEOUT_MS = 60_000;
/** The most agent-run may get when the dispatch has time to spare. */
export const AGENT_RUN_MAX_TIMEOUT_MS = 80_000;
export const RELEASE_BUFFER_MS = 5_000;

/**
 * Milliseconds to allow agent-run, or null when starting one would run past
 * the deadline. A reply run that researches the lead and drafts can take more
 * than a minute, and every abort at 60s counted as a failed try, so give it
 * whatever the dispatch can spare, up to 80s.
 */
export function replyRunTimeoutMs(timeLeftMs: number): number | null {
  if (timeLeftMs < AGENT_RUN_TIMEOUT_MS + RELEASE_BUFFER_MS) return null;
  return Math.min(AGENT_RUN_MAX_TIMEOUT_MS, timeLeftMs - RELEASE_BUFFER_MS);
}

export function hasTimeForQuickWork(timeLeftMs: number): boolean {
  return timeLeftMs >= RELEASE_BUFFER_MS;
}

export function partitionReplyUsers<T>(users: T[], timeLeftMs: number): { start: T[]; release: T[] } {
  if (replyRunTimeoutMs(timeLeftMs) == null) return { start: [], release: users };
  return {
    start: users.slice(0, REPLY_USERS_PER_INVOCATION),
    release: users.slice(REPLY_USERS_PER_INVOCATION),
  };
}

/**
 * claim_agent_events increments attempts as it claims. Putting an event back
 * because this invocation never started it must undo that, or three busy
 * minutes fail it without a single try.
 */
export function attemptsAfterRelease(claimedAttempts: number): number {
  if (!Number.isFinite(claimedAttempts)) return 0;
  return Math.max(0, Math.trunc(claimedAttempts) - 1);
}

/** Mailbox ids a previous attempt paused and then died before it could log. */
export function pausedMailboxIds(result: unknown): string[] {
  if (!result || typeof result !== "object") return [];
  const ids = (result as { paused_mailbox_ids?: unknown }).paused_mailbox_ids;
  if (!Array.isArray(ids)) return [];
  return ids.filter((id): id is string => typeof id === "string" && id.length > 0);
}

/** When a failed or busy event should be tried again, or null to give up. */
export function retryAt(attempts: number, now = new Date()): string | null {
  if (attempts >= 3) return null;
  const minutes = attempts <= 1 ? 5 : 20;
  return new Date(now.getTime() + minutes * 60_000).toISOString();
}

/**
 * A timeout is not a refusal: agent-run was slow, or busy, and the reply is
 * still owed. Three tries in 25 minutes gave up on a reply for good (Dec 10,
 * "agent-run unreachable: Signal timed out" three times). Timeouts get six
 * tries spread over about ten hours. A retried run is safe: the durable reply
 * step is keyed by the sent email, so a run that did finish is not repeated.
 */
export const TIMEOUT_RETRY_MINUTES = [5, 20, 60, 180, 360] as const;

export function retryAtAfterTimeout(attempts: number, now = new Date()): string | null {
  const n = Number.isFinite(attempts) ? Math.max(1, Math.trunc(attempts)) : 1;
  const minutes = TIMEOUT_RETRY_MINUTES[n - 1];
  if (minutes == null) return null;
  return new Date(now.getTime() + minutes * 60_000).toISOString();
}

/** True when an error message is a fetch timeout rather than an error agent-run returned. */
export function isTimeoutError(message: string): boolean {
  return /timed out|timeout|aborted/i.test(message);
}

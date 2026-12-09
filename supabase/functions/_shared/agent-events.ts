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
 * A hard bounce means the address is bad, and a block means the receiving
 * server refused us. Either way more follow-ups to that person only add
 * bounces. A soft bounce (full mailbox, a server hiccup) is left alone.
 */
export function bounceStopsLead(bounceType: string | null | undefined): boolean {
  const t = String(bounceType ?? "").toLowerCase();
  return t === "hard" || t === "block" || t === "permanent";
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

/** When a failed or busy event should be tried again, or null to give up. */
export function retryAt(attempts: number, now = new Date()): string | null {
  if (attempts >= 3) return null;
  const minutes = attempts <= 1 ? 5 : 20;
  return new Date(now.getTime() + minutes * 60_000).toISOString();
}

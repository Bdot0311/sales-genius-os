import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AGENT_RUN_MAX_TIMEOUT_MS,
  AGENT_RUN_TIMEOUT_MS,
  REPLY_USERS_PER_INVOCATION,
  alertPausesDomain,
  alertPausesMailbox,
  agentPauseReason,
  attemptsAfterRelease,
  bounceStopsLead,
  exactEmailIlikePattern,
  hasTimeForQuickWork,
  isTimeoutError,
  isIntentionalMailboxPause,
  onDomain,
  partitionReplyUsers,
  pausedMailboxIds,
  pickDeliverabilityAgent,
  pickReplyAgent,
  replyRunTimeoutMs,
  retryAt,
  retryAtAfterTimeout,
  sameEmail,
} from "../../supabase/functions/_shared/agent-events";
import { capToolsToTier, TIER_BLOCKED_TOOLS, type AgentTierId } from "../../supabase/functions/_shared/agent-tier-scope";
import { sendHoldDecision } from "../../supabase/functions/_shared/agent-mission-logic";

const MIGRATION = readFileSync("drizzle/migrations/0136_always_on_agent_events.sql", "utf8");
const AGENT_RUN = readFileSync("supabase/functions/agent-run/index.ts", "utf8");
const RUNNER = readFileSync("supabase/functions/_shared/agent-mission-runner.ts", "utf8");
const DISPATCH = readFileSync("supabase/functions/dispatch-agent-events/index.ts", "utf8");
const SCAN = readFileSync("supabase/functions/deliverability-alerts-scan/index.ts", "utf8");

describe("always-on agent events", () => {
  it("hands replies to the reply agent, not just the first build", () => {
    const builds = [
      { id: "lead", agent_name: "Brandon", role: "custom", is_primary: true, allowed_tools: ["list_recent_replies", "list_leads"] },
      { id: "hunter", agent_name: "LeadHunter", role: "custom", allowed_tools: ["find_leads"] },
      { id: "reply", agent_name: "Reply Manager", role: "custom", allowed_tools: ["list_recent_replies", "send_outreach"] },
    ];
    expect(pickReplyAgent(builds)?.id).toBe("reply");
    expect(pickReplyAgent([{ id: "r", role: "replies" }, ...builds])?.id).toBe("r");
    expect(pickReplyAgent([builds[0], builds[1]])?.id).toBe("lead");
    expect(pickReplyAgent([builds[1]])).toBeNull();
    expect(pickReplyAgent([{ ...builds[2], enabled: false }, builds[1]])).toBeNull();
  });

  it("records bounce and mailbox actions under the deliverability agent", () => {
    expect(pickDeliverabilityAgent([
      { id: "lead", agent_name: "Brandon", is_primary: true },
      { id: "dm", agent_name: "Deliverability Monitor", role: "custom" },
    ])?.id).toBe("dm");
    expect(pickDeliverabilityAgent([{ id: "lead", agent_name: "Brandon", is_primary: true }])?.id).toBe("lead");
  });

  it("stops a lead only on a hard 5xx or a block", () => {
    // sync-bounces classifies a temporary 450 "mailbox unavailable" as hard
    // and defaults an unknown notice to hard. Only a 5xx proves the address.
    expect(bounceStopsLead("hard", "550")).toBe(true);
    expect(bounceStopsLead("hard", "5.1.1")).toBe(true);
    expect(bounceStopsLead("hard", "450")).toBe(false);
    expect(bounceStopsLead("hard", "4.2.2")).toBe(false);
    expect(bounceStopsLead("hard", null)).toBe(false);
    expect(bounceStopsLead("hard")).toBe(false);
    expect(bounceStopsLead("block", null)).toBe(true);
    expect(bounceStopsLead("block", "450")).toBe(true);
    expect(bounceStopsLead("soft", "550")).toBe(false);
    expect(bounceStopsLead("permanent", "552")).toBe(true);
    expect(bounceStopsLead("permanent", null)).toBe(false);
    expect(bounceStopsLead(null, "550")).toBe(false);
  });

  it("pauses a mailbox only for a critical outage, not a bounce rate", () => {
    expect(alertPausesMailbox({ alert_type: "blacklist", severity: "critical", sending_account_id: "m" })).toBe(true);
    expect(alertPausesMailbox({ alert_type: "mailbox_unavailable", severity: "critical", sending_account_id: "m" })).toBe(true);
    expect(alertPausesMailbox({ alert_type: "bounce_rate", severity: "critical", sending_account_id: "m" })).toBe(false);
    expect(alertPausesMailbox({ alert_type: "blacklist", severity: "warning", sending_account_id: "m" })).toBe(false);
    expect(alertPausesMailbox({ alert_type: "blacklist", severity: "critical", sending_account_id: null })).toBe(false);
  });

  it("pauses every active mailbox on a domain when the alert names no mailbox", () => {
    expect(alertPausesDomain({ alert_type: "blacklist", severity: "critical", domain: "example.com" })).toBe(true);
    expect(alertPausesDomain({ alert_type: "auth_failure", severity: "critical", domain: "example.com" })).toBe(true);
    expect(alertPausesDomain({ alert_type: "auth_failure", severity: "warning", domain: "example.com" })).toBe(false);
    expect(alertPausesDomain({ alert_type: "bounce_rate", severity: "critical", domain: "example.com" })).toBe(false);
    expect(alertPausesDomain({ alert_type: "blacklist", severity: "critical", domain: "  " })).toBe(false);
    expect(alertPausesDomain({
      alert_type: "blacklist",
      severity: "critical",
      sending_account_id: "m",
      domain: "example.com",
    })).toBe(false);
    expect(onDomain("Ada@Example.com", "example.com")).toBe(true);
    expect(onDomain("ada@notexample.com", "example.com")).toBe(false);
    expect(onDomain("ada@example.com.evil", "example.com")).toBe(false);
    expect(onDomain("ada@sub.example.com", "example.com")).toBe(false);
  });

  it("retries twice, then gives up", () => {
    const now = new Date("2026-12-09T12:00:00Z");
    expect(retryAt(1, now)).toBe("2026-12-09T12:05:00.000Z");
    expect(retryAt(2, now)).toBe("2026-12-09T12:20:00.000Z");
    expect(retryAt(3, now)).toBeNull();
  });

  it("holds new sends on a deliverability problem instead of pausing the mission", () => {
    expect(sendHoldDecision({ sent: 0, bounced: 0, openAlerts: 1 }).hold).toBe(true);
    expect(sendHoldDecision({ sent: 20, bounced: 2, openAlerts: 0 }).hold).toBe(true);
    expect(sendHoldDecision({ sent: 20, bounced: 0, openAlerts: 0 }).hold).toBe(false);
    expect(RUNNER).toMatch(/openAlerts: 0,/);
    expect(RUNNER).toMatch(/sendHold\.hold \|\| !canAutopilotMission\(actor\) \? "approval"/);
  });

  it("fires events from replies, bounces and alerts, once each", () => {
    expect(MIGRATION).toMatch(/AFTER INSERT ON public\.reply_threads/);
    expect(MIGRATION).toMatch(/AFTER INSERT ON public\.bounce_events/);
    expect(MIGRATION).toMatch(/AFTER INSERT ON public\.deliverability_alerts/);
    expect(MIGRATION).toMatch(/UNIQUE \(kind, ref_id\)/);
    expect(MIGRATION).toMatch(/FOR UPDATE SKIP LOCKED/);
    expect(MIGRATION).toMatch(/'awaiting_reply', 'outreach_scheduled'/);
    expect(MIGRATION).toContain("'smtp_code', NEW.smtp_code");
    expect(MIGRATION).toContain(`LIMIT ${REPLY_USERS_PER_INVOCATION}`);
  });

  it("lets an internal caller run only one agent's reply phase", () => {
    expect(AGENT_RUN).toMatch(/reqBody\.phases === "replies"/);
    expect(AGENT_RUN).toMatch(/if \(isInternalCall && !eventRun\)/);
    expect(AGENT_RUN).toMatch(/runLeadGen = false;\s*runOutreach = false;/);
  });

  it("an event run and a manual run both take the account setting", () => {
    const at = AGENT_RUN.indexOf("const approvalMode = approvalModeForRun");
    expect(at).toBeGreaterThan(-1);
    const block = AGENT_RUN.slice(at, AGENT_RUN.indexOf("let pendingApprovals", at));
    expect(block).toContain("eventRun");
    expect(block).toContain("requestedMode:");
    expect(block).toContain("profileReadFailed:");
    expect(block).not.toContain("approval_mode");
    expect(block).not.toContain('reqBody.mode === "autonomous"');
    expect(AGENT_RUN.slice(0, at).split("from(\"profiles\")").length - 1).toBe(1);
  });

  it("does not pick a reply agent the plan would then refuse to let answer", () => {
    // agent-run trims custom tools with capToolsToTier. list_recent_replies is
    // not in any tier's block list, and the cap does not strip it, so a custom
    // build chosen because it can read replies still has that tool when the
    // run decides whether to enter the reply phase. If a tier starts removing
    // the tool, this fails and the picker has to skip that build instead of
    // marking the event done with nothing answered.
    for (const tier of Object.keys(TIER_BLOCKED_TOOLS) as AgentTierId[]) {
      expect(TIER_BLOCKED_TOOLS[tier], tier).not.toContain("list_recent_replies");
      expect(capToolsToTier(["list_recent_replies"], tier)).toContain("list_recent_replies");
    }
    expect(pickReplyAgent([{
      id: "reply",
      agent_name: "Reply Manager",
      role: "custom",
      allowed_tools: ["list_recent_replies"],
    }])?.id).toBe("reply");
  });
});

describe("dispatch stays inside one cron tick", () => {
  it("starts at most one wave, and only when a full run still fits", () => {
    const users = ["a", "b", "c", "d", "e"];
    expect(partitionReplyUsers(users, AGENT_RUN_TIMEOUT_MS + 5_000)).toEqual({
      start: ["a", "b", "c", "d"],
      release: ["e"],
    });
    expect(partitionReplyUsers(users, AGENT_RUN_TIMEOUT_MS + 5_000 - 1)).toEqual({
      start: [],
      release: users,
    });
    expect(replyRunTimeoutMs(AGENT_RUN_TIMEOUT_MS + 5_000)).toBe(AGENT_RUN_TIMEOUT_MS);
    expect(replyRunTimeoutMs(AGENT_RUN_TIMEOUT_MS)).toBeNull();
    // With time to spare, a reply run gets up to 80s, never past the buffer.
    expect(replyRunTimeoutMs(88_000)).toBe(AGENT_RUN_MAX_TIMEOUT_MS);
    expect(replyRunTimeoutMs(75_000)).toBe(70_000);
    expect(hasTimeForQuickWork(5_000)).toBe(true);
    expect(hasTimeForQuickWork(4_999)).toBe(false);
  });

  it("gives an unstarted claim its attempt back", () => {
    expect(attemptsAfterRelease(1)).toBe(0);
    expect(attemptsAfterRelease(2)).toBe(1);
    expect(attemptsAfterRelease(0)).toBe(0);
    expect(pausedMailboxIds({ paused_mailbox_ids: ["m1", 2, ""] })).toEqual(["m1"]);
    expect(pausedMailboxIds(null)).toEqual([]);
  });

  it("bounds the handler: timeout, one wave, release without a second attempt", () => {
    expect(DISPATCH).toContain("AbortSignal.timeout(timeoutMs)");
    expect(DISPATCH).toContain("partitionReplyUsers");
    expect(DISPATCH).toContain("attemptsAfterRelease");
    expect(DISPATCH).toContain("releaseUnstarted");
    expect(DISPATCH).not.toMatch(/i \+= 4/);
  });
});

describe("a failed write is not reported as done", () => {
  it("throws on database errors and logs a pause only when a row changed", () => {
    expect(DISPATCH).toContain("dbOrThrow");
    expect(DISPATCH).toContain('.select("id")');
    expect(DISPATCH).toContain("if (!pausedIds.length)");
    expect(DISPATCH).toContain('.contains("metadata", { event_id: eventId })');
  });

  it("matches the bounced address exactly, in a stable order", () => {
    expect(exactEmailIlikePattern("a_b%c*d@x.com")).toBe("a\\_b\\%c\\*d@x.com");
    expect(sameEmail("A_B@x.com", "a_b@x.com")).toBe(true);
    expect(sameEmail("axb@x.com", "a_b@x.com")).toBe(false);
    expect(sameEmail("a%b@x.com", "ab@x.com")).toBe(false);
    expect(DISPATCH).toContain("exactEmailIlikePattern(toEmail)");
    expect(DISPATCH).toContain("sameEmail");
    expect(DISPATCH).toContain('.order("id", { ascending: true })');
    expect(DISPATCH).not.toMatch(/\.ilike\("contact_email", toEmail\)/);
  });

  it("carries smtp_code and stops only when bounceStopsLead says so", () => {
    expect(MIGRATION).toContain("'smtp_code', NEW.smtp_code");
    expect(DISPATCH).toContain("bounceStopsLead(bounceType, smtpCode)");
  });
});

describe("one notification for an alert, and the scan does not undo the pause", () => {
  it("the scan notifies on insert; the dispatcher does not notify again", () => {
    expect(SCAN).toContain("notifyDeliverabilityAlert");
    expect(DISPATCH).not.toContain("notifyDeliverabilityAlert");
  });

  it("the scan skips a mailbox the agent paused", () => {
    expect(agentPauseReason("auth_failure")).toBe("Paused by your agent: auth failure alert.");
    expect(isIntentionalMailboxPause(agentPauseReason("blacklist"))).toBe(true);
    expect(isIntentionalMailboxPause("Paused manually")).toBe(true);
    expect(isIntentionalMailboxPause("Token refresh failed")).toBe(false);
    expect(SCAN).toContain("isIntentionalMailboxPause");
    expect(DISPATCH).toContain("agentPauseReason");
  });
});

describe("a slow reply run is retried, not dropped", () => {
  it("gives timeouts six tries over about ten hours", () => {
    const now = new Date("2026-12-10T18:24:00Z");
    expect(retryAtAfterTimeout(1, now)).toBe("2026-12-10T18:29:00.000Z");
    expect(retryAtAfterTimeout(3, now)).toBe("2026-12-10T19:24:00.000Z");
    expect(retryAtAfterTimeout(5, now)).toBe("2026-12-11T00:24:00.000Z");
    expect(retryAtAfterTimeout(6, now)).toBeNull();
    // Other errors keep the short three-try rule.
    expect(retryAt(3, now)).toBeNull();
  });

  it("knows a timeout from an error agent-run returned", () => {
    expect(isTimeoutError("Signal timed out.")).toBe(true);
    expect(isTimeoutError("The operation was aborted")).toBe(true);
    expect(isTimeoutError("agent-run 500")).toBe(false);
  });

  it("uses the timeout schedule only for an unreachable agent-run", () => {
    expect(DISPATCH).toMatch(/timedOut \? retryAtAfterTimeout\(ev\.attempts\) : retryAt\(ev\.attempts\)/);
    expect(DISPATCH).toMatch(/agent-run unreachable: \$\{message\}`\.slice\(0, 300\), isTimeoutError\(message\)/);
  });
});

describe("missions paused by an old alert come back", () => {
  const SQL = readFileSync("drizzle/migrations/0151_resume_alert_paused_missions.sql", "utf8");
  it("resumes only missions paused for an open alert", () => {
    expect(SQL).toMatch(/WHERE m\.status = 'paused'\s+AND m\.pause_reason = 'Paused because a deliverability alert is still open\.'/);
    expect(SQL).toMatch(/SET status = 'active'/);
    expect(SQL).not.toMatch(/DELETE|DROP/i);
  });
  it("matches the reason the old runner wrote", () => {
    const logic = readFileSync("supabase/functions/_shared/agent-mission-logic.ts", "utf8");
    expect(logic).toContain('"Paused because a deliverability alert is still open."');
  });
});

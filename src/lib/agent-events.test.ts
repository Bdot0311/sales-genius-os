import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  alertPausesMailbox,
  bounceStopsLead,
  pickDeliverabilityAgent,
  pickReplyAgent,
  retryAt,
} from "../../supabase/functions/_shared/agent-events";
import { sendHoldDecision } from "../../supabase/functions/_shared/agent-mission-logic";

const MIGRATION = readFileSync("drizzle/migrations/0136_always_on_agent_events.sql", "utf8");
const AGENT_RUN = readFileSync("supabase/functions/agent-run/index.ts", "utf8");
const RUNNER = readFileSync("supabase/functions/_shared/agent-mission-runner.ts", "utf8");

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

  it("stops a lead only on a hard bounce or block", () => {
    expect(bounceStopsLead("hard")).toBe(true);
    expect(bounceStopsLead("block")).toBe(true);
    expect(bounceStopsLead("soft")).toBe(false);
    expect(bounceStopsLead(null)).toBe(false);
  });

  it("pauses a mailbox only for a critical outage, not a bounce rate", () => {
    expect(alertPausesMailbox({ alert_type: "blacklist", severity: "critical", sending_account_id: "m" })).toBe(true);
    expect(alertPausesMailbox({ alert_type: "mailbox_unavailable", severity: "critical", sending_account_id: "m" })).toBe(true);
    expect(alertPausesMailbox({ alert_type: "bounce_rate", severity: "critical", sending_account_id: "m" })).toBe(false);
    expect(alertPausesMailbox({ alert_type: "blacklist", severity: "warning", sending_account_id: "m" })).toBe(false);
    expect(alertPausesMailbox({ alert_type: "blacklist", severity: "critical", sending_account_id: null })).toBe(false);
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
    expect(RUNNER).toMatch(/sendHold\.hold \? "approval"/);
  });

  it("fires events from replies, bounces and alerts, once each", () => {
    expect(MIGRATION).toMatch(/AFTER INSERT ON public\.reply_threads/);
    expect(MIGRATION).toMatch(/AFTER INSERT ON public\.bounce_events/);
    expect(MIGRATION).toMatch(/AFTER INSERT ON public\.deliverability_alerts/);
    expect(MIGRATION).toMatch(/UNIQUE \(kind, ref_id\)/);
    expect(MIGRATION).toMatch(/FOR UPDATE SKIP LOCKED/);
    expect(MIGRATION).toMatch(/'awaiting_reply', 'outreach_scheduled'/);
  });

  it("lets an internal caller run only one agent's reply phase", () => {
    expect(AGENT_RUN).toMatch(/reqBody\.phases === "replies"/);
    expect(AGENT_RUN).toMatch(/if \(isInternalCall && !eventRun\)/);
    expect(AGENT_RUN).toMatch(/runLeadGen = false;\s*runOutreach = false;/);
  });
});

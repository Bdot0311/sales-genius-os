import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  agentChannelStatus,
  channelReplyMessages,
  cleanChannelDraft,
  shouldDraftChannelReply,
} from "../../supabase/functions/_shared/channel-agent";
import { INVITE_WAIT_DAYS, linkedinDmGate } from "../../supabase/functions/_shared/channel-steps";
import { ALL_AGENT_TOOLS, CHANNEL_TOOLS } from "../../supabase/functions/_shared/agent-tool-scope";
import { TIER_BLOCKED_TOOLS } from "../../supabase/functions/_shared/agent-tier-scope";
import { OUTBOUND_TOOL_NAMES } from "../../supabase/functions/_shared/agent-outbound-tools";

const DISPATCH = readFileSync("supabase/functions/dispatch-agent-events/index.ts", "utf8");
const STEP = readFileSync("supabase/functions/process-sequence-step/index.ts", "utf8");
const INGEST = readFileSync("supabase/functions/channel-events-ingest/index.ts", "utf8");
const CHAT = readFileSync("supabase/functions/agent-chat/index.ts", "utf8");

describe("agent replies on WhatsApp and LinkedIn", () => {
  it("drafts only for an ordinary reply", () => {
    expect(shouldDraftChannelReply("reply")).toBe(true);
    for (const t of ["unsubscribe", "hard_no", "ooo", "soft_no"]) expect(shouldDraftChannelReply(t)).toBe(false);
  });

  it("follows the account agent mode", () => {
    expect(agentChannelStatus(true)).toBe("queued");
    expect(agentChannelStatus(false)).toBe("draft");
  });

  it("cleans what the model wrote and refuses what cannot go out", () => {
    expect(cleanChannelDraft("Here's a reply:\n\n\"Thanks Sam, Tuesday works.\"", "whatsapp_message")).toBe("Thanks Sam, Tuesday works.");
    expect(cleanChannelDraft("Message: Sounds good.", "linkedin_dm")).toBe("Sounds good.");
    expect(cleanChannelDraft("Hi [First name], thanks", "linkedin_dm")).toBeNull();
    expect(cleanChannelDraft("Hi {{first_name}}", "whatsapp_message")).toBeNull();
    expect(cleanChannelDraft("   ", "whatsapp_message")).toBeNull();
    expect(cleanChannelDraft("x".repeat(301), "linkedin_connect")).toBeNull();
  });

  it("gives the model the thread oldest first and keeps it to the last twelve", () => {
    const thread = Array.from({ length: 15 }, (_, i) => ({ direction: (i % 2 ? "outbound" : "inbound") as "inbound" | "outbound", body_text: `m${i}` }));
    const [system, user] = channelReplyMessages({ channel: "whatsapp", leadName: "Sam", company: "Acme", senderContext: "We sell X", thread });
    expect(system.content).toMatch(/Never invent facts/);
    expect(system.content).toContain("We sell X");
    expect(user.content).not.toContain("m2\n");
    expect(user.content.trim().endsWith("Them: m14")).toBe(true);
  });

  it("drafts from the dispatcher, once per event, after the label is saved", () => {
    expect(DISPATCH).toMatch(/if \(shouldDraftChannelReply\(triage\.triage\)\)/);
    expect(DISPATCH).toMatch(/eventActionExists\(admin, ev\.user_id, ev\.id, "channel_reply_drafted"\)/);
    expect(DISPATCH).toMatch(/accountAutonomy\(\{/);
    expect(DISPATCH.indexOf("channel_messages label")).toBeLessThan(DISPATCH.indexOf("draftChannelReply(admin, ev"));
  });
});

describe("LinkedIn DMs wait for the invite", () => {
  const now = new Date("2026-12-11T12:00:00Z");
  it("sends to a connection, or when no invite was sent", () => {
    expect(linkedinDmGate({ degree: 1, invite: { status: "sent", created_at: now.toISOString() }, now }).action).toBe("send");
    expect(linkedinDmGate({ degree: null, invite: null, now }).action).toBe("send");
    expect(linkedinDmGate({ degree: 2, invite: { status: "failed", created_at: now.toISOString() }, now }).action).toBe("send");
  });
  it("waits while an invite is open, then gives up after three weeks", () => {
    const recent = linkedinDmGate({ degree: 2, invite: { status: "sent", created_at: "2026-12-09T12:00:00Z", completed_at: "2026-12-09T12:05:00Z" }, now });
    expect(recent).toEqual({ action: "wait", retryAt: "2026-12-12T00:00:00.000Z" });
    const old = new Date(now.getTime() - (INVITE_WAIT_DAYS + 1) * 86_400_000).toISOString();
    expect(linkedinDmGate({ degree: 2, invite: { status: "sent", created_at: old }, now }).action).toBe("skip");
  });
  it("is checked before a DM is queued, and an acceptance brings the DM forward", () => {
    expect(STEP).toMatch(/channelPlan\.actionKind === 'linkedin_dm'/);
    expect(STEP).toMatch(/action: 'waiting_for_invite'/);
    expect(INGEST).toMatch(/bringForwardLinkedinDm\(admin, conn\.user_id, resolved\.lead_id\)/);
    expect(INGEST).toMatch(/step\?\.channel !== "linkedin_dm"/);
  });
});

describe("agent channel tools", () => {
  it("are defined, grantable and blocked on the free plan", () => {
    for (const t of CHANNEL_TOOLS) {
      expect(OUTBOUND_TOOL_NAMES).toContain(t);
      expect(ALL_AGENT_TOOLS).toContain(t);
    }
    expect(TIER_BLOCKED_TOOLS.free).toContain("send_channel_message");
    expect(TIER_BLOCKED_TOOLS.free).not.toContain("list_channel_messages");
  });
  it("get the chat's agent mode, so approval mode makes a draft", () => {
    expect(CHAT).toMatch(/toolEvents: toolEvents as any, autonomous,/);
  });
});

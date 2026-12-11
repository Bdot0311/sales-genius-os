import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { channelBreakdown } from "@/lib/channel-analytics";

describe("replies by channel", () => {
  const stats = channelBreakdown({
    emails: [
      { lead_id: "a", status: "sent", replied_at: null },
      { lead_id: "a", status: "sent", replied_at: "2026-12-10" },
      { lead_id: "b", status: "sent", replied_at: null },
      { lead_id: "c", status: "scheduled", replied_at: null },
    ],
    actions: [
      { lead_id: "a", kind: "linkedin_connect", status: "sent" },
      { lead_id: "b", kind: "linkedin_connect", status: "sent" },
      { lead_id: "a", kind: "linkedin_dm", status: "sent" },
      { lead_id: "c", kind: "linkedin_profile_view", status: "sent" },
      { lead_id: "d", kind: "whatsapp_message", status: "queued" },
    ],
    messages: [
      { lead_id: "a", channel: "linkedin", direction: "inbound", kind: "connection_accepted" },
      { lead_id: "a", channel: "linkedin", direction: "inbound", kind: "message" },
      { lead_id: "a", channel: "linkedin", direction: "inbound", kind: "message" },
      { lead_id: "z", channel: "linkedin", direction: "inbound", kind: "message" },
    ],
  });
  const by = Object.fromEntries(stats.map((s) => [s.channel, s]));

  it("counts people, not messages, for the reply rate", () => {
    expect(by.email).toMatchObject({ sent: 3, contacted: 2, replied: 1, replyRate: 50 });
    expect(by.linkedin).toMatchObject({ sent: 3, contacted: 2, replied: 1, replyRate: 50 });
  });

  it("leaves profile views and queued sends out of what was sent", () => {
    expect(by.linkedin.contacted).toBe(2);
    expect(by.whatsapp).toMatchObject({ sent: 0, contacted: 0, replyRate: 0 });
  });

  it("counts a reply only from someone contacted on that channel", () => {
    expect(by.linkedin.replied).toBe(1);
  });

  it("reports LinkedIn invites accepted", () => {
    expect(by.linkedin).toMatchObject({ invites: 2, accepted: 1 });
  });

  it("is on the Analytics overview, and a failed channel read does not fail the page", () => {
    const page = readFileSync("src/pages/Analytics.tsx", "utf8");
    expect(page).toContain('title="Replies by channel"');
    expect(page).toContain("ca.error ? [] :");
  });
});

describe("MCP channel tools", () => {
  it("are registered, read only and never select the session columns", () => {
    const index = readFileSync("src/lib/mcp/index.ts", "utf8");
    expect(index).toContain("listChannelAccountsTool");
    expect(index).toContain("listChannelMessagesTool");
    for (const name of ["list-channel-accounts", "list-channel-messages"]) {
      const src = readFileSync(`src/lib/mcp/tools/${name}.ts`, "utf8");
      expect(src).toContain("readOnlyHint: true");
      expect(src).toContain("planGate");
      expect(src).not.toContain('select("*")');
      const select = src.slice(src.indexOf(".select("), src.indexOf(")", src.indexOf(".select(")));
      expect(select).not.toMatch(/session|lease|proxy|qr_payload/);
    }
  });
});

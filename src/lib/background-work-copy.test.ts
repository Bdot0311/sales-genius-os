import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolveAgentTab } from "./agent-tab";

const TAB = readFileSync("src/components/agent/BackgroundWorkTab.tsx", "utf8");
const SERVER = readFileSync("supabase/functions/bulk-runs/index.ts", "utf8");
const PAGE = readFileSync("src/pages/Agent.tsx", "utf8");
const CHAT = readFileSync("supabase/functions/agent-chat/index.ts", "utf8");
const CHANGELOG = readFileSync("src/lib/changelog.ts", "utf8");
const APP = readFileSync("src/App.tsx", "utf8");

describe("background work explains itself and does not ask for a spend estimate", () => {
  it("describes the runs, missions, schedule, approval, guardrails, and the finish report", () => {
    expect(TAB).toContain("Only leads that already have an email");
    expect(TAB).toContain("already have a draft are skipped");
    expect(TAB).toContain("until you approve it");
    expect(TAB).toContain("AI usage limit is reached");
    expect(TAB).toContain("name, a company, and an email");
    expect(TAB).toContain("Approval leaves the drafts for you");
    expect(TAB).toContain("Autopilot queues a send");
    expect(TAB).toContain("send window");
    expect(TAB).toContain("Daily caps limit new leads");
    expect(TAB).toContain("note in the app and an email");
  });

  it("has no estimate control, and the server still prices a run before it is stored", () => {
    expect(TAB).not.toContain(">Estimate<");
    expect(TAB).not.toContain("estimated spend");
    expect(TAB).not.toContain("est_provider_usd");
    expect(TAB).not.toContain('action: "estimate"');
    expect(SERVER).toContain('b.action === "estimate"');
    expect(SERVER).toContain("estimateRun");
  });
});

describe("the agent tab is called Bulk runs", () => {
  it("uses that label, and the old query still opens it", () => {
    expect(PAGE).toContain(">Bulk runs</TabsTrigger>");
    expect(PAGE).toContain('value="bulk-runs"');
    expect(PAGE).not.toContain(">Background work<");
    expect(TAB).toContain("What bulk runs do");
    expect(TAB).toContain("No bulk runs yet");
    expect(TAB).not.toContain("background work");
    expect(resolveAgentTab("bulk-runs")).toBe("bulk-runs");
    expect(resolveAgentTab("background")).toBe("bulk-runs");
    expect(resolveAgentTab(null)).toBe("overview");
    expect(resolveAgentTab("inbox")).toBe("inbox");
  });

  it("rewrites a saved background link to the current query", () => {
    expect(PAGE).toContain('if (requestedTab !== "background") return;');
    expect(PAGE).toContain('next.set("tab", "bulk-runs")');
    expect(APP).toContain('to="/dashboard/agent?tab=bulk-runs"');
    expect(APP).not.toContain("tab=background");
  });

  it("tells the person to approve a run on Bulk runs", () => {
    expect(CHAT).toContain("AI Agent → Bulk runs");
    expect(CHAT).toContain("/dashboard/agent?tab=bulk-runs");
    expect(CHAT).not.toContain("AI Agent → Background work");
    expect(CHAT).not.toContain("tab=background");
    expect(CHANGELOG).toContain("AI Agent → Bulk runs");
    expect(CHANGELOG).toContain('href: "/dashboard/agent?tab=bulk-runs"');
    expect(CHANGELOG).not.toContain("AI Agent → Background work");
    expect(CHANGELOG).not.toContain("tab=background");
  });

  it("spells a cancelled run and counts one lead", () => {
    const control = CHAT.slice(CHAT.indexOf('if (name === "control_bulk_run")'));
    expect(control).toContain('cancel: "cancelled"');
    expect(control).not.toContain("${action}d");
    expect(CHAT).toContain('matchedCount === 1 ? "lead" : "leads"');
    expect(CHAT).not.toContain("${r.matched} leads");
  });
});

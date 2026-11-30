import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const TAB = readFileSync("src/components/agent/BackgroundWorkTab.tsx", "utf8");
const SERVER = readFileSync("supabase/functions/bulk-runs/index.ts", "utf8");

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

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { planCaps } from "../../supabase/functions/_shared/agent-mission-logic.ts";

const read = (p: string) => readFileSync(p, "utf8");

describe("agent missions on every plan", () => {
  it("needs only the kill switch, not a per-workspace grant", () => {
    const migration = read("drizzle/migrations/0158_agent_missions_all_plans.sql");
    const body = migration.slice(migration.indexOf("AS $$"));
    expect(body).toMatch(/name = 'agentMissions'/);
    expect(body).not.toMatch(/agent_mission_grants/);
    expect(read("supabase/functions/_shared/agent-mission-runner.ts")).not.toMatch(/agent_mission_grants/);
    expect(read("supabase/functions/_shared/agent-outbound-tools.ts")).not.toMatch(/agent_mission_grants/);
  });

  it("keeps each plan's own limits", () => {
    expect(planCaps("free")).toEqual({ dailyLeads: 25, autoSend: false });
    expect(planCaps("starter")).toEqual({ dailyLeads: 100, autoSend: true });
    expect(planCaps("growth").dailyLeads).toBe(300);
    expect(planCaps("pro").dailyLeads).toBe(750);
    expect(planCaps("agency").dailyLeads).toBe(-1);
  });

  it("is in the drizzle journal after 0157", () => {
    const tags = JSON.parse(read("drizzle/migrations/meta/_journal.json")).entries.map((e: { tag: string }) => e.tag);
    const poolIndex = tags.indexOf("0157_channel_worker_pools");
    expect(poolIndex).toBeGreaterThanOrEqual(0);
    expect(tags.slice(poolIndex, poolIndex + 2)).toEqual(["0157_channel_worker_pools", "0158_agent_missions_all_plans"]);
  });
});

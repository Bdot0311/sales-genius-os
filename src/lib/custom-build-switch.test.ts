import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PLAN_TO_AGENT_TIER, TIER_BLOCKED_TOOLS } from "../../supabase/functions/_shared/agent-tier-scope.ts";
import { DELEGATE_TO_AGENT, toolsAfterSwitchToCustom } from "./custom-build-switch";
import type { PlanType } from "./plan-features";

/**
 * Custom builds that already have employees must keep the lead tick.
 *
 * Preset roles receive team tools because they have employees. A custom build
 * receives them only when delegate_to_agent is in allowed_tools, and only on
 * a plan whose tier allows it. Two places were dropping that tick: rows saved
 * before the tick existed, and the switch from a preset role to Custom.
 */

const MIGRATION = readFileSync("drizzle/migrations/0126_custom_leads_keep_delegate.sql", "utf8");
const MIRROR = "supabase/migrations/20261208200000_custom_leads_keep_delegate.sql";

const plansThatMayLead = Object.entries(PLAN_TO_AGENT_TIER)
  .filter(([, tier]) => !(TIER_BLOCKED_TOOLS[tier] ?? []).includes(DELEGATE_TO_AGENT))
  .map(([plan]) => plan)
  .sort();

describe("existing custom leads gain delegate_to_agent", () => {
  it("is journalled exactly once and matches its supabase mirror", () => {
    const journal = JSON.parse(readFileSync("drizzle/migrations/meta/_journal.json", "utf8")) as {
      entries: { tag: string }[];
    };
    expect(journal.entries.filter((entry) => entry.tag === "0126_custom_leads_keep_delegate")).toHaveLength(1);
    expect(readFileSync(MIRROR, "utf8")).toBe(MIGRATION);
  });

  it("updates only custom builds that already have an employee", () => {
    expect(MIGRATION).toContain("SET allowed_tools");
    expect(MIGRATION).toContain("lead.role = 'custom'");
    expect(MIGRATION).toContain("employee.reports_to = lead.id");
    expect(MIGRATION).toContain("employee.user_id = lead.user_id");
    expect(MIGRATION).toContain("COALESCE(lead.allowed_tools, ARRAY[]::text[]) || ARRAY['delegate_to_agent']::text[]");
  });

  it("leaves a row that already lists the tool unchanged", () => {
    expect(MIGRATION).toContain(
      "NOT ('delegate_to_agent' = ANY (COALESCE(lead.allowed_tools, ARRAY[]::text[])))",
    );
  });

  it("limits the grant to plans whose agent tier allows leading", () => {
    // subscriptions.plan is what resolveAgentTier reads. The cast list is the
    // whole allow-list, so it has to be exactly the plans that tier permits.
    const listed = [...MIGRATION.matchAll(/'([a-z]+)'::public\.subscription_plan/g)].map((m) => m[1]).sort();
    expect(listed).toEqual(plansThatMayLead);
    expect(listed).toEqual(["agency", "elite", "growth", "pro"]);
    expect(MIGRATION).toContain("FROM public.subscriptions AS sub");
    expect(MIGRATION).not.toContain("plan_for_user");
  });
});

describe("switching a preset that has employees onto Custom", () => {
  const presetTools = ["list_leads", "draft_outreach", "send_drafts"];

  it("keeps the lead tick when the plan allows it", () => {
    for (const plan of ["growth", "pro", "agency"] as PlanType[]) {
      expect(toolsAfterSwitchToCustom({ tools: presetTools, hadEmployees: true, plan })).toEqual([
        ...presetTools,
        DELEGATE_TO_AGENT,
      ]);
    }
  });

  it("leaves the draft tools alone on free and starter", () => {
    for (const plan of ["free", "starter"] as PlanType[]) {
      expect(toolsAfterSwitchToCustom({ tools: presetTools, hadEmployees: true, plan })).toEqual(presetTools);
    }
  });

  it("leaves the draft tools alone when the agent has no employees", () => {
    expect(toolsAfterSwitchToCustom({ tools: presetTools, hadEmployees: false, plan: "growth" })).toEqual(presetTools);
  });

  it("keeps a single lead tick when the draft already has one", () => {
    const tools = [...presetTools, DELEGATE_TO_AGENT];
    expect(toolsAfterSwitchToCustom({ tools, hadEmployees: true, plan: "pro" })).toEqual(tools);
  });

  it("ticks the lead tool on an empty list, which is what Tick them myself starts from", () => {
    expect(toolsAfterSwitchToCustom({ tools: [], hadEmployees: true, plan: "agency" })).toEqual([DELEGATE_TO_AGENT]);
    expect(toolsAfterSwitchToCustom({ tools: null, hadEmployees: true, plan: "growth" })).toEqual([DELEGATE_TO_AGENT]);
    expect(toolsAfterSwitchToCustom({ tools: undefined, hadEmployees: true, plan: "starter" })).toEqual([]);
    expect(toolsAfterSwitchToCustom({ tools: null, hadEmployees: false, plan: "pro" })).toEqual([]);
  });

  it("uses the helper on both the describe-it card and Tick them myself", () => {
    const src = readFileSync("src/components/agent/ConfigTab.tsx", "utf8");
    const apply = src.slice(src.indexOf("const applyCustomDraft"), src.indexOf("Populate form from config"));
    const skip = src.slice(src.indexOf("onSkip={() => {"), src.indexOf("onCancel"));
    expect(apply).toContain("toolsAfterSwitchToCustom");
    expect(skip).toContain("toolsAfterSwitchToCustom");
    expect(apply.match(/toolsAfterSwitchToCustom/g)?.length).toBe(1);
    expect(skip.match(/toolsAfterSwitchToCustom/g)?.length).toBe(1);
  });
});

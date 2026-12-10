import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { accountAutonomy, approvalModeForRun } from "../../supabase/functions/_shared/account-autonomy";
import { agentTierForPlan, resolveAgentTier } from "../../supabase/functions/_shared/agent-tier-scope";
import { AGENT_TIERS, getAgentTier, type PlanType } from "./plan-features";

const AGENT = readFileSync("src/pages/Agent.tsx", "utf8");
const CHAT = readFileSync("src/pages/AgentChat.tsx", "utf8");
const SERVER = readFileSync("supabase/functions/agent-chat/index.ts", "utf8");
const RUNNER = readFileSync("supabase/functions/_shared/agent-mission-runner.ts", "utf8");
const MISSIONS = readFileSync("src/components/agent/AgentMissionsSection.tsx", "utf8");

describe("account autonomy", () => {
  it("is autonomous only for a paid tier whose profile says so", () => {
    for (const tier of ["starter", "growth", "pro", "elite", "agency"]) {
      expect(accountAutonomy({ tier, profileAutonomy: "autonomous" }), tier).toBe("autonomous");
      expect(accountAutonomy({ tier, profileAutonomy: "approval" }), tier).toBe("approval");
      expect(accountAutonomy({ tier, profileAutonomy: null }), tier).toBe("approval");
    }
  });

  it("a run body cannot force a send the account does not allow", () => {
    expect(approvalModeForRun({
      eventRun: false,
      requestedMode: "autonomous",
      tier: "free",
      profileAutonomy: "autonomous",
    })).toBe(true);
    expect(approvalModeForRun({
      eventRun: false,
      requestedMode: "autonomous",
      tier: "pro",
      profileAutonomy: "approval",
    })).toBe(true);
    expect(approvalModeForRun({
      eventRun: false,
      requestedMode: "autonomous",
      tier: "pro",
      profileAutonomy: "autonomous",
    })).toBe(false);
    expect(approvalModeForRun({
      eventRun: false,
      requestedMode: null,
      tier: "pro",
      profileAutonomy: "autonomous",
    })).toBe(false);
    expect(approvalModeForRun({
      eventRun: false,
      requestedMode: "approval",
      tier: "pro",
      profileAutonomy: "autonomous",
    })).toBe(true);
    expect(approvalModeForRun({
      eventRun: true,
      requestedMode: "autonomous",
      tier: "free",
      profileAutonomy: "autonomous",
    })).toBe(true);
    expect(approvalModeForRun({
      eventRun: true,
      requestedMode: "autonomous",
      tier: "pro",
      profileAutonomy: "approval",
      profileReadFailed: true,
    })).toBe(true);
  });

  it("stays on approval for the free plan, an unknown plan, and a failed read", () => {
    expect(accountAutonomy({ tier: "free", profileAutonomy: "autonomous" })).toBe("approval");
    expect(accountAutonomy({ tier: null, profileAutonomy: "autonomous" })).toBe("approval");
    expect(accountAutonomy({ tier: "nope", profileAutonomy: "autonomous" })).toBe("approval");
    expect(accountAutonomy({
      tier: "elite",
      profileAutonomy: "autonomous",
      profileReadFailed: true,
    })).toBe("approval");
    expect(accountAutonomy({
      tier: "elite",
      profileAutonomy: "autonomous",
      tierReadFailed: true,
    })).toBe("approval");
  });

  it("agrees with the plan table the agent page and the server both use", () => {
    for (const spec of Object.values(AGENT_TIERS)) {
      expect(accountAutonomy({ tier: spec.id, profileAutonomy: "autonomous" }), spec.id)
        .toBe(spec.autoSend ? "autonomous" : "approval");
    }
    for (const plan of ["free", "starter", "growth", "pro", "agency"] as const) {
      const serverTier = agentTierForPlan(plan);
      const ui = getAgentTier(plan as PlanType);
      expect(accountAutonomy({ tier: serverTier, profileAutonomy: "autonomous" }), plan)
        .toBe(ui.autoSend ? "autonomous" : "approval");
      expect(accountAutonomy({ tier: ui.id, profileAutonomy: "autonomous" }), `${plan} ui`)
        .toBe(ui.autoSend ? "autonomous" : "approval");
    }
  });

  it("does not tell a free account that full autonomy is on", () => {
    const handler = AGENT.slice(AGENT.indexOf("const handleAutonomyChange"), AGENT.indexOf("const handleToggle"));
    const guard = handler.indexOf("accountAutonomy(");
    const success = handler.indexOf("Full autonomy on for all your agents");
    expect(guard).toBeGreaterThan(-1);
    expect(success).toBeGreaterThan(guard);
    expect(handler.slice(guard, success)).toContain('allowed !== "autonomous"');
    expect(handler.slice(guard, success)).toContain("return;");
    expect(AGENT).toContain('update({ agent_autonomy: value }).eq("id", userId)');
    expect(CHAT).toContain("shownAutonomy === \"autonomous\"");
    expect(CHAT).toContain("tierReadFailed: planLoading");
    expect(CHAT).not.toMatch(/\{autonomy === "autonomous"/);
    expect(CHAT).toContain("if (!error && data?.agent_autonomy === \"autonomous\")");
  });

  it("scheduled missions use the same rule and the screen cannot pick a different one", () => {
    expect(RUNNER).toContain("accountAutonomy(");
    expect(RUNNER).toContain("profileReadFailed: Boolean(autonomyError)");
    expect(RUNNER).toContain("tierReadFailed: Boolean(subscriptionError)");
    expect(RUNNER).toContain('sendHold.hold || !canAutopilotMission(actor) ? "approval"');
    expect(RUNNER).not.toContain("effectiveMode(");
    expect(MISSIONS).toContain("accountAutonomy(");
    expect(MISSIONS).not.toContain('value="autopilot"');
    expect(MISSIONS).not.toContain("mode: form.mode");
  });

  it("the chat turn fails a bad profile or plan read closed to approval", () => {
    const decision = SERVER.slice(SERVER.indexOf("const { data: autonomyProfile"), SERVER.indexOf("const autoContinue"));
    expect(decision).toContain("accountAutonomy(");
    expect(decision).toContain("profileReadFailed: Boolean(autonomyError)");
    expect(decision).not.toContain('autonomyTier !== "free" &&');
  });
});

describe("resolveAgentTier", () => {
  const admin = (result: { data: unknown; error: unknown }) => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => result,
        }),
      }),
    }),
  });

  it("uses the plan when the read succeeds", async () => {
    await expect(resolveAgentTier(admin({ data: { plan: "growth" }, error: null }), "user")).resolves.toBe("growth");
    await expect(resolveAgentTier(admin({ data: null, error: null }), "user")).resolves.toBe("free");
  });

  it("fails closed when the read errors, even if a plan came back with it", async () => {
    await expect(resolveAgentTier(
      admin({ data: { plan: "elite" }, error: { message: "permission denied" } }),
      "user",
    )).resolves.toBe("free");
    await expect(resolveAgentTier(
      admin({ data: null, error: { message: "timeout" } }),
      "user",
    )).resolves.toBe("free");
  });

  it("fails closed when the client throws", async () => {
    const throwing = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => {
              throw new Error("network");
            },
          }),
        }),
      }),
    };
    await expect(resolveAgentTier(throwing, "user")).resolves.toBe("free");
  });
});

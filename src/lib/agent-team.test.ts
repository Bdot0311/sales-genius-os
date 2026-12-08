import { describe, expect, it } from "vitest";
import { leadOptionsFor, teamsAllowed } from "./agent-team";
import {
  MAX_TEAM_CHAIN_DEPTH,
  TEAM_TOOL_DEFS,
  TEAM_TOOL_NAMES,
  employeeTeamPrompt,
  handoffBrief,
  leadTeamPrompt,
  reportMessage,
  teamNotes,
  tierAllowsTeams,
} from "../../supabase/functions/_shared/agent-team.ts";
import { TIER_BLOCKED_TOOLS } from "./agent-tier-tools";
import { readFileSync } from "node:fs";

const a = (id: string, reports_to: string | null = null) => ({ id, agent_name: id.toUpperCase(), reports_to });

describe("agent teams", () => {
  it("are offered only on plans with more than one build", () => {
    expect(teamsAllowed(1)).toBe(false);
    expect(teamsAllowed(3)).toBe(true);
    expect(teamsAllowed(-1)).toBe(true);
    expect(tierAllowsTeams("free")).toBe(false);
    expect(tierAllowsTeams("starter")).toBe(false);
    for (const t of ["growth", "pro", "elite"]) expect(tierAllowsTeams(t)).toBe(true);
    // Every tier the backend knows is decided one way or the other.
    for (const t of Object.keys(TIER_BLOCKED_TOOLS)) expect(typeof tierAllowsTeams(t)).toBe("boolean");
  });

  it("allow one level only", () => {
    const agents = [a("lead"), a("emp", "lead"), a("solo")];
    expect(leadOptionsFor(agents[0], agents)).toEqual([]); // a lead cannot report to anyone
    expect(leadOptionsFor(agents[1], agents).map((x) => x.id)).toEqual(["lead", "solo"]);
    expect(leadOptionsFor(agents[2], agents).map((x) => x.id)).toEqual(["lead"]); // never an employee
  });

  it("give the lead its tools and roster, and keep them out of the grantable catalog", () => {
    expect(TEAM_TOOL_DEFS.map((d) => d.function.name)).toEqual([...TEAM_TOOL_NAMES]);
    const src = readFileSync("supabase/functions/agent-chat/index.ts", "utf8");
    const tools = src.slice(src.indexOf("const TOOLS = ["), src.indexOf("\n];", src.indexOf("const TOOLS = [")));
    for (const name of TEAM_TOOL_NAMES) expect(tools).not.toContain(`name: "${name}"`);
    const prompt = leadTeamPrompt([{ id: "e1", agent_name: "Scout", role: "lead_gen" }], [], 0);
    expect(prompt).toContain("Scout (id e1, role lead_gen)");
    expect(prompt).not.toContain("hand-off limit");
    expect(leadTeamPrompt([], [], 0)).toBe("");
    expect(leadTeamPrompt([{ id: "e1", agent_name: "Scout", role: "lead_gen" }], [], MAX_TEAM_CHAIN_DEPTH)).toContain("hand-off limit");
  });

  it("carry context between agents", () => {
    const brief = handoffBrief("Boss", "Find 20 coaches", "ICP: business coaches, must have email");
    expect(brief).toContain("Task from Boss");
    expect(brief).toContain("must have email");
    const notes = teamNotes([
      { task: "Find coaches", status: "done", result: "Saved 20 leads: ids a,b", employee_name: "Scout" },
      { task: "Draft emails", status: "running", employee_name: "Writer" },
    ]);
    expect(notes).toContain("DONE Scout");
    expect(notes).toContain("ids a,b");
    expect(notes).toContain("RUNNING Writer");
    expect(employeeTeamPrompt("Boss", [])).toContain("not the user typing");
    expect(reportMessage("Scout", "Find coaches", "", true)).toContain("could not finish");
    expect(reportMessage("Scout", "Find coaches", "x".repeat(10000), false).length).toBeLessThan(6300);
  });
});

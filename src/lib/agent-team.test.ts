import { describe, expect, it } from "vitest";
import { leadOptionsFor, teamsAllowed } from "./agent-team";
import {
  HANDOFF_RUNNING_WINDOW_MS,
  actionsOnRecord,
  MAX_TEAM_CHAIN_DEPTH,
  STALE_HANDOFF_RESULT,
  TEAM_TOOL_DEFS,
  TEAM_TOOL_NAMES,
  employeeTeamPrompt,
  freshRunningCount,
  handoffBrief,
  isFreshRunningHandoff,
  isStaleRunningHandoff,
  leadTeamPrompt,
  leadWakeSource,
  reportMessage,
  runningHandoffCutoff,
  shouldWakeLeadAfterClose,
  shouldWakeLeadAtTurnEnd,
  teamNotes,
  tierAllowsTeams,
} from "../../supabase/functions/_shared/agent-team.ts";
import { TIER_BLOCKED_TOOLS } from "./agent-tier-tools";
import { backgroundDraftCopy, sweepCopy } from "../../supabase/functions/_shared/agent-step-present.ts";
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
    const withTools = leadTeamPrompt(
      [{ id: "e2", agent_name: "Hunter", role: "custom", allowed_tools: ["find_leads", "save_agent_mission"] }],
      [],
      0,
    );
    expect(withTools).toContain("Hunter (id e2, role custom; tools: find_leads, save_agent_mission)");
    expect(withTools).toContain("STANDING OR DAILY JOBS are missions");
    expect(withTools).toContain("OVERRIDES ANY SCOPE RULE");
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

const NOW = Date.parse("2026-12-08T12:00:00.000Z");
const WINDOW = HANDOFF_RUNNING_WINDOW_MS;
const atCutoff = new Date(NOW - WINDOW).toISOString();
const staleAt = new Date(NOW - WINDOW - 1).toISOString();
const historyReadAt = new Date(NOW - 60_000).toISOString();
const completedAfterRead = new Date(NOW - 30_000).toISOString();
const completedBeforeRead = new Date(NOW - 120_000).toISOString();

describe("stale running hand-offs", () => {
  it("treat a running row older than the window as dead, and one inside it as live", () => {
    expect(WINDOW).toBe(30 * 60 * 1000);
    expect(runningHandoffCutoff(NOW)).toBe(atCutoff);
    expect(isFreshRunningHandoff({ status: "running", created_at: atCutoff }, NOW)).toBe(true);
    expect(isStaleRunningHandoff({ status: "running", created_at: atCutoff }, NOW)).toBe(false);
    expect(isFreshRunningHandoff({ status: "running", created_at: staleAt }, NOW)).toBe(false);
    expect(isStaleRunningHandoff({ status: "running", created_at: staleAt }, NOW)).toBe(true);
    // Unknown age stays in flight so a live row is not hidden.
    expect(isFreshRunningHandoff({ status: "running" }, NOW)).toBe(true);
    expect(isFreshRunningHandoff({ status: "running", created_at: "not-a-date" }, NOW)).toBe(true);
    expect(isStaleRunningHandoff({ status: "done", created_at: staleAt }, NOW)).toBe(false);
    expect(isStaleRunningHandoff({ status: "failed", created_at: staleAt }, NOW)).toBe(false);
  });

  it("do not let a stale running row count toward the lead's wait", () => {
    const rows = [
      { status: "running", created_at: staleAt },
      { status: "running", created_at: atCutoff },
      { status: "done", created_at: staleAt },
      { status: "failed", created_at: atCutoff },
    ];
    expect(freshRunningCount(rows, NOW)).toBe(1);
  });

  it("drop a stale running row from the team notes", () => {
    const notes = teamNotes(
      [
        { task: "Old research", status: "running", employee_name: "Old", created_at: staleAt },
        { task: "Fresh draft", status: "running", employee_name: "New", created_at: atCutoff },
      ],
      NOW,
    );
    expect(notes).not.toContain("RUNNING Old");
    expect(notes).toContain("RUNNING New");
    expect(STALE_HANDOFF_RESULT).toContain("30-minute");
    expect(STALE_HANDOFF_RESULT.length).toBeGreaterThan(40);
  });
});

describe("waking the lead", () => {
  const doneAfterRead = { status: "done", created_at: atCutoff, completed_at: completedAfterRead };
  const failedAfterRead = { status: "failed", created_at: staleAt, completed_at: completedAfterRead };

  it("wakes after a close only when nothing fresh is running and the lead is idle", () => {
    expect(shouldWakeLeadAfterClose({ closedAny: true, freshRunning: 0, leadRunStatus: "idle" })).toBe(true);
    expect(shouldWakeLeadAfterClose({ closedAny: true, freshRunning: 0, leadRunStatus: null })).toBe(true);
    expect(shouldWakeLeadAfterClose({ closedAny: true, freshRunning: 0, leadRunStatus: undefined })).toBe(true);
    // A fast failure that was not the last running hand-off must not wake.
    expect(shouldWakeLeadAfterClose({ closedAny: true, freshRunning: 1, leadRunStatus: "idle" })).toBe(false);
    expect(shouldWakeLeadAfterClose({ closedAny: true, freshRunning: 2, leadRunStatus: "idle" })).toBe(false);
    // The lead is mid-turn: it wakes itself at the end, so this path must not.
    expect(shouldWakeLeadAfterClose({ closedAny: true, freshRunning: 0, leadRunStatus: "running" })).toBe(false);
    expect(shouldWakeLeadAfterClose({ closedAny: false, freshRunning: 0, leadRunStatus: "idle" })).toBe(false);
  });

  it("wakes at the end of a lead turn for reports that arrived after history was read", () => {
    const base = {
      willContinue: false,
      leadHasTeam: true,
      alreadyWoke: false,
      historyReadAt,
      nowMs: NOW,
    };
    expect(shouldWakeLeadAtTurnEnd({ ...base, handoffs: [doneAfterRead] })).toBe(true);
    expect(shouldWakeLeadAtTurnEnd({ ...base, handoffs: [failedAfterRead] })).toBe(true);
    // A later pass of the same run will not continue, but it already loaded the report.
    expect(shouldWakeLeadAtTurnEnd({
      ...base,
      handoffs: [{ status: "done", completed_at: completedBeforeRead }],
    })).toBe(false);
    expect(shouldWakeLeadAtTurnEnd({ ...base, willContinue: true, handoffs: [doneAfterRead] })).toBe(false);
    expect(shouldWakeLeadAtTurnEnd({ ...base, leadHasTeam: false, handoffs: [doneAfterRead] })).toBe(false);
    expect(shouldWakeLeadAtTurnEnd({ ...base, alreadyWoke: true, handoffs: [doneAfterRead] })).toBe(false);
    expect(shouldWakeLeadAtTurnEnd({
      ...base,
      handoffs: [{ status: "running", created_at: atCutoff }, doneAfterRead],
    })).toBe(false);
    // The stuck row is older than the window, so it does not block the wake.
    expect(shouldWakeLeadAtTurnEnd({
      ...base,
      handoffs: [{ status: "running", created_at: staleAt }, failedAfterRead],
    })).toBe(true);
    expect(shouldWakeLeadAtTurnEnd({
      ...base,
      handoffs: [{ status: "running", created_at: staleAt }],
    })).toBe(false);
    expect(shouldWakeLeadAtTurnEnd({ ...base, historyReadAt: "not-a-date", handoffs: [doneAfterRead] })).toBe(false);
  });

  it("never lets the closer and the end of the turn both be the one to wake", () => {
    const handoffs = [failedAfterRead];
    const shared = {
      closedAny: true,
      willContinue: false,
      leadHasTeam: true,
      alreadyWoke: false,
      historyReadAt,
      nowMs: NOW,
      handoffs,
    };
    // Lead still in the turn that loaded history before the report. Only the
    // end of that turn may wake.
    expect(leadWakeSource({ ...shared, leadRunStatus: "running" })).toBe("end_of_turn");
    // Lead already idle. The closer wakes, and the end-of-turn path stands down.
    expect(leadWakeSource({ ...shared, leadRunStatus: "idle" })).toBe("after_close");
    expect(leadWakeSource({ ...shared, leadRunStatus: "running", alreadyWoke: true })).toBe(null);
    expect(leadWakeSource({
      ...shared,
      closedAny: false,
      leadRunStatus: "idle",
    })).toBe("end_of_turn");
    expect(leadWakeSource({
      ...shared,
      leadRunStatus: "idle",
      handoffs: [{ status: "running", created_at: atCutoff }, failedAfterRead],
    })).toBe(null);
  });

  it("keeps the close, the expiry sweep, and the end-of-turn wake wired in the chat handler", () => {
    const src = readFileSync("supabase/functions/agent-chat/index.ts", "utf8");
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    // Context load, delegate, and the shared close. A second sweep is a no-op
    // because the update only matches status = 'running'.
    expect(code.match(/expireStaleHandoffs\(/g)?.length).toBe(3);
    expect(code.match(/settleHandoff\(/g)?.length).toBe(2);
    expect(code).toContain('.eq("status", "running")');
    expect(code).toContain('.gte("created_at", cutoff)');
    expect(code).toContain("shouldWakeLeadAfterClose(");
    expect(code).toContain("shouldWakeLeadAtTurnEnd(");
    expect(code).toContain("wake_claimed_at");
    // The lead is released before the end-of-turn wake, so a closer that
    // finishes in that window observes an idle lead and the claim picks one.
    expect(code).toContain("await releaseRunClaim?.();\n      await wakeLeadForTurn?.();");
    const migration = readFileSync("drizzle/migrations/0124_agent_team_wake_claim.sql", "utf8");
    const mirror = readFileSync("supabase/migrations/20261208180000_agent_team_wake_claim.sql", "utf8");
    expect(mirror).toBe(migration);
    expect(migration).toContain("ADD COLUMN IF NOT EXISTS wake_claimed_at timestamptz");
    // 0123 is already on main. Editing its CREATE TABLE would not add the
    // column once that statement has run.
    expect(readFileSync("drizzle/migrations/0123_agent_teams.sql", "utf8")).not.toContain("wake_claimed_at");
  });
});

/** The done half of the line, before ". not done:". "not done" contains "done". */
function doneSection(line: string): string {
  return line.split(". not done:")[0];
}

describe("actions on record", () => {
  it("says plainly when an employee changed nothing", () => {
    expect(actionsOnRecord([{ name: "list_recent_replies", status: "ok" }])).toContain("none");
  });

  it("lists real work, and an approval preview as not done", () => {
    const line = actionsOnRecord([
      { name: "draft_outreach", status: "ok", label: "Drafted 2" },
      { name: "send_outreach", status: "ok", label: "Waiting for your approval" },
    ]);
    expect(line).toContain("done: draft_outreach (Drafted 2)");
    expect(line).toContain(
      "not done: send_outreach (Waiting for your approval): waiting for the user's go-ahead, nothing sent",
    );
    expect(doneSection(line)).not.toContain("send_outreach");
  });

  it("reports approval previews and quality holds as not done, and real queues as done", () => {
    const background = backgroundDraftCopy(4);
    const sweep = sweepCopy({ queued: 3, pool: 10, beyondLimit: 0, cap: 500 });
    const line = actionsOnRecord([
      { name: "send_drafts", status: "queued", label: "Waiting for your go-ahead" },
      { name: "send_outreach", status: "queued", label: "Held for review — low quality score" },
      { name: "enroll_lead_in_sequence", status: "queued", label: "Waiting for your go-ahead" },
      { name: "run_full_agent", status: "queued", label: "Waiting for your go-ahead" },
      { name: "draft_outreach", status: "ok", label: "Drafted emails" },
      { name: "send_outreach", status: "ok", label: "Sent email" },
      { name: "draft_outreach", status: "queued", label: background.label },
      { name: "draft_outreach", status: "queued", label: sweep.label },
      { name: "send_drafts", status: "error", label: "Send failed" },
      { name: "delete_drafts", status: "refused", label: "Delete refused" },
      { name: "schedule_drafts", status: "ok", label: "Scheduled email" },
    ]);

    expect(line).toContain("done: draft_outreach (Drafted emails); send_outreach (Sent email)");
    expect(line).toContain(`draft_outreach (${background.label}), queued`);
    expect(line).toContain(`draft_outreach (${sweep.label}), queued`);
    expect(line).toContain("schedule_drafts (Scheduled email)");
    expect(line).toContain(
      "not done: send_drafts (Waiting for your go-ahead): waiting for the user's go-ahead, nothing sent",
    );
    expect(line).toContain(
      "send_outreach (Held for review — low quality score): held for review, nothing sent",
    );
    expect(line).toContain(
      "enroll_lead_in_sequence (Waiting for your go-ahead): waiting for the user's go-ahead, nothing sent",
    );
    expect(line).toContain(
      "run_full_agent (Waiting for your go-ahead): waiting for the user's go-ahead, nothing sent",
    );
    expect(line).toContain("send_drafts (Send failed): error");
    expect(line).toContain("delete_drafts (Delete refused): refused");
    const done = doneSection(line);
    expect(done).not.toContain("Waiting for your go-ahead");
    expect(done).not.toContain("Held for review");
    expect(done).not.toContain("Send failed");
    expect(done).not.toContain("Delete refused");
  });

  it("does not call a preview-only turn done, or a turn that changed nothing", () => {
    const preview = actionsOnRecord([
      { name: "send_outreach", status: "queued", label: "Waiting for your go-ahead" },
      { name: "send_outreach", status: "queued", label: "Held for review — low quality score" },
    ]);
    expect(preview).toContain("not done:");
    expect(preview).not.toMatch(/\*\*Actions on record \(from the system\):\*\* done:/);
    expect(preview).not.toContain("none");
    expect(preview).not.toContain(", queued");
  });

  it("uses the preview labels the chat handler actually pushes", () => {
    const src = readFileSync("supabase/functions/agent-chat/index.ts", "utf8");
    const hold = src.indexOf(
      'label: forceApproval ? "Held for review — low quality score" : "Waiting for your go-ahead"',
    );
    expect(hold).toBeGreaterThan(-1);
    expect(src.slice(hold, hold + 180)).toContain('status: "queued"');
    // Enrol and run_full_agent. The send gate above uses the ternary, not this string.
    expect(src.match(/label: "Waiting for your go-ahead"/g)?.length).toBe(2);
    expect(backgroundDraftCopy(1).label).toBe("Writing them in the background");
    expect(sweepCopy({ queued: 1, pool: 1, beyondLimit: 0, cap: 500 }).label).toBe("Added the rest to the queue");
  });

  it("sits above the report so clipping a long report cannot drop it", () => {
    const msg = reportMessage("Scout", "Find coaches", "x".repeat(10000), false, actionsOnRecord([]));
    expect(msg.indexOf("Actions on record")).toBeLessThan(200);
  });

  it("tells employees nobody reads their chat, and the lead to trust only the record", () => {
    expect(employeeTeamPrompt("Lead", [])).toContain("Nobody reads this chat");
    expect(leadTeamPrompt([{ id: "e1", agent_name: "Scout", role: "full_cycle" }], [], 0)).toContain("Actions on record");
  });
});

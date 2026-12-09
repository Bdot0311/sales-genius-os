// Agent teams: a lead agent hands work to the agents that report to it.
//
// Plans with more than one agent build (growth, pro, elite) can set an agent's
// `reports_to`. The lead then gets two extra tools, delegate_to_agent and
// get_team_updates. Each delegation runs the employee in its own chat thread
// with a self-contained brief, and the employee's final report is posted back
// into the lead's thread. That report is ordinary conversation history for the
// lead, so the context the employee produced is never lost between agents.
//
// These tools are deliberately NOT in agent-chat's TOOLS array or the custom
// build picker: they are not grantable one by one, they follow from the team
// structure the owner sets.

import { isUnsentSendLabel, MUTATION_TOOLS, type ToolEventLike } from "./claim-check.ts";

export type TeamTier = "free" | "starter" | "growth" | "pro" | "elite";

/** Tiers whose plans include more than one agent build. */
export const TEAM_TIERS: TeamTier[] = ["growth", "pro", "elite"];

export const tierAllowsTeams = (tier: string): boolean =>
  (TEAM_TIERS as string[]).includes(tier);

/**
 * How many hand-offs one user request may chain. The lead is woken when its
 * employees report, and that wake may delegate again; without a bound, two
 * agents could hand work back and forth forever on the user's credits.
 */
export const MAX_TEAM_CHAIN_DEPTH = 5;

/** Longest employee report copied back into the lead's thread. */
export const MAX_REPORT_CHARS = 6000;

/**
 * How long a hand-off may stay `running` before it is treated as dead.
 *
 * The delegate busy check uses this same window. A newer hand-off is allowed
 * once the window passes, so a `running` row older than the window must not
 * keep counting as in flight — that is what left the lead asleep forever
 * after an employee run died without a final pass.
 */
export const HANDOFF_RUNNING_WINDOW_MS = 30 * 60 * 1000;

/** Stored on a hand-off that was closed because it outlived the window, and posted into the lead's thread. */
export const STALE_HANDOFF_RESULT =
  "This hand-off stayed running past the 30-minute limit without a final report, so it was closed. The employee did not finish; nothing further was done on this task.";

export interface HandoffTiming {
  status: string;
  created_at?: string | null;
  completed_at?: string | null;
}

/** ISO timestamp: running rows created strictly before this are stale. */
export function runningHandoffCutoff(nowMs: number, windowMs = HANDOFF_RUNNING_WINDOW_MS): string {
  return new Date(nowMs - windowMs).toISOString();
}

/**
 * A `running` row that still counts as in flight.
 *
 * A missing or unparseable `created_at` stays fresh, so a live row is not
 * hidden just because its timestamp could not be read. Done and failed rows
 * are never in flight.
 */
export function isFreshRunningHandoff(
  handoff: { status: string; created_at?: string | null },
  nowMs: number,
  windowMs = HANDOFF_RUNNING_WINDOW_MS,
): boolean {
  if (handoff.status !== "running") return false;
  if (!handoff.created_at) return true;
  const created = new Date(handoff.created_at).getTime();
  if (Number.isNaN(created)) return true;
  return nowMs - created <= windowMs;
}

export function isStaleRunningHandoff(
  handoff: { status: string; created_at?: string | null },
  nowMs: number,
  windowMs = HANDOFF_RUNNING_WINDOW_MS,
): boolean {
  return handoff.status === "running" && !isFreshRunningHandoff(handoff, nowMs, windowMs);
}

/** How many hand-offs still block the lead. Stale `running` rows do not count. */
export function freshRunningCount(
  handoffs: { status: string; created_at?: string | null }[],
  nowMs: number,
  windowMs = HANDOFF_RUNNING_WINDOW_MS,
): number {
  return handoffs.filter((h) => isFreshRunningHandoff(h, nowMs, windowMs)).length;
}

/**
 * After this caller closed a hand-off (finished, failed to start, or expired):
 * wake the lead only when nothing fresh is still running and the lead is not
 * mid-turn.
 *
 * A running lead already loaded its history, so a wake from here would run
 * a second turn beside the one that has not seen the report yet. That lead
 * schedules its own wake when the turn ends. Skipping here is what keeps the
 * two from both firing.
 */
export function shouldWakeLeadAfterClose(input: {
  closedAny: boolean;
  freshRunning: number;
  leadRunStatus: string | null | undefined;
}): boolean {
  if (!input.closedAny) return false;
  if (input.freshRunning > 0) return false;
  if (input.leadRunStatus === "running") return false;
  return true;
}

/**
 * End of a lead turn that will not continue.
 *
 * Wake when a hand-off completed after this pass read its history and nothing
 * fresh is still running. Completions from before the read were already in
 * that history, so waking again would spend another turn on reports the lead
 * has already seen. `alreadyWoke` covers a wake this same request already
 * scheduled. Across requests, only the caller that fills `wake_claimed_at`
 * actually wakes.
 */
export function shouldWakeLeadAtTurnEnd(input: {
  willContinue: boolean;
  leadHasTeam: boolean;
  alreadyWoke: boolean;
  historyReadAt: string;
  nowMs: number;
  handoffs: HandoffTiming[];
}): boolean {
  if (input.willContinue || !input.leadHasTeam || input.alreadyWoke) return false;
  if (freshRunningCount(input.handoffs, input.nowMs) > 0) return false;
  const readAt = new Date(input.historyReadAt).getTime();
  if (Number.isNaN(readAt)) return false;
  return input.handoffs.some((h) => completedAfter(h, readAt));
}

function completedAfter(handoff: HandoffTiming, readAtMs: number): boolean {
  if (handoff.status !== "done" && handoff.status !== "failed") return false;
  if (!handoff.completed_at) return false;
  const completed = new Date(handoff.completed_at).getTime();
  return !Number.isNaN(completed) && completed >= readAtMs;
}

/**
 * The one place a wake may be scheduled when both decisions are in view.
 *
 * A closer wakes an idle lead. A running lead is woken by its own end of
 * turn instead. The two answers cannot both be yes: once the closer is going
 * to wake, the end-of-turn path stands down.
 */
export function leadWakeSource(input: {
  closedAny: boolean;
  leadRunStatus: string | null | undefined;
  willContinue: boolean;
  leadHasTeam: boolean;
  alreadyWoke: boolean;
  historyReadAt: string;
  nowMs: number;
  handoffs: HandoffTiming[];
}): "after_close" | "end_of_turn" | null {
  const freshRunning = freshRunningCount(input.handoffs, input.nowMs);
  if (shouldWakeLeadAfterClose({
    closedAny: input.closedAny,
    freshRunning,
    leadRunStatus: input.leadRunStatus,
  })) {
    return "after_close";
  }
  if (shouldWakeLeadAtTurnEnd(input)) return "end_of_turn";
  return null;
}

export const TEAM_TOOL_NAMES = ["delegate_to_agent", "get_team_updates"] as const;

export const TEAM_TOOL_DEFS = [
  {
    type: "function",
    function: {
      name: "delegate_to_agent",
      description:
        "Hand a task to one of the agents on your team. It runs in the background in that agent's own chat, " +
        "with that agent's own tools, and its report is posted back into this chat when it finishes. " +
        "The employee CANNOT see this conversation: put everything it needs in task and context " +
        "(ICP, lead ids or names, counts, constraints, what the user asked for). " +
        "Hand independent pieces to different employees in the same step so they work in parallel.",
      parameters: {
        type: "object",
        properties: {
          agent_id: { type: "string", description: "The employee's id, from the TEAM list in your instructions." },
          task: { type: "string", description: "What the employee must do, in one or two sentences, with the expected result." },
          context: {
            type: "string",
            description: "Everything the employee needs from this conversation: the user's words, constraints, lead ids, earlier results.",
          },
        },
        required: ["agent_id", "task"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_team_updates",
      description:
        "See the work you handed to your team from this chat: which tasks are still running, and each finished employee's report.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
];

export interface TeamMember {
  id: string;
  agent_name: string | null;
  role: string | null;
  allowed_tools?: string[] | null;
}

export interface TeamHandoff {
  id?: string;
  employee_agent_id?: string | null;
  employee_name?: string | null;
  task: string;
  status: string;
  result?: string | null;
  created_at?: string;
}

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;

const memberName = (m: TeamMember) => m.agent_name?.trim() || "Unnamed agent";

/** Prompt section for a lead agent: who is on the team and how to use them. */
export function leadTeamPrompt(employees: TeamMember[], recent: TeamHandoff[], chainDepth: number): string {
  if (!employees.length) return "";
  const roster = employees
    .map((m) => {
      const tools = (m.allowed_tools ?? []).filter(Boolean);
      const toolText = tools.length ? `; tools: ${tools.join(", ")}` : "";
      return `- ${memberName(m)} (id ${m.id}, role ${m.role ?? "full_cycle"}${toolText})`;
    })
    .join("\n");
  const notes = teamNotes(recent);
  const atLimit = chainDepth >= MAX_TEAM_CHAIN_DEPTH;
  return `
TEAM: You are the lead agent. These agents report to you:
${roster}
- Use delegate_to_agent to hand an employee work that fits its role, instead of doing that work yourself when an employee is better suited. Each employee only has its own tools.
- THIS OVERRIDES ANY SCOPE RULE ABOVE THAT SAYS TO REFUSE OR TO SWITCH AGENTS: work outside your own tools is not out of scope when an employee's tools cover it. Hand it to that employee. Only say the team cannot do something when neither you nor any employee listed above holds the tool it needs, and then name the tool or action to tick, not "switch agents".
- STANDING OR DAILY JOBS are missions: save_agent_mission with the employee's id as agent_config_id, one mission per employee, each with its own goal and schedule. If you hold save_agent_mission, create them yourself. If you do not but an employee does, delegate the mission setup to that employee, giving every employee's id and goal in the brief. If nobody on the team holds it, tell the user to tick Missions in this lead's Allowed actions, and say exactly which mission you would set for each employee.
- An employee cannot see this chat. Every brief must stand alone: the goal, the ICP or criteria, lead ids, counts, deadlines, and what to report back.
- Employees run in the background. After delegating, tell the user who is working on what, then stop. Do not wait, poll, or claim their results. Their reports arrive in this chat as "Update from <agent>" messages, and you will be woken to continue once they all finish.
- Every update ends its first part with an "Actions on record" line. The system writes that line from the employee's actual tool calls; the employee cannot change it. Tell the user only the work that line shows. When the employee's own words claim more (a draft written, a reply sent, follow-ups queued) and the line does not show it, say plainly that it was not done, and hand it again or name what is missing. Never pass on a claim the line does not back.
- Employees cannot ask the user anything. When an employee leaves a draft waiting on the user's yes, you ask the user, in this chat.
- When reports arrive, build on them: pass one employee's results (for example the lead ids another found) into the next employee's brief, and give the user the combined outcome.
- Messages starting "[Team update]" come from the system, not the user.${
    atLimit
      ? "\n- This request has reached its hand-off limit. Do not delegate again; finish with what the team has produced and tell the user what is left."
      : ""
  }${notes}`;
}

/** Prompt section for an employee working on a hand-off. */
export function employeeTeamPrompt(leadName: string, recent: TeamHandoff[]): string {
  return `
TEAM ROLE: You work for the lead agent ${leadName}. The message you are answering is a task brief from ${leadName}, written for the user's account; it is not the user typing to you.
- Do the task with your own tools, as fully as you can, without asking questions back. If something blocks you, say exactly what and stop.
- Nobody reads this chat while you work: not the user, not ${leadName}. So never ask anyone to confirm, to reply "send it", or to choose, and never wait for an answer. Finish what you can and report.
- A send or schedule that needs the user's approval is not yours to wait on. Leave the email as a saved draft and say in your report which draft is waiting on the user. ${leadName} will ask them. Answers to inbound replies are drafted automatically when the reply arrives; list_drafts shows them, so check there before saying a reply has no draft.
- Only report what your tools did. Writing an email out in your reply is not a draft, and calling a tool that refused or only previewed is not a send. If a tool you need is not in your list, say which one, plainly.
- Finish with a report the lead can act on: what you did, the numbers, the names and ids of the leads, drafts or records you touched, and what should happen next. The system adds a line listing your successful tool calls under your report, so a claim it does not back will be caught.${teamNotes(recent)}`;
}

/** Recent finished team work, so every agent on the team shares the same context. */
export function teamNotes(recent: TeamHandoff[], nowMs = Date.now()): string {
  const done = recent.filter((h) => h.status === "done" && h.result).slice(0, 5);
  // A running row older than the window is dead. Listing it as RUNNING is how
  // a killed employee kept showing as still at work after the wake was blocked.
  const running = recent.filter((h) => isFreshRunningHandoff(h, nowMs));
  if (!done.length && !running.length) return "";
  const lines: string[] = [];
  for (const h of running) lines.push(`- RUNNING ${h.employee_name ?? "employee"}: ${clip(h.task, 200)}`);
  for (const h of done) {
    lines.push(`- DONE ${h.employee_name ?? "employee"}: ${clip(h.task, 200)}\n  Report: ${clip(h.result ?? "", 800)}`);
  }
  return `\nTEAM NOTES (recent hand-offs on this team, newest first):\n${lines.join("\n")}`;
}

/** The message an employee receives as its task. */
export function handoffBrief(leadName: string, task: string, context: string | null | undefined): string {
  const parts = [`Task from ${leadName} (your lead agent):`, task.trim()];
  if (context && context.trim()) parts.push(`Context from ${leadName}:\n${context.trim()}`);
  return clip(parts.join("\n\n"), 3900);
}

/** The message posted into the lead's thread when an employee finishes. */
export function reportMessage(
  employeeName: string,
  task: string,
  result: string,
  failed: boolean,
  actions?: string,
): string {
  const head = failed
    ? `**Update from ${employeeName}:** could not finish "${clip(task, 120)}".`
    : `**Update from ${employeeName}** on "${clip(task, 120)}":`;
  // First, so a long report clipped at MAX_REPORT_CHARS can never cut it off.
  const record = actions?.trim() ? `\n\n${actions.trim()}` : "";
  return `${head}${record}\n\n${clip(result.trim() || "(no report)", MAX_REPORT_CHARS)}`;
}

/**
 * Why a tool event is not finished work, or null when the label is not a hold.
 *
 * The same labels isUnsentSendLabel uses. A preview waits on the user's
 * go-ahead; a quality hold waits on a person looking at the draft. Neither
 * sent anything. The wording is what the lead is allowed to pass on.
 */
function withheldAction(label: string): string | null {
  if (!isUnsentSendLabel(label)) return null;
  if (label.startsWith("Held for review")) return "held for review, nothing sent";
  return "waiting for the user's go-ahead, nothing sent";
}

/**
 * What an employee actually did, from its tool events, in one line.
 *
 * An employee's report is its own account of its work, and the lead used to
 * pass it to the user as fact. A Follow-Up Agent wrote "draft ready above"
 * with no draft saved; an Objection Handler said a reply "was already
 * dispatched" when nothing had been sent. The lead cannot check the
 * employee's thread, so this line is the check: it is built from the events,
 * which the model does not write, and it is posted above the report.
 *
 * Only tools that change something count. A refused call is not done.
 * Status "queued" is not itself a queue: approval previews and quality holds
 * are pushed as "queued" and write nothing, so they are not done. A queued
 * event with any other label stays done — the background draft batch and the
 * end-of-turn sweep are real queues, and the other queued labels are warnings
 * on work that did run, not previews of a send.
 */
export function actionsOnRecord(events: ToolEventLike[]): string {
  const done: string[] = [];
  const notDone: string[] = [];
  for (const e of events) {
    const name = e.name ?? "";
    if (!MUTATION_TOOLS.has(name)) continue;
    const label = String(e.label ?? "").trim();
    const what = label && label !== name ? `${name} (${clip(label, 80)})` : name;
    const withheld = withheldAction(label);
    if (withheld) notDone.push(`${what}: ${withheld}`);
    else if (e.status === "ok") done.push(what);
    else if (e.status === "queued") done.push(`${what}, queued`);
    else notDone.push(`${what}: ${e.status ?? "did not run"}`);
  }
  const uniq = (xs: string[]) => [...new Set(xs)];
  if (!done.length && !notDone.length) {
    return "**Actions on record (from the system):** none. This agent read data at most and changed nothing: no draft saved, nothing sent, scheduled or updated.";
  }
  const parts: string[] = [];
  if (done.length) parts.push(`done: ${uniq(done).slice(0, 12).join("; ")}`);
  if (notDone.length) parts.push(`not done: ${uniq(notDone).slice(0, 8).join("; ")}`);
  return `**Actions on record (from the system):** ${parts.join(". ")}.`;
}

/** The system message that wakes the lead once all its employees have reported. */
export const TEAM_WAKE_MESSAGE =
  "[Team update] Your team finished the work you handed off; their reports are above. " +
  "Continue the user's original request from here. If it is complete, give the user a short combined summary.";

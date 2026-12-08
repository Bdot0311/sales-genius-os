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
    .map((m) => `- ${memberName(m)} (id ${m.id}, role ${m.role ?? "full_cycle"})`)
    .join("\n");
  const notes = teamNotes(recent);
  const atLimit = chainDepth >= MAX_TEAM_CHAIN_DEPTH;
  return `
TEAM: You are the lead agent. These agents report to you:
${roster}
- Use delegate_to_agent to hand an employee work that fits its role, instead of doing that work yourself when an employee is better suited. Each employee only has its own tools.
- An employee cannot see this chat. Every brief must stand alone: the goal, the ICP or criteria, lead ids, counts, deadlines, and what to report back.
- Employees run in the background. After delegating, tell the user who is working on what, then stop. Do not wait, poll, or claim their results. Their reports arrive in this chat as "Update from <agent>" messages, and you will be woken to continue once they all finish.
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
- Finish with a report the lead can act on: what you did, the numbers, the names and ids of the leads, drafts or records you touched, and what should happen next.${teamNotes(recent)}`;
}

/** Recent finished team work, so every agent on the team shares the same context. */
export function teamNotes(recent: TeamHandoff[]): string {
  const done = recent.filter((h) => h.status === "done" && h.result).slice(0, 5);
  const running = recent.filter((h) => h.status === "running");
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
export function reportMessage(employeeName: string, task: string, result: string, failed: boolean): string {
  const head = failed
    ? `**Update from ${employeeName}:** could not finish "${clip(task, 120)}".`
    : `**Update from ${employeeName}** on "${clip(task, 120)}":`;
  return `${head}\n\n${clip(result.trim() || "(no report)", MAX_REPORT_CHARS)}`;
}

/** The system message that wakes the lead once all its employees have reported. */
export const TEAM_WAKE_MESSAGE =
  "[Team update] Your team finished the work you handed off; their reports are above. " +
  "Continue the user's original request from here. If it is complete, give the user a short combined summary.";

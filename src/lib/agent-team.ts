/**
 * Agent teams, UI side. Mirrors supabase/functions/_shared/agent-team.ts and
 * the check_agent_reports_to trigger: the database and agent-chat enforce
 * this, these helpers only decide what the agent screen offers.
 */

interface TeamAgent {
  id: string;
  agent_name: string | null;
  reports_to?: string | null;
}

/** Teams need a plan with more than one agent build (-1 = unlimited). */
export const teamsAllowed = (maxBuilds: number): boolean => maxBuilds === -1 || maxBuilds > 1;

/**
 * Agents this one may report to: any other agent that does not itself report
 * to someone. One level only, so an agent that leads others is offered no
 * leads at all (the caller shows who it leads instead).
 */
export function leadOptionsFor<T extends TeamAgent>(agent: T, agents: T[]): T[] {
  if (agents.some((a) => a.reports_to === agent.id)) return [];
  return agents.filter((a) => a.id !== agent.id && !a.reports_to);
}

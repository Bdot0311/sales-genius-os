import type { PlanType } from "@/lib/plan-features";
import { isToolOnPlan } from "@/lib/agent-tier-tools";

/** The tick a custom build needs in allowed_tools before it may lead a team. */
export const DELEGATE_TO_AGENT = "delegate_to_agent";

/**
 * Tool list after an existing preset agent is switched to Custom build.
 *
 * build-agent, forced onto a custom role, returns the preset role's tools.
 * Those lists do not carry the lead tick except full-cycle, and "Tick them
 * myself" starts from the form, which is empty when the saved allowed_tools
 * is null. Either way an agent that already has employees would stop leading
 * on save. Keep the tick when the plan still allows it.
 */
export function toolsAfterSwitchToCustom(input: {
  tools: readonly string[] | null | undefined;
  hadEmployees: boolean;
  plan: PlanType;
}): string[] {
  const tools = [...(input.tools ?? [])];
  if (!input.hadEmployees || !isToolOnPlan(DELEGATE_TO_AGENT, input.plan)) return tools;
  if (tools.includes(DELEGATE_TO_AGENT)) return tools;
  return [...tools, DELEGATE_TO_AGENT];
}

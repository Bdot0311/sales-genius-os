/**
 * Account-wide agent mode.
 *
 * The AI Agent page stores one choice on the profile. Chat, event-driven
 * reply runs and scheduled missions all use it. Full autonomy is paid-plan
 * behavior. A free tier, an unknown tier, or a failed read of the profile or
 * the plan stays on approval, which asks first and sends nothing on its own.
 *
 * `agency` is a plan name, not a tier id. resolveAgentTier maps it to elite;
 * accepting it here means a caller that still has the raw plan string makes
 * the same decision.
 */
const PAID_TIERS = new Set(["starter", "growth", "pro", "elite", "agency"]);

export type AccountAutonomy = "approval" | "autonomous";

export function accountAutonomy(input: {
  tier: string | null | undefined;
  profileAutonomy: string | null | undefined;
  profileReadFailed?: boolean;
  tierReadFailed?: boolean;
}): AccountAutonomy {
  if (input.profileReadFailed || input.tierReadFailed) return "approval";
  const tier = String(input.tier ?? "").trim().toLowerCase();
  if (!PAID_TIERS.has(tier)) return "approval";
  return input.profileAutonomy === "autonomous" ? "autonomous" : "approval";
}

/**
 * True when this run must ask before it sends.
 *
 * An explicit approval always asks. Otherwise the account setting decides,
 * including when the caller omitted a mode or asked for autonomous. An event
 * run ignores the requested mode: the body cannot force a send.
 */
export function approvalModeForRun(input: {
  eventRun: boolean;
  requestedMode?: string | null;
  tier: string | null | undefined;
  profileAutonomy: string | null | undefined;
  profileReadFailed?: boolean;
  tierReadFailed?: boolean;
}): boolean {
  if (!input.eventRun && input.requestedMode === "approval") return true;
  return accountAutonomy(input) !== "autonomous";
}

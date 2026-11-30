/**
 * When a lead's research is too thin to save a ready first touch.
 *
 * The panel shows this as "Insufficient" with low confidence: the completeness
 * score is under the block threshold and nothing on it is a sourced finding.
 * A single sourced sentence can still be drafted — that lead is safe to
 * personalize even when the score itself is low.
 */

export const LOW_RESEARCH_REVIEW_REASON = "Not enough research to personalize";

export function mayPayForResearchRetry(input: {
  creditsRemaining: number | null;
  billingExempt: boolean;
  isAdmin: boolean;
  accountLocked: boolean;
  alreadyFetchedThisRequest: boolean;
}): boolean {
  if (input.alreadyFetchedThisRequest) return false;
  if (input.accountLocked) return false;
  if (input.isAdmin || input.billingExempt) return true;
  return Number(input.creditsRemaining ?? 0) > 0;
}

/** The thin-template subject. A ready draft must not wear it. */
export function isReachingOutFallback(subject: string | null | undefined): boolean {
  return /^reaching out(?:,|\s*$)/i.test(String(subject ?? "").trim());
}

export function providerNotConfigured(message: string | null | undefined): boolean {
  return /is not configured/i.test(String(message ?? ""));
}

export interface GeneratedDraftInput {
  email?: string | null;
  error?: string | null;
  errorCode?: string | null;
  qualityStatus?: string | null;
  thinResearch?: boolean | null;
  subject?: string | null;
  safeToPersonalize?: boolean | null;
}

export type DraftDisposition = "ready" | "needs_review" | "failed";

/**
 * Ready means a grounded email we will save and may later send.
 * Needs review means the lead stays undrafted, with a reason, and nothing
 * generic is stored as a sendable row.
 */
export function classifyGeneratedDraft(input: GeneratedDraftInput): DraftDisposition {
  if (input.errorCode === "research_too_thin" || providerNotConfigured(input.error)) return "needs_review";
  if (input.thinResearch) return "needs_review";
  if (isReachingOutFallback(input.subject)) return "needs_review";
  if (input.safeToPersonalize === false && !input.email) return "needs_review";
  if (input.email && input.qualityStatus !== "refused") return "ready";
  return "failed";
}

/** Stable per lead, so a retried generation does not charge the same draft twice. */
export function draftUsageKey(userId: string, leadId: string): string {
  return `generate-email:${userId}:${leadId}:draft`;
}

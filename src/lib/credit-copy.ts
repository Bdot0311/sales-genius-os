/**
 * What one credit buys, in one sentence, wherever the balance is shown.
 *
 * The app showed "search credits" everywhere and never said what spends one,
 * so a balance dropping after a few searches looked like a bug even when it
 * was not. On a paid plan searching is free and a credit is spent when a
 * prospect's contact details are revealed (enrich-lead, find-person). On the
 * free plan, which cannot reveal, each search is the charge
 * (fetch-external-leads). AI writing stopped charging credits in 0091.
 */
export function creditMeaning(plan: string | null | undefined): string {
  if (!plan || plan === "free") {
    return "Each lead search uses one credit. Writing emails and other AI help never use credits.";
  }
  return "One credit unlocks one prospect's verified contact details. Searching is free, and writing emails or other AI help never uses credits.";
}

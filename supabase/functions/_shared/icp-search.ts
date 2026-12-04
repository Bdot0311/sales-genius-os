/**
 * The parts of a saved ICP that a lead search can use beyond titles,
 * industries, places and seniority: headcount and keywords.
 *
 * Both the standing missions (agent-mission-runner) and the Leads page read
 * an ICP, and both used to drop these two. "SaaS companies with 20 to 200
 * people that mention SOC 2" searched every company size and never saw the
 * keyword. Shared here so the two readings cannot drift.
 */

/**
 * company_size_min / company_size_max as the range fetch-external-leads reads
 * numerically: "20-200", "50+" for a floor only, "1-200" for a ceiling only.
 * Nothing when the ICP has no bounds, or only the trivial floor of 1.
 */
export function icpCompanySize(min: unknown, max: unknown): string | undefined {
  const lo = typeof min === "number" && Number.isFinite(min) && min > 0 ? Math.floor(min) : null;
  const hi = typeof max === "number" && Number.isFinite(max) && max > 0 ? Math.floor(max) : null;
  if (lo !== null && hi !== null) {
    if (hi < lo) return undefined;
    return `${lo}-${hi}`;
  }
  if (hi !== null) return `1-${hi}`;
  if (lo !== null && lo > 1) return `${lo}+`;
  return undefined;
}

/**
 * Adds an ICP's keywords to the sentence the search's semantic parser reads.
 *
 * They go in the query rather than the keywords field: fetch-external-leads
 * sends the keywords field as a hard AND clause, which is what turned valid
 * niche searches into zero results, and drops it entirely whenever there is
 * a query. Words the sentence already contains are not repeated.
 */
export function queryWithKeywords(query: string, keywords: readonly string[], maxLength = 400): string {
  const base = String(query ?? "").trim();
  const lower = base.toLowerCase();
  const extra = keywords
    .map((k) => String(k ?? "").trim())
    .filter((k) => k && !lower.includes(k.toLowerCase()));
  const unique = [...new Set(extra)];
  if (!unique.length) return base.slice(0, maxLength);
  const tail = `Keywords: ${unique.join(", ")}`;
  const joined = base ? `${base.replace(/[.\s]+$/, "")}. ${tail}` : tail;
  return joined.slice(0, maxLength);
}

/**
 * What a customer may read. Admins may see the machinery; everyone else
 * gets the outcome in plain language. Fail closed: unknown callers are
 * not admins.
 */

const INTERNAL = /\b(firecrawl|parallel|context\.dev|context_dev|bedrock|claude|gpt-\d|openai|anthropic|lovable|tool_call|idempotency|throttlingexception)\b/i;

export function customerFacingDetail(detail: string | null | undefined, admin: boolean): string | null {
  const text = String(detail ?? "").trim();
  if (!text) return null;
  if (admin) return text;
  if (INTERNAL.test(text)) return null;
  return text;
}

/** A research error the model or the checklist might otherwise quote. */
export function customerResearchReason(reason: string | null | undefined, admin: boolean): string | null {
  const text = String(reason ?? "").trim();
  if (!text) return null;
  if (admin) return text;
  if (/not configured|firecrawl|parallel|context/i.test(text)) {
    return "There wasn't enough public information to personalize.";
  }
  if (/rate.?limit|429|throttl/i.test(text)) return "Research is pausing briefly and will retry.";
  if (INTERNAL.test(text)) return "Research couldn't finish for this company.";
  return text;
}

const RESEARCH_KEYS = new Set(["retrieval", "snapshots", "prompt_block", "external_research"]);

/** Drop provider receipts before a research object is shown or stored for a customer. */
export function researchForViewer<T>(research: T, admin: boolean): T {
  if (admin || research == null || typeof research !== "object") return research;
  if (Array.isArray(research)) return research.map((item) => researchForViewer(item, false)) as T;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(research as Record<string, unknown>)) {
    if (RESEARCH_KEYS.has(key)) continue;
    out[key] = value && typeof value === "object" ? researchForViewer(value, false) : value;
  }
  return out as T;
}

export function backgroundBarMessage(input: {
  summary: string;
  pausing: boolean;
  failed: number;
  admin: boolean;
  failureDetail: string;
}): { headline: string; note: string | null; retry: boolean } {
  const headline = `Still working — ${input.summary}`;
  if (input.admin) {
    const notes: string[] = [];
    if (input.pausing) notes.push("Taking a short pause to stay within limits, retrying automatically");
    if (input.failed > 0) {
      notes.push(`${input.failed} failed${input.failureDetail ? ` — ${input.failureDetail}` : ""}`);
    }
    return { headline, note: notes.length ? notes.join(". ") : null, retry: input.failed > 0 };
  }
  const notes: string[] = [];
  if (input.pausing) notes.push("Taking a short pause to stay within limits, retrying automatically");
  if (input.failed > 0) notes.push(`${input.failed} couldn't be drafted`);
  return { headline, note: notes.length ? notes.join(". ") : null, retry: input.failed > 0 };
}

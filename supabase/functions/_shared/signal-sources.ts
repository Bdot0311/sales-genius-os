/**
 * Where the signal finder finds companies that are hiring.
 *
 * The first source is Y Combinator's public list of companies marked as
 * hiring, mirrored daily as JSON by yc-oss. It is free, needs no key, and
 * gives each company's website, size and a description to judge fit against
 * the seller's market before any job board is read. The postings themselves,
 * with their dates, come from the company's own Greenhouse, Lever or Ashby
 * board through `ats-boards.ts`.
 */
import { domainOf, type FinderCompany } from "./signal-plan.ts";

export const YC_HIRING_URL = "https://yc-oss.github.io/api/companies/hiring.json";

/** Cache key and lifetime for the list, which yc-oss rebuilds once a day. */
export const YC_HIRING_CACHE_KEY = "signal-finder:yc-hiring:v1";
export const YC_HIRING_CACHE_HOURS = 12;

const s = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

export interface SourceCompany extends FinderCompany {
  source: "yc";
  source_url: string | null;
}

/**
 * The hiring companies we can act on, in a stable order.
 *
 * A company with no usable website is dropped, because without a domain there
 * is no board to read and no one to look up. Inactive companies are dropped.
 * Order is by YC id so a cursor walks the same list run to run.
 */
export function parseYcHiring(payload: unknown): SourceCompany[] {
  if (!Array.isArray(payload)) return [];
  const seen = new Set<string>();
  const out: Array<SourceCompany & { _id: number }> = [];
  for (const raw of payload) {
    if (!raw || typeof raw !== "object") continue;
    const c = raw as Record<string, unknown>;
    if (c.isHiring === false) continue;
    const status = s(c.status).toLowerCase();
    if (status && status !== "active") continue;
    const domain = domainOf(c.website);
    if (!domain || seen.has(domain)) continue;
    seen.add(domain);
    const tags = Array.isArray(c.tags) ? c.tags.map(s).filter(Boolean) : [];
    const industries = Array.isArray(c.industries) ? c.industries.map(s).filter(Boolean) : [];
    out.push({
      _id: typeof c.id === "number" ? c.id : Number.MAX_SAFE_INTEGER,
      source: "yc",
      name: s(c.name) || domain,
      domain,
      description: [s(c.one_liner), s(c.long_description), industries.join(", "), tags.join(", ")]
        .filter(Boolean)
        .join(" | ")
        .slice(0, 600),
      team_size: typeof c.team_size === "number" && c.team_size > 0 ? c.team_size : null,
      source_url: s(c.url) || null,
    });
  }
  out.sort((a, b) => a._id - b._id || a.domain.localeCompare(b.domain));
  return out.map(({ _id, ...rest }) => rest);
}

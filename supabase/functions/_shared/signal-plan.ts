/**
 * What counts as a buying signal is worked out from what each user sells.
 *
 * The signal finder looks for companies whose own job posts show they need
 * what this user offers, then finds the person who would buy it. Nothing here
 * hardcodes a kind of hire. A user selling outbound tooling ends up watching
 * for a first sales hire; a user selling SOC 2 automation ends up watching for
 * a first security or compliance hire; a user selling payroll ends up watching
 * for a first HR or people hire. The plan that says which is written by a
 * model from the user's own words about their offer, and stored with a hash of
 * those words so it is rewritten when the offer changes.
 *
 * When Outreign does not know what the user sells, there is no plan and the
 * finder does nothing but say so. It never falls back to a guess.
 */

export interface OfferSources {
  profile?: { company_name?: unknown; business_description?: unknown } | null;
  icps?: Array<Record<string, unknown>> | null;
  briefs?: Array<{ offer?: unknown }> | null;
}

export interface SignalPlan {
  /** One sentence on what the user sells, in plain words. */
  offer_summary: string;
  /** Job titles whose posting shows a company needs the offer. */
  hire_titles: string[];
  /** Words in a posting title that show the same need when no title matches. */
  post_keywords: string[];
  /** Who to write to at a company that matches. */
  buyer_titles: string[];
  /** Words in a company's description that make it a fit. Empty means any. */
  company_keywords: string[];
  /** Words that rule a company or posting out. */
  exclude_keywords: string[];
  team_size: { min: number | null; max: number | null };
  /** Why such a hire means they need the offer; used to open the first email. */
  why: string;
}

const MAX_LIST = 12;
const MAX_ITEM = 80;

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(text).filter(Boolean) : [];

/**
 * Everything the user has told Outreign about their offer, as one block.
 *
 * Only fields the user wrote about themselves count: their business
 * description, ICP fields about their product and buyers, and campaign offers.
 * Lead data and research never go in, because a plan built from a lead's
 * website would describe the lead's business, not the user's.
 */
export function collectOffer(src: OfferSources): string {
  const lines: string[] = [];
  const company = text(src.profile?.company_name);
  const desc = text(src.profile?.business_description);
  if (company) lines.push(`Company: ${company}`);
  if (desc) lines.push(`What we do: ${desc}`);
  for (const icp of src.icps ?? []) {
    const add = (label: string, v: unknown) => {
      const s = Array.isArray(v) ? list(v).join(", ") : text(v);
      if (s) lines.push(`${label}: ${s}`);
    };
    add("Value proposition", icp.value_proposition);
    add("Use cases", icp.use_cases);
    add("Pain points we solve", icp.pain_points);
    add("Buyers we sell to", icp.target_titles);
    add("Departments we sell to", icp.departments);
    add("Industries we sell to", icp.industries);
    add("Company size we sell to", sizeLine(icp.company_size_min, icp.company_size_max));
    add("Buying signals we look for", icp.buying_signals);
    add("Hires that signal need", icp.hiring_signals);
    add("Trigger events", icp.event_triggers);
    add("Customer examples", icp.customer_examples);
    add("Never target", [...list(icp.exclude_industries), ...list(icp.exclude_keywords)]);
  }
  for (const b of src.briefs ?? []) {
    const offer = text(b?.offer);
    if (offer) lines.push(`Offer: ${offer}`);
  }
  return [...new Set(lines)].join("\n").slice(0, 6000);
}

function sizeLine(min: unknown, max: unknown): string {
  const lo = typeof min === "number" && min > 0 ? min : null;
  const hi = typeof max === "number" && max > 0 ? max : null;
  if (!lo && !hi) return "";
  return `${lo ?? "any"}-${hi ?? "any"} employees`;
}

/**
 * Whether the offer text says what the user sells at all.
 *
 * A company name alone, or only a list of buyer titles, is not enough to know
 * what need a hire would show. The finder asks the user rather than guess.
 */
export function offerIsKnown(offer: string): boolean {
  return /^(What we do|Value proposition|Use cases|Pain points we solve|Offer):\s*\S/m.test(offer);
}

/** Stable hash of the offer, so a plan is rewritten only when the offer changes. */
export async function offerHash(offer: string): Promise<string> {
  const bytes = new TextEncoder().encode(offer.replace(/\s+/g, " ").trim().toLowerCase());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

export const PLAN_SYSTEM_PROMPT = `You plan outbound prospecting for one seller.
You get what the seller sells. Work out which public job posts show that a company needs it now, and who at that company would buy it.
Rules:
- Base every answer on the seller's own words. Do not assume they sell sales or marketing tools.
- hire_titles: job titles whose posting shows the need, most telling first, like the first hire in the function the seller's product serves. 1 to 12.
- post_keywords: single words or short phrases in a job title that show the same need when no title matches. 0 to 12.
- buyer_titles: titles of the person who would buy, at a company of the seller's target size. Usually the founder or CEO at small companies, plus the function head. 1 to 6.
- company_keywords: words that describe companies that fit, taken from the seller's industries and customers. Empty if the seller fits any company.
- exclude_keywords: kinds of companies to skip, such as recruiting or staffing agencies when they would post jobs for others, plus anything the seller says never to target. 0 to 12.
- team_size: employee range that fits, or nulls if the seller gives none.
- why: one sentence on why such a hire means they need the offer, written about the prospect, with no product name.
Answer with JSON only: {"offer_summary": string, "hire_titles": [], "post_keywords": [], "buyer_titles": [], "company_keywords": [], "exclude_keywords": [], "team_size": {"min": number|null, "max": number|null}, "why": string}`;

const clean = (v: unknown, max = MAX_LIST): string[] =>
  [...new Set(list(v).map((s) => s.slice(0, MAX_ITEM)).filter((s) => s.length >= 2))].slice(0, max);

const size = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : null;

/**
 * Parse and check a model's plan. Anything malformed is refused, not repaired,
 * because a plan with no titles would match no one and look like a quiet week.
 */
export function parsePlan(raw: unknown): SignalPlan | null {
  let obj: Record<string, unknown> | null = null;
  if (typeof raw === "string") {
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      obj = JSON.parse(m[0]);
    } catch {
      return null;
    }
  } else if (raw && typeof raw === "object") {
    obj = raw as Record<string, unknown>;
  }
  if (!obj) return null;
  const hire_titles = clean(obj.hire_titles);
  const buyer_titles = clean(obj.buyer_titles, 6);
  const offer_summary = text(obj.offer_summary).slice(0, 300);
  if (!hire_titles.length || !buyer_titles.length || !offer_summary) return null;
  const ts = (obj.team_size ?? {}) as Record<string, unknown>;
  let min = size(ts.min);
  let max = size(ts.max);
  if (min && max && min > max) [min, max] = [max, min];
  return {
    offer_summary,
    hire_titles,
    post_keywords: clean(obj.post_keywords),
    buyer_titles,
    company_keywords: clean(obj.company_keywords),
    exclude_keywords: clean(obj.exclude_keywords),
    team_size: { min, max },
    why: text(obj.why).slice(0, 300),
  };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A phrase matched as whole words, with a boundary only where one can hold. */
export function phraseRe(phrase: string): RegExp {
  const p = phrase.trim();
  const left = /^\w/.test(p) ? "\\b" : "";
  const right = /\w$/.test(p) ? "\\b" : "";
  return new RegExp(`${left}${escapeRe(p).replace(/\s+/g, "\\s+")}${right}`, "i");
}

const anyPhrase = (phrases: string[], hay: string) => phrases.some((p) => phraseRe(p).test(hay));

export interface FinderCompany {
  name: string;
  domain: string;
  description: string;
  team_size: number | null;
}

/** Whether a company fits the plan before any job board is read. */
export function companyFits(plan: SignalPlan, c: FinderCompany): { ok: true } | { ok: false; reason: string } {
  const hay = `${c.name} ${c.description}`;
  if (plan.exclude_keywords.length && anyPhrase(plan.exclude_keywords, hay)) {
    return { ok: false, reason: "excluded by the plan" };
  }
  if (c.team_size != null) {
    if (plan.team_size.min && c.team_size < plan.team_size.min) return { ok: false, reason: "too small" };
    if (plan.team_size.max && c.team_size > plan.team_size.max) return { ok: false, reason: "too large" };
  }
  if (plan.company_keywords.length && !anyPhrase(plan.company_keywords, hay)) {
    return { ok: false, reason: "not in the seller's market" };
  }
  return { ok: true };
}

export interface FinderPost {
  id: string;
  title: string;
  date: string;
  url: string | null;
}

export const DEFAULT_WINDOW_DAYS = 14;

/**
 * The postings that show the need, newest first.
 *
 * Only posts with a real date inside the window count. A board that gives no
 * date is not evidence of anything happening now.
 */
export function matchingPosts(
  plan: SignalPlan,
  posts: FinderPost[],
  opts: { now?: number; windowDays?: number } = {},
): FinderPost[] {
  const now = opts.now ?? Date.now();
  const cutoff = now - (opts.windowDays ?? DEFAULT_WINDOW_DAYS) * 86_400_000;
  return posts
    .filter((p) => {
      const t = Date.parse(p.date);
      if (!Number.isFinite(t) || t < cutoff || t > now + 86_400_000) return false;
      if (plan.exclude_keywords.length && anyPhrase(plan.exclude_keywords, p.title)) return false;
      return anyPhrase(plan.hire_titles, p.title) || anyPhrase(plan.post_keywords, p.title);
    })
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

/** Bare registrable-ish host for a website, for dedupe and lookups. */
export function domainOf(website: unknown): string {
  const raw = text(website);
  if (!raw) return "";
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** Whether an email belongs to the company we searched, so a namesake is not saved. */
export function emailOnDomain(email: string, domain: string): boolean {
  const host = email.split("@")[1]?.toLowerCase() ?? "";
  return !!domain && (host === domain || host.endsWith(`.${domain}`));
}

/**
 * No second model call for the same offer inside this window.
 *
 * `consume_rate_limit` fails open when the bucket read fails, which is the
 * wrong failure for a paid model: a database blip would allow the call. The
 * plan row's own `updated_at` fails closed. A changed offer (a different
 * hash) is still rewritten immediately.
 */
export const PLAN_MODEL_COOLDOWN_MS = 30 * 60 * 1000;

export function planRewriteAllowed(
  row: { status?: string | null; offer_hash?: string | null; updated_at?: string | null } | null | undefined,
  offerHash: string,
  opts: { force?: boolean; now?: number } = {},
): boolean {
  if (!row || !offerHash) return true;
  if (row.offer_hash !== offerHash) return true;
  const updated = row.updated_at ? Date.parse(row.updated_at) : Number.NaN;
  const age = Number.isFinite(updated) ? (opts.now ?? Date.now()) - updated : Number.POSITIVE_INFINITY;
  if (age < PLAN_MODEL_COOLDOWN_MS && (opts.force || row.status === "failed")) return false;
  return true;
}

/** Host with one leading www. and a trailing dot removed. */
export function normalizeSignalDomain(domain: string): string {
  return domain.trim().toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
}

/**
 * True when `host` is exactly `domain` or a subdomain of it.
 * `ai.com` does not match `openai.com`: the extra label has to be separated by a dot.
 */
export function hostOnDomain(host: string, domain: string): boolean {
  const h = normalizeSignalDomain(host);
  const d = normalizeSignalDomain(domain);
  if (!h || !d) return false;
  return h === d || h.endsWith(`.${d}`);
}

/** A saved lead is already this company when its site or its email is on the domain. */
export function leadCoversDomain(
  lead: { company_website?: string | null; contact_email?: string | null },
  domain: string,
): boolean {
  const d = normalizeSignalDomain(domain);
  if (!d) return false;
  const host = domainOf(lead.company_website ?? "");
  if (host && hostOnDomain(host, d)) return true;
  const email = typeof lead.contact_email === "string" ? lead.contact_email : "";
  return !!email && emailOnDomain(email, d);
}

/** How many candidate rows the anchored prefilter may return before the check fails closed. */
export const LEAD_MATCH_LIMIT = 50;

/** LIKE metacharacters escaped so they reach PostgreSQL as literals. */
function likeLiteral(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * Quote one or() value. PostgREST's logic parser treats `\` as an escape
 * inside quotes and ends an unquoted value at `,` or `)`.
 */
function quoteOrValue(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function ilikeTerm(column: string, pattern: string): string {
  return `${column}.ilike.${quoteOrValue(pattern)}`;
}

/**
 * Anchored ilike filters for "is this company already a lead?".
 *
 * The patterns are parameter-safe or() terms: the domain is quoted, so a
 * hostname that contains a comma or a parenthesis cannot add another filter,
 * and `%` / `_` in the domain are LIKE literals. A match still has to pass
 * `leadCoversDomain`, which requires a label boundary.
 */
export function domainLeadFilters(domain: string): { website: string; email: string } | null {
  const d = normalizeSignalDomain(domain);
  if (!d) return null;
  const lit = likeLiteral(d);
  const website = [
    `%://${lit}`,
    `%://${lit}/%`,
    `%://${lit}?%`,
    `%://${lit}#%`,
    `%://%.${lit}`,
    `%://%.${lit}/%`,
    `%://%.${lit}?%`,
    `%://%.${lit}#%`,
    lit,
    `%.${lit}`,
  ];
  const email = [`%@${lit}`, `%@%.${lit}`];
  return {
    website: website.map((p) => ilikeTerm("company_website", p)).join(","),
    email: email.map((p) => ilikeTerm("contact_email", p)).join(","),
  };
}

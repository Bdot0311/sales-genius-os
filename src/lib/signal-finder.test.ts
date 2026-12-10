import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  collectOffer,
  companyFits,
  domainLeadFilters,
  emailOnDomain,
  hostOnDomain,
  leadCoversDomain,
  matchingPosts,
  offerIsKnown,
  parsePlan,
  PLAN_MODEL_COOLDOWN_MS,
  planRewriteAllowed,
  type SignalPlan,
} from "../../supabase/functions/_shared/signal-plan.ts";
import { lookupBudgetMs, SAVE_MARGIN_MS } from "../../supabase/functions/_shared/signal-finder-budget.ts";
import { parseYcHiring } from "../../supabase/functions/_shared/signal-sources.ts";
import { ATS_PROVIDERS } from "../../supabase/functions/_shared/ats-boards.ts";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

const compliancePlan: SignalPlan = {
  offer_summary: "SOC 2 automation for startups",
  hire_titles: ["Security Engineer", "Head of Compliance", "GRC"],
  post_keywords: ["SOC 2"],
  buyer_titles: ["Founder", "CTO"],
  company_keywords: ["B2B", "SaaS"],
  exclude_keywords: ["staffing"],
  team_size: { min: 5, max: 200 },
  why: "A first security hire means a customer is asking for SOC 2.",
};

describe("the plan comes from what the user sells", () => {
  it("knows nothing when the user has only named their company", () => {
    const offer = collectOffer({ profile: { company_name: "Acme" }, icps: [{ target_titles: ["CTO"] }] });
    expect(offerIsKnown(offer)).toBe(false);
  });

  it("knows the offer from a business description, an ICP or a campaign offer", () => {
    expect(offerIsKnown(collectOffer({ profile: { business_description: "We sell payroll" } }))).toBe(true);
    expect(offerIsKnown(collectOffer({ icps: [{ value_proposition: "SOC 2 in weeks" }] }))).toBe(true);
    expect(offerIsKnown(collectOffer({ briefs: [{ offer: "Done-for-you SEO" }] }))).toBe(true);
  });

  it("refuses a plan with no hires to watch or no buyer", () => {
    expect(parsePlan('{"offer_summary":"x","hire_titles":[],"buyer_titles":["CEO"]}')).toBeNull();
    expect(parsePlan('{"offer_summary":"x","hire_titles":["SRE"],"buyer_titles":[]}')).toBeNull();
    expect(parsePlan("not json")).toBeNull();
  });

  it("reads a plan wrapped in prose and orders a backwards size range", () => {
    const plan = parsePlan('Here: {"offer_summary":"Payroll","hire_titles":["Head of People"],"buyer_titles":["CEO"],"team_size":{"min":200,"max":10}}');
    expect(plan?.hire_titles).toEqual(["Head of People"]);
    expect(plan?.team_size).toEqual({ min: 10, max: 200 });
  });

  it("has no built-in kind of hire", () => {
    const src = read("supabase/functions/_shared/signal-plan.ts");
    expect(src).not.toMatch(/DEFAULT_GTM_RE|hire-relevance/);
    expect(src).toMatch(/Do not assume they sell sales or marketing tools/);
  });
});

describe("companies and posts are judged by the plan", () => {
  const company = { name: "Ledgerly", domain: "ledgerly.com", description: "B2B SaaS for finance teams", team_size: 20 };

  it("keeps a company in the seller's market and size", () => {
    expect(companyFits(compliancePlan, company)).toEqual({ ok: true });
  });

  it("drops one outside the size range, outside the market, or excluded", () => {
    expect(companyFits(compliancePlan, { ...company, team_size: 900 }).ok).toBe(false);
    expect(companyFits(compliancePlan, { ...company, description: "Consumer fitness app" }).ok).toBe(false);
    expect(companyFits(compliancePlan, { ...company, description: "B2B staffing agency" }).ok).toBe(false);
  });

  it("counts only posts from inside the window that show the need", () => {
    const now = Date.parse("2026-12-10T12:00:00Z");
    const posts = [
      { id: "1", title: "Senior Security Engineer", date: "2026-12-05T00:00:00Z", url: "a" },
      { id: "2", title: "Account Executive", date: "2026-12-08T00:00:00Z", url: "b" },
      { id: "3", title: "Head of Compliance", date: "2026-10-01T00:00:00Z", url: "c" },
      { id: "4", title: "SOC 2 Program Lead", date: "2026-12-09T00:00:00Z", url: "d" },
    ];
    expect(matchingPosts(compliancePlan, posts, { now, windowDays: 14 }).map((p) => p.id)).toEqual(["4", "1"]);
  });

  it("matches titles as whole words", () => {
    const now = Date.parse("2026-12-10T12:00:00Z");
    const plan = { ...compliancePlan, hire_titles: ["GRC"], post_keywords: [] };
    const posts = [{ id: "1", title: "Agricultural Engineer", date: "2026-12-09T00:00:00Z", url: null }];
    expect(matchingPosts(plan, posts, { now })).toEqual([]);
  });

  it("saves only an address on the company's own domain", () => {
    expect(emailOnDomain("jo@ledgerly.com", "ledgerly.com")).toBe(true);
    expect(emailOnDomain("jo@mail.ledgerly.com", "ledgerly.com")).toBe(true);
    expect(emailOnDomain("jo@gmail.com", "ledgerly.com")).toBe(false);
  });
});

describe("the hiring list", () => {
  it("keeps active hiring companies with a website, once each, in a stable order", () => {
    const list = parseYcHiring([
      { id: 9, name: "B", website: "https://www.b.io/", isHiring: true, status: "Active", one_liner: "B2B SaaS", team_size: 12 },
      { id: 3, name: "A", website: "a.com", isHiring: true, status: "Active" },
      { id: 4, name: "Dup", website: "https://a.com", isHiring: true, status: "Active" },
      { id: 5, name: "Gone", website: "gone.com", isHiring: true, status: "Inactive" },
      { id: 6, name: "NoSite", website: "", isHiring: true },
      { id: 7, name: "NotHiring", website: "c.com", isHiring: false },
    ]);
    expect(list.map((c) => c.domain)).toEqual(["a.com", "b.io"]);
    expect(list[1].team_size).toBe(12);
    expect(list[1].description).toContain("B2B SaaS");
  });
});

describe("job boards say when a post went up", () => {
  it("carries the first-published date only when the board gives one", () => {
    const gh = ATS_PROVIDERS.find((p) => p.name === "greenhouse")!;
    const [dated, undated] = gh.parse({ jobs: [
      { id: 1, title: "SRE", first_published: "2026-12-01T00:00:00Z", updated_at: "2026-12-09T00:00:00Z" },
      { id: 2, title: "SRE", updated_at: "2026-12-09T00:00:00Z" },
    ] });
    expect(dated.published).toBe("2026-12-01T00:00:00.000Z");
    expect(undated.published).toBeNull();
  });
});

/** PostgREST or() values, unquoted the way the logic parser unescapes them. */
function orPatterns(filter: string): string[] {
  const parts: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < filter.length; i++) {
    const c = filter[i];
    if (quoted && c === "\\") {
      cur += filter[i + 1] ?? "";
      i++;
      continue;
    }
    if (c === '"') {
      quoted = !quoted;
      continue;
    }
    if (c === "," && !quoted) {
      parts.push(cur);
      cur = "";
      continue;
    }
    cur += c;
  }
  if (cur) parts.push(cur);
  return parts.map((p) => p.replace(/^[^.]+\.ilike\./, ""));
}

/** PostgreSQL ILIKE, including backslash escapes, case-insensitive. */
function ilike(pattern: string, value: string): boolean {
  let re = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\" && i + 1 < pattern.length) {
      re += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      continue;
    }
    if (c === "%") {
      re += ".*";
      continue;
    }
    if (c === "_") {
      re += ".";
      continue;
    }
    re += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "i").test(value);
}

const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("one credit per saved lead", () => {
  const FINDER = read("supabase/functions/find-signal-leads/index.ts");
  const SEARCH = read("supabase/functions/fetch-external-leads/index.ts");
  const SAVE = read("drizzle/migrations/0140_signal_finder_run_guards.sql");

  it("searches without charging and takes one credit in the same transaction as the lead and its signal", () => {
    expect(FINDER).toContain('billing: "per_saved_lead"');
    const fn = SAVE.slice(SAVE.indexOf("FUNCTION public.save_signal_lead"));
    expect(fn.indexOf("apply_search_meter")).toBeLessThan(fn.indexOf("INSERT INTO public.leads"));
    expect(fn.indexOf("INSERT INTO public.leads")).toBeLessThan(fn.indexOf("INSERT INTO public.signal_events"));
    expect(fn).toMatch(/apply_search_meter\(\s*p_user_id, -1, 0/);
    expect(fn).toContain("EXCEPTION WHEN OTHERS");
    expect(fn).toContain("IF p_charge THEN");
    expect(code(FINDER)).toContain('rpc("save_signal_lead"');
    expect(code(FINDER)).toContain("p_charge: !isAdmin");
    // The refund is the transaction rolling back, not a second meter call.
    expect(code(FINDER)).not.toContain("creditDelta:");
  });

  it("lets only the finder's own job search for free", () => {
    expect(SEARCH).toMatch(/caller\.internal && \(filters as Record<string, unknown>\)\?\.billing === 'per_saved_lead'/);
    expect(SEARCH).toContain("finderJob?.goal === 'signal_leads'");
    expect(SEARCH).toContain("chargesPerSearch = userPlan === 'free' && !prepaidBySignalFinder");
    expect(SEARCH).toContain("!isAdmin && !prepaidBySignalFinder && dailyUsed >= planConfig.dailySearchLimit");
  });

  it("saves only verified addresses", () => {
    expect(FINDER).toContain("raw.email_verified !== true");
  });

  it("logs a signal save that did not commit and counts it on the run", () => {
    expect(code(FINDER)).toContain("result.signal_errors += 1");
    expect(FINDER).toContain("[find-signal-leads] signal_events save failed:");
    expect(FINDER).toContain("signal_events save rolled back, retrying once");
  });
});

describe("the buyer lookup cannot outlive the save", () => {
  const FINDER = code(read("supabase/functions/find-signal-leads/index.ts"));

  it("aborts the lookup with the save margin still left, and does not charge once that margin is gone", () => {
    expect(lookupBudgetMs(1_000, 1_000 + SAVE_MARGIN_MS)).toBeNull();
    expect(lookupBudgetMs(1_000, 1_000 + SAVE_MARGIN_MS + 1)).toBe(1);
    expect(lookupBudgetMs(0, 110_000)).toBe(110_000 - SAVE_MARGIN_MS);
    expect(lookupBudgetMs(Number.NaN, 110_000)).toBeNull();
    const run = FINDER.slice(FINDER.indexOf("async function runForUser"));
    expect(run.indexOf("new AbortController")).toBeLessThan(run.indexOf("saveSignalLead(admin"));
    expect(run).toContain("signal: ctrl.signal");
    expect(run.indexOf("lookupBudgetMs(Date.now(), deadline)")).toBeLessThan(run.indexOf("saveSignalLead(admin"));
    // The save itself is also refused when the margin is already gone.
    const beforeSave = run.slice(0, run.indexOf("saveSignalLead(admin"));
    expect(beforeSave).toContain("stoppedForTime = true");
  });
});

describe("Run now claims the user once", () => {
  const FINDER = code(read("supabase/functions/find-signal-leads/index.ts"));
  const SAVE = read("drizzle/migrations/0140_signal_finder_run_guards.sql");
  const MIRROR = read("supabase/migrations/20261210160000_signal_finder_run_guards.sql");
  const CRON = read("drizzle/migrations/0139_signal_lead_finder.sql");

  it("uses one atomic claim, the same 15 minute window as the cron, and service_role only", () => {
    expect(FINDER).toContain('rpc("claim_signal_finder_manual"');
    expect(FINDER).not.toContain('select("claimed_at")');
    const claim = SAVE.slice(SAVE.indexOf("FUNCTION public.claim_signal_finder_manual"), SAVE.indexOf("FUNCTION public.save_signal_lead"));
    expect(claim).toContain("ON CONFLICT (user_id) DO UPDATE");
    expect(claim).toContain("s.claimed_at IS NULL");
    expect(claim).toContain("interval '15 minutes'");
    expect(CRON).toContain("interval '15 minutes'");
    expect(claim).toContain("SECURITY DEFINER");
    expect(claim).toContain("IF auth.role() IS DISTINCT FROM 'service_role'");
    expect(SAVE).toContain("REVOKE ALL ON FUNCTION public.claim_signal_finder_manual(uuid) FROM PUBLIC, anon, authenticated");
    expect(SAVE).toContain("GRANT EXECUTE ON FUNCTION public.claim_signal_finder_manual(uuid) TO service_role");
    expect(SAVE).toContain("REVOKE ALL ON FUNCTION public.save_signal_lead(uuid, boolean, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated");
    expect(SAVE).toContain("GRANT EXECUTE ON FUNCTION public.save_signal_lead(uuid, boolean, text, jsonb, jsonb) TO service_role");
    expect(MIRROR).toBe(SAVE);
  });

  it("releases the claim when the manual run throws", () => {
    const manual = FINDER.slice(FINDER.indexOf("claim_signal_finder_manual"), FINDER.indexOf("claim_signal_finder_user"));
    expect(manual).toContain("claimed_at: null");
  });
});

describe("a rebuild cannot call the model on every click", () => {
  const STORE = code(read("supabase/functions/_shared/signal-plan-store.ts"));
  const now = Date.parse("2026-12-10T12:00:00Z");
  const hash = "abc";
  const fresh = new Date(now - 60_000).toISOString();
  const stale = new Date(now - PLAN_MODEL_COOLDOWN_MS - 1_000).toISOString();

  it("checks the cooldown before the model call, and remembers which offer a failure was for", () => {
    expect(STORE.indexOf("if (!planRewriteAllowed")).toBeLessThan(STORE.indexOf('aiFetch("signal-plan"'));
    expect(STORE).toContain("offer_hash: hash");
    expect(PLAN_MODEL_COOLDOWN_MS).toBe(30 * 60 * 1000);
  });

  it("serves a fresh failed plan and a fresh forced rebuild without a new call", () => {
    const failed = { status: "failed", offer_hash: hash, updated_at: fresh };
    expect(planRewriteAllowed(failed, hash, { now })).toBe(false);
    expect(planRewriteAllowed(failed, hash, { force: true, now })).toBe(false);
    const ready = { status: "ready", offer_hash: hash, updated_at: fresh };
    expect(planRewriteAllowed(ready, hash, { force: true, now })).toBe(false);
    // An ordinary run still reuses a ready plan; that path is the caller's.
    expect(planRewriteAllowed(ready, hash, { now })).toBe(true);
  });

  it("allows a rewrite once the cooldown has passed, or as soon as the offer changes", () => {
    const failed = { status: "failed", offer_hash: hash, updated_at: stale };
    expect(planRewriteAllowed(failed, hash, { now })).toBe(true);
    expect(planRewriteAllowed(failed, hash, { force: true, now })).toBe(true);
    const ready = { status: "ready", offer_hash: hash, updated_at: fresh };
    expect(planRewriteAllowed(ready, "different", { force: true, now })).toBe(true);
    expect(planRewriteAllowed(null, hash, { force: true, now })).toBe(true);
  });
});

describe("already a lead matches the domain, not a substring of it", () => {
  it("keeps the company's own host and its subdomains, and drops a longer label", () => {
    expect(hostOnDomain("ai.com", "ai.com")).toBe(true);
    expect(hostOnDomain("www.ai.com", "ai.com")).toBe(true);
    expect(hostOnDomain("mail.ai.com", "ai.com")).toBe(true);
    expect(hostOnDomain("openai.com", "ai.com")).toBe(false);
    expect(hostOnDomain("notledgerly.com", "ledgerly.com")).toBe(false);
    expect(hostOnDomain("ledgerly.com.evil.com", "ledgerly.com")).toBe(false);
    expect(leadCoversDomain({ company_website: "https://openai.com" }, "ai.com")).toBe(false);
    expect(leadCoversDomain({ contact_email: "a@openai.com" }, "ai.com")).toBe(false);
    expect(leadCoversDomain({ company_website: "https://www.ai.com/jobs" }, "ai.com")).toBe(true);
    expect(leadCoversDomain({ company_website: "https://sub.ledgerly.com/jobs" }, "ledgerly.com")).toBe(true);
    expect(leadCoversDomain({ contact_email: "jo@mail.ledgerly.com" }, "ledgerly.com")).toBe(true);
    expect(leadCoversDomain({ contact_email: "jo@ledgerly.com" }, "ledgerly.com")).toBe(true);
    expect(leadCoversDomain({ company_website: "https://notledgerly.com" }, "ledgerly.com")).toBe(false);
    expect(leadCoversDomain({ company_website: "https://ledgerly.com.evil.com" }, "ledgerly.com")).toBe(false);
    expect(leadCoversDomain({ company_website: "https://foo.com,bar(baz)/a" }, "foo.com,bar(baz)")).toBe(true);
  });

  it("quotes commas and parentheses, and escapes LIKE metacharacters", () => {
    const tricky = domainLeadFilters("foo.com,bar(baz)")!;
    const terms = tricky.website.split(/(?<=\"),(?=company_website)/);
    expect(terms.length).toBeGreaterThan(1);
    for (const term of terms) expect(term).toMatch(/^company_website\.ilike\.".*"$/);
    expect(tricky.website).toContain("foo.com,bar(baz)");
    expect(tricky.website).not.toContain("ilike.%foo.com,");

    const wild = domainLeadFilters("a_b%c.com")!;
    const patterns = orPatterns(wild.website);
    expect(patterns.some((p) => p.includes("a\\_b\\%c.com"))).toBe(true);
    expect(patterns.some((p) => p.includes("a_b%c.com"))).toBe(false);
  });

  it("does not let the prefilter treat ai.com as openai.com", () => {
    const filters = domainLeadFilters("ai.com")!;
    const website = orPatterns(filters.website);
    const email = orPatterns(filters.email);
    const samples = [
      "https://openai.com",
      "https://openai.com/jobs",
      "https://notai.com",
      "openai.com",
      "https://ai.com.evil.com",
    ];
    for (const sample of samples) {
      expect(website.some((p) => ilike(p, sample)), sample).toBe(false);
    }
    expect(email.some((p) => ilike(p, "a@openai.com"))).toBe(false);
    expect(website.some((p) => ilike(p, "https://ai.com"))).toBe(true);
    expect(website.some((p) => ilike(p, "https://www.ai.com/jobs"))).toBe(true);
    expect(website.some((p) => ilike(p, "https://sub.ai.com"))).toBe(true);
    expect(email.some((p) => ilike(p, "a@ai.com"))).toBe(true);
    expect(email.some((p) => ilike(p, "a@mail.ai.com"))).toBe(true);
    expect(emailOnDomain("a@mail.ai.com", "ai.com")).toBe(true);
  });
});

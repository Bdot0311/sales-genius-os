import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  collectOffer,
  companyFits,
  emailOnDomain,
  matchingPosts,
  offerIsKnown,
  parsePlan,
  type SignalPlan,
} from "../../supabase/functions/_shared/signal-plan.ts";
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

describe("one credit per saved lead", () => {
  const FINDER = read("supabase/functions/find-signal-leads/index.ts");
  const SEARCH = read("supabase/functions/fetch-external-leads/index.ts");

  it("searches without charging and takes one credit right before the save", () => {
    expect(FINDER).toContain('billing: "per_saved_lead"');
    expect(FINDER).toMatch(/creditDelta: -1,\s*dailyDelta: 0/);
    expect(FINDER.indexOf("creditDelta: -1")).toBeLessThan(FINDER.indexOf('from("leads").insert'));
    expect(FINDER).toMatch(/Refund: signal lead not saved/);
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
});

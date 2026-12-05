import { APOLLO_GUIDE_PATH } from "./search-guides";

/**
 * Articles folded into a stronger page on the same topic.
 *
 * A young domain with four guides to "how to build an ICP" does not rank four
 * times. Google picks one, often a weak one, and leaves the rest at
 * "Discovered - currently not indexed"; AI answers cite whichever copy they
 * happened to read. One page per topic concentrates the links and the crawl.
 *
 * Each key is a retired slug; its value is the path that now answers the same
 * question. Most retired articles are rows in the blog_posts table, which this
 * repository does not edit, so retirement happens here instead:
 *
 *  - the build leaves retired slugs out of the sitemap, the crawler link index,
 *    the blog list and "keep reading", and emits a redirect page at the old URL
 *    whose canonical is the target and which forwards at once (meta refresh);
 *  - the article route forwards a visitor who lands on an old URL;
 *  - a link to a retired URL inside any article body is rewritten to the target
 *    when the article renders, so old database copy cannot point at it again.
 *
 * The three posts with "2024" in their titles are here too: each had a current
 * page on the same subject, so they redirect to it rather than live on with a
 * stale year in the search result.
 *
 * To retire another post, add one line. Targets must be live pages, never
 * another retired slug (a test checks).
 */
export const RETIRED_POSTS: Readonly<Record<string, string>> = {
  // ICP: one guide covering how to build it, the criteria, the template and tiers.
  "how-to-build-an-icp-from-scratch-a-3-step-guide": "/blog/b2b-icp-criteria-template",
  "how-to-build-an-icp-a-20-minute-strategy-for-founders": "/blog/b2b-icp-criteria-template",
  "b2b-ideal-customer-profile-template-a-4-step-guide": "/blog/b2b-icp-criteria-template",
  "icp-criteria-revenue-operations": "/blog/b2b-icp-criteria-template",

  // Lead and ICP scoring models: one practical guide; "what is ICP scoring" stays as the definition.
  "lead-scoring-for-b2b-saas-without-a-marketing-ops-team": "/blog/b2b-lead-scoring-models-startups",
  "build-a-simple-icp-scoring-framework-for-b2b-outbound": "/blog/b2b-lead-scoring-models-startups",

  // SPF, DKIM and DMARC for cold email.
  "spf-dkim-dmarc-cold-email-setup-a-deliverability-guide":
    "/blog/email-deliverability-for-cold-outreach-spf-dkim-dmarc-in-2026",

  // All-in-one outbound platform versus a stack of separate tools.
  "separate-tools-or-all-in-one-platform-which-outbound-stack-wins":
    "/blog/best-all-in-one-platform-for-outbound-sales-complete-comparison",
  "outbound-sales-stack-comparison-all-in-one-vs-pieced-together":
    "/blog/best-all-in-one-platform-for-outbound-sales-complete-comparison",

  // Salesloft alternatives (both titled 2024): the Salesloft alternative page.
  "best-salesloft-alternative-for-small-teams-in-2024": "/alternatives/salesloft",
  "5-best-salesloft-alternatives-for-startups-in-2024": "/alternatives/salesloft",

  // Instantly vs Smartlead (titled 2024): the current three-way comparison.
  "instantly-ai-vs-smartlead-which-cold-email-tool-wins-in-2024":
    "/blog/lemlist-vs-instantly-vs-smartlead-2026-comparison",

  // Apollo alternatives: the dated, sourced guide. /vs-apollo stays for "OutReign vs Apollo",
  // and the Apollo vs Instantly vs Salesloft comparison answers a different question.
  "apollo-alternative-for-founders": APOLLO_GUIDE_PATH,

  // Outreach alternatives.
  "best-outreach-io-alternative-cheap-sales-engagement-for-small-teams":
    "/blog/best-outreach-alternative-for-small-sales-teams-and-founders",

  // AI SDR versus a human SDR: the sourced cost comparison.
  "ai-sales-agent-vs-human-sdr-the-best-setup-for-2026": "/blog/ai-sdr-vs-human-sdr-cost",
};

/** Non-article URLs that only redirect, so an article should link past them. */
const REDIRECT_PAGES: Readonly<Record<string, string>> = {
  "/apollo-alternative": APOLLO_GUIDE_PATH,
};

/** Where a retired article now lives, or undefined for a live one. */
export const retiredTarget = (slug: string | undefined): string | undefined =>
  slug ? RETIRED_POSTS[slug] : undefined;

export const isRetired = (slug: string): boolean => slug in RETIRED_POSTS;

/**
 * An href with any link to a retired article pointed at its replacement.
 *
 * Accepts "/blog/x", "https://outreign.io/blog/x" and either with a trailing
 * slash, query or fragment; the fragment is dropped, because it named a heading
 * on the old page. /apollo-alternative, a redirect stub that older articles
 * link to, resolves the same way. Anything else comes back unchanged.
 */
export function resolveRetiredHref(href: string): string {
  const match = href.match(/^(?:https?:\/\/(?:www\.)?outreign\.io)?(\/[a-z0-9/-]*?)\/?(?:[?#].*)?$/i);
  if (!match) return href;
  const path = match[1].toLowerCase();
  const target = path.startsWith("/blog/") ? RETIRED_POSTS[path.slice("/blog/".length)] : REDIRECT_PAGES[path];
  if (!target) return href;
  return href.startsWith("http") ? `https://outreign.io${target}` : target;
}

/** Article body with every markdown link to a retired article repointed. */
export const rewriteRetiredLinks = (markdown: string): string =>
  markdown.replace(/\]\(([^)\s]+)\)/g, (whole, href: string) => {
    const next = resolveRetiredHref(href);
    return next === href ? whole : `](${next})`;
  });

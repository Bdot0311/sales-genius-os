import type { Plugin } from "vite";
import { readFileSync, writeFileSync } from "node:fs";
import { helpArticles, helpCategories } from "./src/components/help/helpArticles";
import { COMPETITORS } from "./src/data/competitors";
import { publicBlogPosts, mergePublicPosts } from "./src/data/public-blog-posts";
import type { BlogPost } from "./src/data/blog-posts";
import { searchGuides, APOLLO_GUIDE_PATH } from "./src/data/search-guides";
import { RETIRED_POSTS } from "./src/data/retired-posts";
import { DEFAULT_OG_IMAGE, withSocialVersion, articleSearchTitle } from "./src/lib/seo-utils";

/**
 * Build-time per-route head injection.
 *
 * OutReign is a client-rendered SPA, so without this plugin every route ships
 * the same homepage <head> in the initial HTML. React 19 head hoisting (via
 * src/components/seo/SEOHead.tsx) fixes titles/canonicals for JS-executing
 * clients, but non-JS crawlers and social preview scrapers only ever see the
 * static markup. This plugin emits one static HTML file per public route with
 * the route's real title, description, canonical, and og:/twitter: tags baked
 * in, so those crawlers get correct per-route metadata.
 *
 * It is a progressive enhancement: hosts that serve /<route>/index.html for a
 * given path get the tailored head; hosts that always fall back to the root
 * index.html are no worse off than before (runtime SEOHead still corrects the
 * head for real users). Values here mirror each page's SEOHead props so the
 * build-time and runtime <head> agree.
 *
 * Content routes (blog posts, help articles and categories) are generated from
 * the same data the app renders, so prerender coverage cannot drift from the
 * content or the sitemap. Before that, only the 13 marketing routes below had
 * a head of their own and every article served the homepage's — including its
 * canonical, which is why Search Console reported a crawled blog post as
 * "Duplicate without user-selected canonical".
 *
 * Each emitted page also carries a static index of internal links. The only
 * links in the shipped HTML used to sit inside <noscript>, which Googlebot
 * ignores because it executes JavaScript, so every article was reachable from
 * the sitemap alone and sat at "Discovered - currently not indexed" with no
 * crawl. The index renders inside #root, which createRoot() replaces on mount,
 * so it costs real users nothing and mirrors the links the app itself renders.
 */

const DOMAIN = "https://outreign.io";

interface RouteMeta {
  /** Route path, e.g. "/pricing". "/" is the homepage (rewrites root index.html). */
  path: string;
  title: string;
  description: string;
  /**
   * og:/twitter: title and description, when social should differ from search.
   *
   * Search wants the words people type; a social preview wants the line that
   * stops a scroll, and truncates around 125 characters. Writing one string
   * into both meant the homepage could not do either job properly. Both fall
   * back to the search values, so routes that do not care are unaffected.
   */
  socialTitle?: string;
  socialDescription?: string;
}

// Titles/descriptions mirror the SEOHead props in each page component.
// Keep them in sync when a page's SEOHead title/description changes.
const ROUTES: RouteMeta[] = [
  {
    path: "/",
    title: "AI SDR & Cold Email Software for Small B2B Teams | OutReign",
    description:
      "AI SDR and cold email software for founders and small B2B teams. Get ranked prospects with verified emails, then let AI draft outreach and work the replies.",
    socialTitle: "Outbound superpowers. Headcount of one.",
    socialDescription:
      "Ranked prospects, verified emails, and AI that works your replies.",
  },
  {
    path: "/pricing",
    title: "OutReign Pricing — Outbound Plans for Founders & SDR Teams",
    description:
      "OutReign plans from $0 to $249/month. Find B2B leads, verify emails, and draft outreach without the tool sprawl. 14-day free trial on paid plans.",
  },
  {
    path: "/security",
    title: "Security & Data Protection | OutReign",
    description:
      "How OutReign protects your data: encryption in transit and at rest, least-privilege access, GDPR and CCPA compliance, and SOC 2 Type II in progress.",
  },
  {
    path: "/accessibility",
    title: "Accessibility Statement | OutReign",
    description:
      "OutReign's accessibility statement: our WCAG 2.1 Level AA commitment, keyboard and screen-reader support, known limitations, and how to report a barrier.",
  },
  {
    path: "/customers",
    title: "OutReign Customers and Their Results",
    description:
      "Named OutReign customers and the results each one got from outbound with OutReign, plus OutReign's rating, its source and the number of reviews.",
  },
  {
    path: "/partners",
    title: "Partners — Tools That Work Alongside OutReign",
    description:
      "Independent tools and vendors OutReign partners with. Cold email infrastructure, deliverability, and more, picked to complement your outbound workflow.",
  },
  {
    path: "/demo",
    title: "See OutReign in Action | Product Demo",
    description:
      "Watch how OutReign takes you from ICP to ranked prospects with verified emails and AI-drafted outreach in under 2 minutes.",
  },
  {
    path: "/help",
    title: "Help Center - OutReign Support & Documentation",
    description:
      "Get instant answers to your OutReign questions. Browse guides, troubleshooting tips, API documentation, and contact our support team.",
  },
  {
    path: "/sales-operations-software",
    title: "Sales Operations Software for B2B Outbound Teams | OutReign",
    description:
      "Sales operations software for outbound B2B teams: plain-English lead search, SMTP-verified emails, AI drafting and reply management in one platform.",
  },
  {
    path: "/ai-sdr-agent",
    title: "AI SDR Agent — Autonomous Outbound Sales | OutReign",
    description:
      "OutReign's AI SDR agent finds your prospects, verifies their emails, writes personalized outreach, and works the replies from your Gmail. Free plan included.",
    socialTitle: "An AI SDR agent that runs your outbound. Headcount of one.",
    socialDescription:
      "Ranked prospects, verified emails, and an AI SDR agent that works the replies from your Gmail. Free plan included.",
  },
  {
    path: "/ai-agent-skills",
    title: "Agent Skills: Teach Your AI SDR How You Work | OutReign",
    description:
      "Write a skill once and call it by name: '/our-icp draft these' applies your own instructions. Premade skills on every plan, custom skills on paid plans.",
    socialTitle: "Teach the agent how you work, once.",
    socialDescription:
      "Invoke a skill by name and the agent follows your instructions for that request. Ten premade skills free on every plan.",
  },
  {
    path: "/stop-emails-going-to-spam",
    title: "How to Stop Your Cold Emails Going to Spam | OutReign",
    description:
      "Five things decide whether cold email reaches the inbox, and your wording matters least. What to fix, in the order that actually moves placement.",
    socialTitle: "Your cold email copy is not why you are in spam.",
    socialDescription:
      "Authentication, bounces and sending volume decide placement. The wording comes last. What to fix, in order.",
  },
  {
    path: "/prospect-research",
    title: "Research Every Prospect Without Spending 20 Minutes Each | OutReign",
    description:
      "Get a researched, personalised first email for every lead without doing the reading yourself: how it works, what it costs, and where it stops.",
    socialTitle: "You cannot research every company before you email it. So do not.",
    socialDescription:
      "The research runs per lead, the draft quotes what it found, and you approve it. Free plan included.",
  },
  {
    path: "/cold-email-software",
    title: "Cold Email Software That Lands in the Inbox | OutReign",
    description:
      "Cold email software built for replies: ICP scoring picks who to email, SMTP verification keeps you out of spam, and AI drafts every message. Free plan included.",
    socialTitle: "Cold email software built for replies, not just sends.",
    socialDescription:
      "ICP scoring, SMTP-verified emails, and AI-drafted cold email — in one platform. Free plan included.",
  },
  {
    path: "/apollo-alternative",
    title: "Apollo Alternatives Guide | OutReign",
    description:
      "Compare seven Apollo alternatives for small B2B teams, with dated pricing, workflow differences and limitations.",
  },
  {
    path: "/vs-apollo",
    title: "OutReign vs Apollo — Which Should You Use?",
    description:
      "Honest comparison of OutReign and Apollo. Apollo gives you a database. OutReign tells you who to email first. See where each tool wins.",
  },
  {
    path: "/vs-instantly",
    title: "OutReign vs Instantly — Which Should You Use?",
    description:
      "Honest comparison of OutReign and Instantly. Instantly is a sender. OutReign is a sender that first tells you who's worth emailing.",
  },
  {
    path: "/vs-rocketreach",
    title: "OutReign vs RocketReach — Best RocketReach Alternative?",
    description:
      "Honest comparison of OutReign and RocketReach. RocketReach gives you contact data. OutReign tells you who to email first and writes the message.",
  },
  {
    path: "/vs-lusha",
    title: "OutReign vs Lusha — Which Should You Use?",
    description:
      "Honest comparison of OutReign and Lusha. Lusha gives you contact data. OutReign scores who to email first, drafts, and manages replies. See where each wins.",
  },
  {
    path: "/vs-zoominfo",
    title: "OutReign vs ZoomInfo — Which Should You Use?",
    description:
      "Honest comparison of OutReign and ZoomInfo. ZoomInfo is enterprise B2B data with intent signals. OutReign is self-serve outbound for founders and small teams.",
  },
  // The rest of the public routes carried in sitemap.xml. Titles and
  // descriptions mirror each page's SEOHead; /install has no SEOHead at all, so
  // its entry here is the only per-route metadata it gets. /connect now has one
  // and the two are kept identical — the build bakes these in for crawlers and
  // React re-applies SEOHead on the client, so a disagreement would show one
  // title to Google and another to a visitor.
  {
    path: "/connect",
    title: "Connect OutReign to Claude and other MCP clients",
    description:
      "Add the OutReign MCP server to Claude, Cursor or any MCP client to search prospects and draft outreach from your assistant.",
  },
  {
    path: "/privacy",
    title: "Privacy Policy & Data Protection | OutReign",
    description:
      "Learn how OutReign collects, uses, and protects your personal data. It lists the companies that process it for us and the rights you have over it.",
  },
  {
    path: "/terms",
    title: "Terms of Service - User Agreement & Policies | OutReign",
    description:
      "Review the OutReign Terms of Service. Understand your rights and responsibilities when using our AI-powered sales platform.",
  },
  {
    path: "/api-docs",
    title: "API Documentation – OutReign Developer Portal",
    description:
      "Complete OutReign REST API reference with code examples in JavaScript, Python, PHP & cURL. Manage leads, deals, contacts, workflows & outreach programmatically.",
  },
  {
    path: "/api-status",
    title: "API Status & System Uptime - OutReign Developer Platform",
    description:
      "Real-time OutReign API status, system uptime monitoring, and incident history. Check REST API, GraphQL, webhooks, and edge function availability.",
  },
  {
    path: "/request-integration",
    title: "Request a new integration | OutReign",
    description:
      "Tell us which tool you'd like OutReign to integrate with. We prioritize integrations based on customer demand.",
  },
  {
    path: "/install",
    title: "Install OutReign on your phone or desktop",
    description:
      "Add OutReign to your home screen for full-screen access, offline support and push notifications. Step-by-step instructions for iOS, Android and desktop.",
  },
];

/** Truncate to a length search engines will actually show, on a word boundary. */
const clampDescription = (text: string, max = 158): string => {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 40 ? cut.slice(0, lastSpace) : cut).replace(/[.,;:]$/, "")}…`;
};

/**
 * Every published article, database rows first.
 *
 * Most articles are published by the scheduled generator straight into the
 * blog_posts table, so for months the build only knew about the 16 seeded
 * files: the other 18 URLs existed but appeared in no sitemap and in no static
 * link index, which is exactly the "Discovered - currently not indexed" state
 * Search Console reported them in. The plugin now reads the live table at build
 * time (see refreshBlogPosts) and falls back to the committed snapshot, so a
 * build without network access still covers every article.
 */
let BLOG_POSTS = publicBlogPosts;

/** Read a build-time env value from the process or, failing that, from .env. */
function buildEnv(name: string): string | undefined {
  if (process.env[name]) return process.env[name];
  try {
    const line = readFileSync(".env", "utf8")
      .split("\n")
      .find((l) => l.startsWith(`${name}=`));
    return line?.slice(name.length + 1).trim().replace(/^"|"$/g, "") || undefined;
  } catch {
    return undefined;
  }
}

/** Pull the live article list at build time; keep the snapshot on any failure. */
async function refreshBlogPosts(log: (message: string) => void): Promise<void> {
  const url = buildEnv("VITE_SUPABASE_URL");
  const key = buildEnv("VITE_SUPABASE_PUBLISHABLE_KEY");
  if (!url || !key) return;
  try {
    const response = await fetch(
      `${url}/rest/v1/blog_posts?select=slug,title,description,content,category,keywords,reading_time,published_at&order=published_at.desc`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) },
    );
    if (!response.ok) {
      log(`seo-routes: blog_posts fetch failed [${response.status}]; using snapshot`);
      return;
    }
    const rows = (await response.json()) as Array<{
      slug: string;
      title: string;
      description: string;
      published_at: string;
      content: string;
      category: string;
      keywords: string[];
      reading_time: string;
    }>;
    if (!Array.isArray(rows) || rows.length === 0) return;
    const live: BlogPost[] = rows.map((p) => ({
      slug: p.slug,
      title: p.title,
      description: p.description,
      publishedAt: String(p.published_at).slice(0, 10),
      content: p.content,
      category: p.category,
      keywords: p.keywords ?? [],
      readingTime: p.reading_time,
    }));
    BLOG_POSTS = mergePublicPosts(searchGuides, live, publicBlogPosts);
    // Refresh before the separate SSR bundle is loaded, including article bodies.
    // Only the public blog table is serialized; never session/account records.
    writeFileSync("src/data/blog-db-snapshot.ts", `// AUTO-GENERATED public article snapshot.\nimport type { BlogPost } from "./blog-posts";\nexport type BlogDbPost = BlogPost;\nexport const blogDbSnapshot: BlogDbPost[] = ${JSON.stringify(live, null, 2)};\n`);
    CONTENT_ROUTES = contentRoutes();
    ALL_ROUTES = [...ROUTES, ...CONTENT_ROUTES];
    log(`seo-routes: ${live.length} articles read from the database`);
  } catch (error) {
    log(`seo-routes: blog_posts unreachable (${String(error)}); using snapshot`);
  }
}

// Content routes, generated from the data the app renders so the two cannot
// drift. Titles mirror the pattern each page's SEOHead uses.
function contentRoutes(): RouteMeta[] {
  return [
    {
      path: "/blog",
      title: "OutReign Blog — B2B Outbound, ICP and Lead Generation Guides",
      description:
        "Practical guides on building an ICP, scoring leads, finding verified B2B contacts and running cold email that gets replies.",
    },
    ...BLOG_POSTS.map((post) => ({
      path: `/blog/${post.slug}`,
      title: articleSearchTitle(post),
      description: clampDescription(post.description),
    })),
    ...helpCategories.map((category) => ({
      path: `/help/category/${category.id}`,
      title: `${category.title} — OutReign Help Center`,
      description: clampDescription(category.description),
    })),
    ...helpArticles.map((article) => ({
      path: `/help/article/${article.slug}`,
      title: `${article.title} — OutReign Help Center`,
      description: clampDescription(article.description),
    })),
    // One page per tool people search to replace. Generated from the same table
    // the pages render from, so a new competitor gets a head, a sitemap entry and
    // a place in the crawler link index without anything else being edited.
    ...COMPETITORS.map((tool) => ({
      path: `/alternatives/${tool.slug}`,
      title: `${tool.name} Alternative | OutReign`,
      description: clampDescription(
        `${tool.intent}. OutReign finds the prospects, scores them against your ICP, writes the email and handles the reply. Free to start.`,
      ),
    })),
  ];
}

let CONTENT_ROUTES: RouteMeta[] = contentRoutes();

let ALL_ROUTES: RouteMeta[] = [...ROUTES, ...CONTENT_ROUTES];

/**
 * Old URLs that forward to the page that now answers the same question.
 *
 * The site is served from Cloudflare over a static origin, so this repository
 * cannot send a 301. Each old URL instead gets a file whose canonical names the
 * target and whose meta refresh forwards at once, which Google treats as a
 * permanent redirect, and the app's own route forwards a visitor too. None of
 * them is listed in the sitemap or the crawler link index.
 */
const REDIRECTS: Readonly<Record<string, string>> = {
  "/apollo-alternative": APOLLO_GUIDE_PATH,
  ...Object.fromEntries(Object.entries(RETIRED_POSTS).map(([slug, target]) => [`/blog/${slug}`, target])),
};

const isRedirect = (path: string): boolean => path in REDIRECTS;

/** A file for each retired article URL, titled like the page it forwards to. */
function redirectRoutes(): RouteMeta[] {
  return Object.keys(REDIRECTS)
    .filter((path) => !ALL_ROUTES.some((route) => route.path === path))
    .map((path) => {
      const target = ALL_ROUTES.find((route) => route.path === REDIRECTS[path]);
      return {
        path,
        title: target?.title ?? "OutReign",
        description: target?.description ?? "",
      };
    });
}

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const canonicalFor = (path: string): string =>
  path === "/" ? `${DOMAIN}/` : `${DOMAIN}${path.replace(/\/$/, "")}`;

/**
 * A static list of every public URL, rendered into #root.
 *
 * createRoot() replaces the container's children on mount, so this is gone
 * before a real user paints — but it is present in the HTML a crawler fetches
 * before it decides whether a URL is worth rendering. It deliberately sits
 * outside <noscript>: Googlebot executes JavaScript and therefore never reads
 * noscript content, which is where the site's only internal links used to be.
 *
 * The links mirror what the rendered app shows, so this is a prerender of the
 * real navigation rather than crawler-only content.
 */
function renderLinkIndex(currentPath: string): string {
  const group = (heading: string, routes: RouteMeta[]) => {
    const items = routes
      .filter((r) => r.path !== currentPath && !isRedirect(r.path))
      .map(
        (r) =>
          `<li><a href="${escapeHtml(canonicalFor(r.path))}">${escapeHtml(r.title)}</a></li>`,
      )
      .join("");
    return items ? `<h2>${escapeHtml(heading)}</h2><ul>${items}</ul>` : "";
  };

  const isBlog = (r: RouteMeta) => r.path.startsWith("/blog");
  const isHelp = (r: RouteMeta) => r.path.startsWith("/help");
  const isAlternative = (r: RouteMeta) => r.path.startsWith("/alternatives/");

  return [
    // Visually hidden via inline styles (no stylesheet dependency) so real
    // visitors never see a flash of unstyled link text before the CSS and the
    // React bundle land. Crawlers still parse the markup and follow the links.
    '<nav aria-label="Site index" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">',
    group("Product", ROUTES),
    // Its own group on purpose. These are content routes but neither blog nor
    // help, so the two filters below would have dropped them from the index
    // entirely — a set of pages with no internal links pointing at them, which
    // is the one thing that would stop them ranking.
    group("Alternatives", CONTENT_ROUTES.filter(isAlternative)),
    group("Guides and articles", CONTENT_ROUTES.filter(isBlog)),
    group("Help center", CONTENT_ROUTES.filter(isHelp)),
    "</nav>",
  ]
    .filter(Boolean)
    .join("");
}

/** Rewrite the head tags in a copy of index.html for one route. */
function renderRouteHtml(baseHtml: string, meta: RouteMeta): string {
  const title = escapeHtml(meta.title);
  const description = escapeHtml(meta.description);
  const socialTitle = escapeHtml(meta.socialTitle ?? meta.title);
  const socialDescription = escapeHtml(meta.socialDescription ?? meta.description);
  const canonical = escapeHtml(canonicalFor(REDIRECTS[meta.path] ?? meta.path));

  const replacements: Array<[RegExp, string]> = [
    [/<title>[\s\S]*?<\/title>/, `<title>${title}</title>`],
    [/<meta name="title" content="[^"]*"\s*\/?>/, `<meta name="title" content="${title}" />`],
    [/<meta name="description" content="[^"]*"\s*\/?>/, `<meta name="description" content="${description}">`],
    [/<link rel="canonical" href="[^"]*"\s*\/?>/, `<link rel="canonical" href="${canonical}" />`],
    [/<meta property="og:url" content="[^"]*"\s*\/?>/, `<meta property="og:url" content="${canonical}" />`],
    [/<meta property="og:title" content="[^"]*"\s*\/?>/, `<meta property="og:title" content="${socialTitle}">`],
    [/<meta name="twitter:title" content="[^"]*"\s*\/?>/, `<meta name="twitter:title" content="${socialTitle}">`],
    [/<meta property="og:description" content="[^"]*"\s*\/?>/, `<meta property="og:description" content="${socialDescription}">`],
    [/<meta name="twitter:description" content="[^"]*"\s*\/?>/, `<meta name="twitter:description" content="${socialDescription}">`],
  ];

  let html = baseHtml;
  for (const [pattern, value] of replacements) {
    // Replacer functions, so a "$" in a title or description is never read as
    // a pattern. "$&", "$`" and "$'" are special in a replacement string even
    // when the regex has no capture groups, and these values are page copy --
    // a description quoting a price is ordinary.
    html = html.replace(pattern, () => value);
  }
  if (isRedirect(meta.path)) {
    html = html.replace("</head>", () => `<meta http-equiv="refresh" content="0;url=${escapeHtml(REDIRECTS[meta.path])}"></head>`);
  }
  if (meta.path.startsWith("/blog/")) {
    const post = publicBlogPosts.find((p) => `/blog/${p.slug}` === meta.path);
    if (post) {
      const schema = JSON.stringify({ "@context": "https://schema.org", "@type": "Article", headline: post.title,
        description: post.description, datePublished: post.publishedAt, dateModified: post.publishedAt,
        author: { "@type": "Person", name: "Brandon Yakubov" },
        publisher: { "@type": "Organization", name: "OutReign" }, mainEntityOfPage: canonicalFor(meta.path),
      }).replace(/</g, "\\u003c");
      html = html.replace("</head>", () => `<meta property="og:type" content="article"><script type="application/ld+json">${schema}</script></head>`)
        .replace(/<meta property="og:type" content="website"\s*\/?>/, "");
    }
  }

  // Seed #root with the link index. React clears the container on mount, so
  // this never reaches a rendered page.
  html = html.replace(
    /<div id="root"><\/div>/,
    () => `<div id="root">${renderLinkIndex(meta.path)}</div>`,
  );

  return html;
}

/**
 * Sitemap, generated from the same route list the prerender uses.
 *
 * The previous sitemap.xml was hand-maintained: every entry carried a
 * hand-typed lastmod that went stale (2026-06-01) and new content had to be
 * added by hand, so blog posts and help articles could be listed with a date
 * months older than the content. A stale lastmod gives Google no reason to
 * recrawl a URL it has only "discovered", which is exactly the state those
 * pages were stuck in. Generating it here keeps coverage and freshness tied to
 * the content itself.
 */
function renderSitemap(_buildDate: string): string {
  const blogDates = new Map(BLOG_POSTS.map((p) => [`/blog/${p.slug}`, p.publishedAt]));

  const priorityFor = (path: string): string => {
    if (path === "/") return "1.0";
    if (
      path === "/pricing" ||
      path.startsWith("/vs-") ||
      path.startsWith("/alternatives/")
    ) {
      // Commercial intent: someone searching these has already decided to move.
      return "0.9";
    }
    if (path === "/blog" || path === "/help" || path === "/sales-operations-software" || path === "/ai-sdr-agent" || path === "/cold-email-software" || path === "/prospect-research" || path === "/stop-emails-going-to-spam" || path === "/ai-agent-skills") return "0.8";
    if (path.startsWith("/blog/")) return "0.7";
    if (path.startsWith("/help/")) return "0.6";
    return "0.5";
  };

  const changefreqFor = (path: string): string => {
    if (path === "/" || path === "/blog" || path === "/pricing") return "weekly";
    return "monthly";
  };

  const urls = ALL_ROUTES.filter((route) => !isRedirect(route.path)).map((route) => {
    const lastmod = blogDates.get(route.path);
    const image =
      route.path === "/"
        ? `\n    <image:image>\n      <image:loc>${escapeHtml(withSocialVersion(DEFAULT_OG_IMAGE))}</image:loc>\n      <image:title>OutReign social card</image:title>\n    </image:image>`
        : "";
    return `  <url>\n    <loc>${escapeHtml(canonicalFor(route.path))}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ""}\n    <changefreq>${changefreqFor(route.path)}</changefreq>\n    <priority>${priorityFor(route.path)}</priority>${image}\n  </url>`;
  }).join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generated at build time from the app's route and content data. Do not edit by hand. -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls}
</urlset>
`;
}


export function seoRoutesPlugin(): Plugin {
  return {
    name: "outreign-seo-routes",
    apply: "build",
    enforce: "post",
    async buildStart() {
      await refreshBlogPosts((message) => this.info(message));
    },
    generateBundle(_options, bundle) {
      const indexAsset = bundle["index.html"];
      if (!indexAsset || indexAsset.type !== "asset" || typeof indexAsset.source !== "string") {
        this.warn("seo-routes: index.html asset not found; skipping per-route head injection.");
        return;
      }
      const baseHtml = indexAsset.source;

      for (const meta of [...ALL_ROUTES, ...redirectRoutes()]) {
        const html = renderRouteHtml(baseHtml, meta);
        if (meta.path === "/") {
          // Rewrite the root index.html in place so the homepage (and the SPA
          // fallback for unknown routes) carries the homepage head.
          indexAsset.source = html;
        } else {
          this.emitFile({
            type: "asset",
            fileName: `${meta.path.replace(/^\//, "")}/index.html`,
            source: html,
          });
        }
      }

      const buildDate = new Date().toISOString().slice(0, 10);
      this.emitFile({
        type: "asset",
        fileName: "sitemap.xml",
        source: renderSitemap(buildDate),
      });

      this.info(

        `seo-routes: emitted ${ALL_ROUTES.length} routes ` +
          `(${ROUTES.length} marketing, ${CONTENT_ROUTES.length} content)`,
      );
    },
  };
}

export default seoRoutesPlugin;

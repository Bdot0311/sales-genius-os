/**
 * Real 404s for outreign.io.
 *
 * The host answers every path that has no file of its own with the SPA's
 * index.html and a 200, which is the homepage. React Router then draws the
 * NotFound page in the browser, but the status a crawler or an agent reads is
 * still 200, so a made-up address looks like a real page that says the same
 * thing as the homepage. netlify.toml and public/_headers are not read by this
 * host (see AGENTS.md), so the status cannot be fixed from the build: it has to
 * be set where the response is made, which is the Cloudflare edge.
 *
 * This worker sits on outreign.io/* and changes one thing. When the host
 * answered with the homepage's HTML for a path that is neither the homepage nor
 * a route the app knows, the response becomes a 404 with a noindex header and
 * a small "Page not found" body. Everything else passes through untouched:
 * prerendered pages, files, redirects, the app's own routes and any non-HTML
 * response.
 *
 * The body keeps the app's scripts, so a browser still boots the SPA and draws
 * the NotFound page exactly as before. A route the list below is missing (one
 * added to src/App.tsx after this worker was deployed) therefore still works
 * for a visitor; only its status is wrong until the worker is redeployed.
 * src/lib/not-found-worker.test.ts fails when this list and App.tsx disagree.
 */

/**
 * Every <Route path> in src/App.tsx except the "*" catch-all.
 *
 * Prerendered pages have a file of their own and never reach the check below,
 * but they are listed anyway so the list is a plain copy of the router and easy
 * to compare. React Router matches case-insensitively, and so does this.
 */
export const APP_ROUTES = [
  "/",
  "/auth",
  "/appsumo",
  "/.lovable/oauth/consent",
  "/connect",
  "/pricing",
  "/sales-operations-software",
  "/ai-sdr-agent",
  "/cold-email-software",
  "/prospect-research",
  "/stop-emails-going-to-spam",
  "/ai-agent-skills",
  "/apollo-alternative",
  "/alternatives/:slug",
  "/vs-apollo",
  "/vs-instantly",
  "/vs-lusha",
  "/vs-zoominfo",
  "/vs-rocketreach",
  "/partners",
  "/customers",
  "/guides",
  "/guides/email-warmup",
  "/guides/b2b-icp-criteria-template",
  "/demo",
  "/api-docs",
  "/api-status",
  "/request-integration",
  "/privacy",
  "/terms",
  "/security",
  "/accessibility",
  "/confirmation",
  "/help",
  "/help/category/:category",
  "/help/article/:slug",
  "/install",
  "/checkout",
  "/onboarding",
  "/dashboard",
  "/dashboard/whats-new",
  "/dashboard/bulk-runs",
  "/dashboard/leads",
  "/dashboard/leads/saved",
  "/dashboard/accounts",
  "/dashboard/visitors",
  "/dashboard/coach",
  "/dashboard/coach/live",
  "/dashboard/coach/playbooks",
  "/dashboard/pipeline",
  "/dashboard/outreach",
  "/dashboard/sequence-builder",
  "/dashboard/playbook",
  "/dashboard/calendar",
  "/dashboard/analytics",
  "/dashboard/automations",
  "/dashboard/sequences/:id",
  "/dashboard/sequences",
  "/dashboard/message-blocks",
  "/dashboard/icp",
  "/dashboard/inbox",
  "/dashboard/deliverability",
  "/integrations",
  "/settings",
  "/dashboard/settings",
  "/onboarding-status",
  "/dashboard/onboarding-status",
  "/dashboard/agent",
  "/dashboard/missions",
  "/dashboard/agent/chat",
  "/dashboard/agent/chat/:threadId",
  "/admin/*",
  "/client-portal/:token",
  "/blog",
  "/blog/:slug",
];

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "/blog/:slug" → /^\/blog\/[^/]+\/?$/i, "/admin/*" → /admin and anything under it. */
const toRegex = (pattern) => {
  if (pattern.endsWith("/*")) {
    const base = pattern.slice(0, -2).split("/").map(escapeRegex).join("/");
    return new RegExp(`^${base}(?:/.*)?$`, "i");
  }
  const body = pattern
    .split("/")
    .map((segment) => (segment.startsWith(":") ? "[^/]+" : escapeRegex(segment)))
    .join("/");
  return new RegExp(`^${body === "" ? "/" : body}/?$`, "i");
};

const ROUTE_REGEXES = APP_ROUTES.map(toRegex);

/** True when the app has a route for this path, or the path is the homepage file itself. */
export function isKnownPath(pathname) {
  if (pathname === "/" || pathname === "/index.html") return true;
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // A malformed escape is not a route either; match the raw path.
  }
  return ROUTE_REGEXES.some((re) => re.test(decoded));
}

const HOME_CANONICAL = /<link\s+rel="canonical"\s+href="https:\/\/outreign\.io\/"\s*\/?>/i;

/**
 * True when the HTML is the homepage, which is what the host serves for a path
 * with no file. Every prerendered page and every redirect file carries its own
 * canonical, so only the fallback names the homepage.
 */
export function isSpaFallback(html) {
  return HOME_CANONICAL.test(html);
}

const NOT_FOUND_BODY =
  '<main style="max-width:40rem;margin:4rem auto;padding:0 1.5rem;font-family:system-ui,sans-serif;color:#fff">' +
  "<h1>Page not found</h1>" +
  "<p>There is no page at this address on outreign.io.</p>" +
  '<ul><li><a href="https://outreign.io/">OutReign home</a></li>' +
  '<li><a href="https://outreign.io/pricing">Pricing</a></li>' +
  '<li><a href="https://outreign.io/help">Help center</a></li></ul>' +
  "</main>";

/** Turns the homepage HTML into a not-found page while keeping the app's scripts. */
function rewriteAsNotFound(response) {
  return new HTMLRewriter()
    .on("title", {
      element(el) {
        el.setInnerContent("Page not found | OutReign");
      },
    })
    .on('link[rel="canonical"]', {
      element(el) {
        el.remove();
      },
    })
    .on('meta[name="description"]', {
      element(el) {
        el.setAttribute("content", "There is no page at this address on outreign.io.");
      },
    })
    .on('script[type="application/ld+json"]', {
      element(el) {
        el.remove();
      },
    })
    .on("head", {
      element(el) {
        el.append('<meta name="robots" content="noindex">', { html: true });
      },
    })
    .on("div#root", {
      element(el) {
        // Without this marker main.tsx uses createRoot(), which replaces the
        // body below with the app's own NotFound page.
        el.removeAttribute("data-prerendered");
        el.setInnerContent(NOT_FOUND_BODY, { html: true });
      },
    })
    .transform(response);
}

export default {
  async fetch(request) {
    const response = await fetch(request);

    if (request.method !== "GET" && request.method !== "HEAD") return response;
    if (response.status !== 200) return response;
    if (!(response.headers.get("content-type") || "").includes("text/html")) return response;

    const url = new URL(request.url);
    if (isKnownPath(url.pathname)) return response;

    // A HEAD response has no body to read, so look at what a GET would get.
    const probe =
      request.method === "HEAD"
        ? await fetch(new Request(request.url, { method: "GET", headers: request.headers }))
        : response.clone();
    const html = await probe.text();
    if (!isSpaFallback(html)) return response;

    const headers = new Headers(response.headers);
    headers.set("X-Robots-Tag", "noindex");
    headers.set("Cache-Control", "no-store");
    headers.delete("Content-Length");

    if (request.method === "HEAD") {
      return new Response(null, { status: 404, statusText: "Not Found", headers });
    }

    const notFound = new Response(html, { status: 404, statusText: "Not Found", headers });
    return rewriteAsNotFound(notFound);
  },
};

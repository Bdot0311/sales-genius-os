import { describe, expect, it } from "vitest";
import { globSync, readFileSync } from "node:fs";
import { sep } from "node:path";
import { COMPETITORS } from "@/data/competitors";

const ENTRY = readFileSync("src/entry-server.tsx", "utf8");
const PLUGIN = readFileSync("vite-plugin-seo-routes.ts", "utf8");
const SCRIPT = readFileSync("scripts/prerender.mjs", "utf8");
const ROBOTS = readFileSync("public/robots.txt", "utf8");

/**
 * The paths in entry-server's PAGES map.
 *
 * The alternative pages are added to it in a loop rather than written out, so
 * reading the literal block alone would leave eight pages unchecked by
 * everything below.
 */
const prerendered = (() => {
  const block = ENTRY.slice(
    ENTRY.indexOf("const PAGES"),
    ENTRY.indexOf("export const prerenderablePaths"),
  );
  const literal = [...block.matchAll(/"([^"]+)":/g)].map((m) => m[1]);
  const generated = ENTRY.includes("PAGES[`/alternatives/${tool.slug}`]")
    ? COMPETITORS.map((tool) => `/alternatives/${tool.slug}`)
    : [];
  return [...literal, ...generated];
})();

/**
 * Every path the SEO plugin emits a per-route HTML file and a sitemap entry
 * for. The alternative pages are built from a template literal over the same
 * competitor table, so they are reconstructed here rather than scraped.
 */
const routed = new Set([
  ...[...PLUGIN.matchAll(/path: "([^"]+)"/g)].map((m) => m[1]),
  ...(PLUGIN.includes("path: `/alternatives/${tool.slug}`")
    ? COMPETITORS.map((tool) => `/alternatives/${tool.slug}`)
    : []),
]);

/**
 * Only the homepage was rendered to static HTML. Every other public page
 * shipped a head, a hidden link index and an empty div.
 *
 * Googlebot executes JavaScript, so it comes back and reads the page. The nine
 * AI crawlers robots.txt invites by name — GPTBot, ClaudeBot, PerplexityBot,
 * Google-Extended, CCBot and the rest — mostly do not. They were being welcomed
 * to pages with no prose on them, so there was nothing to quote or ground an
 * answer in.
 */
describe("the pages a crawler can read without running JavaScript", () => {
  it("covers the commercial pages, not just the homepage", () => {
    expect(prerendered).toContain("/");
    for (const path of [
      "/cold-email-software",
      "/ai-sdr-agent",
      "/sales-operations-software",
      "/vs-apollo",
      "/vs-instantly",
      "/vs-lusha",
      "/vs-zoominfo",
      "/vs-rocketreach",
      "/pricing",
    ]) {
      expect(prerendered, path).toContain(path);
    }
  });

  it("covers every alternative page, which are the highest-intent of the lot", () => {
    // "{tool} alternative" is searched by someone who has already decided to
    // leave. Shipping those as an empty shell to the crawlers that answer that
    // question would waste the whole point of having them.
    for (const tool of COMPETITORS) {
      expect(prerendered, tool.slug).toContain(`/alternatives/${tool.slug}`);
    }
  });

  it("gives a page that reads a route param something to read it from", () => {
    // A component rendered directly under StaticRouter has no matched route, so
    // useParams() returns nothing. AlternativeTo would have seen an empty slug,
    // fallen through to its redirect, and prerendered to nothing at all.
    expect(ENTRY).toContain('pattern: "/alternatives/:slug"');
    expect(ENTRY).toContain("<Route path={pattern ?? url}");
  });

  it("only prerenders a path the plugin actually emits a file for", () => {
    // The script injects into dist/<path>/index.html. A path with no emitted
    // file has nothing to inject into, and the build would report it as a
    // failure rather than shipping it.
    for (const path of prerendered) {
      expect(routed, `${path} is prerendered but has no route in the SEO plugin`).toContain(path);
    }
  });

  it("prerenders every marketing page the plugin routes", () => {
    /**
     * The check above runs one way: everything prerendered has a file to go
     * in. Nothing ran the other way, and that is the gap a new page falls
     * through. /prospect-research was added to App.tsx, to the SEO plugin and
     * to the sitemap, and shipped as a head with no body, because
     * `prerenderablePaths` is `Object.keys(PAGES)` in entry-server and the
     * page was not in PAGES. Nothing failed: the build said 131/131, the
     * head-tag check passed 140/140, and the one page written specifically
     * for AI crawlers to read had nothing on it for them to read.
     *
     * Every routed path has to be prerendered or named here with a reason.
     */
    const HEAD_ONLY: Record<string, string> = {
      "/apollo-alternative": "a redirect stub to /alternatives; scripts/check-head.mjs knows it as one",
      "/connect": "signed-in integration callback, nothing public to render",
      "/install": "redirects to the extension store",
      "/demo": "books a call through a third-party widget",
      "/api-docs": "redirects to the documentation host",
      "/api-status": "renders live status fetched per request, so a baked copy would be wrong",
    };
    const missing = [...routed].filter((path) => !prerendered.includes(path) && !(path in HEAD_ONLY));
    expect(
      missing,
      `routed but not prerendered, so they ship a head and an empty div: ${missing.join(", ")}. ` +
        "Add the page to PAGES in src/entry-server.tsx, or to HEAD_ONLY above with the reason.",
    ).toEqual([]);
    // The allowlist must not outlive its entries.
    for (const path of Object.keys(HEAD_ONLY)) {
      expect(routed, `${path} is allowlisted but no longer routed`).toContain(path);
    }
  });

  it("links every marketing page from somewhere in the app", () => {
    /**
     * A page nothing links to collects no internal authority, however good it
     * is. That is how /blog came to be 63 dead ends, and it happened again
     * immediately: /prospect-research and /stop-emails-going-to-spam were
     * written because an AI-search audit found no vendor answering those two
     * questions, and then shipped with nothing pointing at them -- one link,
     * from each other. Being in the sitemap is not the same thing.
     *
     * App.tsx and entry-server are excluded from the scan on purpose: a path
     * appears in both for routing, which is not a link.
     */
    const ROUTING = new Set(["src/App.tsx", "src/entry-server.tsx"]);
    const files = globSync("src/**/*.{ts,tsx}")
      .filter((f) => !ROUTING.has(f.split(sep).join("/")) && !f.includes(".test."));
    const blob = files.map((f) => readFileSync(f, "utf8")).join("");

    const UNLINKED: Record<string, string> = {
      "/demo": "the footer opens it as a dialog rather than navigating, so there is no href to find",
      "/install": "redirects straight to the extension store",
      "/apollo-alternative": "a redirect stub kept for old bookmarks; links go straight to the Apollo guide it redirects to",
    };
    /**
     * A link can be built rather than written. The eight /alternatives pages
     * are rendered from the same COMPETITORS table that generates them, as
     * `/alternatives/${slug}`, so their literal paths appear nowhere and a
     * literal-only scan calls five of them orphans. A family whose template
     * prefix is in the source counts as linked.
     */
    const linked = (r: string) => {
      if (blob.includes(`"${r}"`) || blob.includes(`'${r}'`)) return true;
      const family = r.slice(0, r.lastIndexOf("/") + 1);
      return family.length > 1 && blob.includes(`${family}$\{`);
    };
    const orphans = [...routed].filter((r) => r !== "/" && !(r in UNLINKED) && !linked(r));
    expect(
      orphans,
      `no page links to these, so nothing passes authority to them: ${orphans.join(", ")}. ` +
        "Link each from a relevant page (the footer's product group is where the siblings live), " +
        "or add it to UNLINKED above with the reason.",
    ).toEqual([]);
    for (const path of Object.keys(UNLINKED)) {
      expect(routed, `${path} is listed as unlinked but no longer routed`).toContain(path);
    }
  });

  it("never prerenders a path robots.txt tells crawlers to skip", () => {
    const disallowed = [...ROBOTS.matchAll(/^Disallow: (\S+)$/gm)].map((m) => m[1]);
    for (const path of prerendered) {
      for (const rule of disallowed) {
        const blocked = rule.endsWith("*") ? path.startsWith(rule.slice(0, -1)) : path === rule;
        expect(blocked, `${path} is prerendered but disallowed by "${rule}"`).toBe(false);
      }
    }
  });

  it("walks the list rather than hardcoding one page", () => {
    expect(SCRIPT).toContain("for (const route of prerenderablePaths)");
    expect(SCRIPT).not.toContain('render("/")');
  });

  it("leaves a page alone rather than replacing it with a stub", () => {
    // A page that renders almost nothing did not mount the way it does in the
    // browser. Overwriting real markup with that is worse than not trying.
    expect(SCRIPT).toContain("appHtml.length < 500");
    expect(SCRIPT).toContain("failures.push");
  });

  it("cannot break a deploy over a page that fails to prerender", () => {
    // A page that fails here ships exactly as `vite build` produced it, which
    // is what it shipped as before any of this. Losing a deploy is a worse
    // outcome than losing a prerender, so only the homepage — whose prerender
    // was already a build requirement — is allowed to fail the build.
    expect(SCRIPT).toContain('failures.some((f) => f.startsWith("/:"))');
  });

  it("does fail the build when a whole family of pages failed together", () => {
    // /alternatives/* is eight pages off one component through one route
    // pattern. If that pattern is wrong they do not fail one at a time, they
    // all fail at once — and the other fourteen still rendering would keep the
    // build green while eight empty pages shipped at the highest-intent query
    // the site has.
    expect(SCRIPT).toContain("const familyOf = (route) => route.split(\"/\")[1]");
    expect(SCRIPT).toContain("seen.total > 1 && seen.failed === seen.total");
  });

  it("does fail the build when every page but the homepage failed", () => {
    // Counted without the homepage on purpose: the homepage is guarded
    // separately, so a bare "nothing rendered" check could never fire. The
    // systemic case is a broken route map or output path, where the homepage
    // still renders and all thirteen others stop — which is exactly the state
    // this set out to fix, and a green build would hide it.
    expect(SCRIPT).toContain("const othersDone = done - 1;");
    expect(SCRIPT).toContain("others.length > 0 && othersDone === 0");
    const afterLoop = SCRIPT.slice(SCRIPT.indexOf("console.log(`[prerender] Prerendered"));
    // Homepage, all-others, and a dead family.
    expect(afterLoop.match(/process\.exit\(1\)/g) ?? []).toHaveLength(3);
  });

  it("keeps the crawler link index outside the hydration root", () => {
    // React clears #root on mount, so the internal links have to sit beside it
    // to survive for crawlers that do run the bundle.
    expect(SCRIPT).toContain('data-prerendered="true"');
    expect(SCRIPT).toContain('aria-label="Site index"');
  });

  it("prerenders nothing that depends on who is signed in", () => {
    // A prerendered page is one file served to everyone, so a page that reads a
    // session would bake one visitor's state into it.
    const imports = ENTRY.slice(0, ENTRY.indexOf("const PageLoader"));
    expect(imports).not.toMatch(/supabase/i);
    expect(imports).not.toMatch(/from "\.\/hooks\//);
  });
});

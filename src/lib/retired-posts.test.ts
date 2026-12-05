import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { RETIRED_POSTS, resolveRetiredHref, rewriteRetiredLinks } from "@/data/retired-posts";
import { blogDbSnapshot } from "@/data/blog-db-snapshot";
import { blogPosts } from "@/data/blog-posts";
import { publicBlogPosts } from "@/data/public-blog-posts";
import { searchGuides, APOLLO_GUIDE_PATH } from "@/data/search-guides";
import { COMPETITORS } from "@/data/competitors";

const liveBlogPaths = new Set(publicBlogPosts.map((post) => `/blog/${post.slug}`));
const livePaths = new Set([...liveBlogPaths, ...COMPETITORS.map((tool) => `/alternatives/${tool.slug}`)]);

describe("articles folded into one page per topic", () => {
  it("sends every retired article to a page that is live", () => {
    for (const [slug, target] of Object.entries(RETIRED_POSTS)) {
      expect(livePaths, `${slug} → ${target}`).toContain(target);
      expect(target, `${slug} must not redirect to itself`).not.toBe(`/blog/${slug}`);
    }
  });

  it("never chains one redirect into another", () => {
    for (const target of Object.values(RETIRED_POSTS)) {
      const slug = target.replace(/^\/blog\//, "");
      expect(RETIRED_POSTS[slug], `${target} is itself retired`).toBeUndefined();
    }
  });

  it("names only articles that existed, so a typo cannot hide a live one", () => {
    const known = new Set([...blogDbSnapshot, ...blogPosts, ...searchGuides].map((post) => post.slug));
    // The two seeded articles were deleted from source when retired; they were real URLs.
    for (const removed of ["icp-criteria-revenue-operations", "apollo-alternative-for-founders"]) known.add(removed);
    for (const slug of Object.keys(RETIRED_POSTS)) expect(known, slug).toContain(slug);
  });

  it("keeps retired articles out of everything that lists or links articles", () => {
    for (const post of publicBlogPosts) {
      expect(RETIRED_POSTS[post.slug], `${post.slug} is retired but still listed`).toBeUndefined();
      for (const [, href] of post.content.matchAll(/\]\(([^)\s]+)\)/g)) {
        const path = href.replace(/^https?:\/\/(?:www\.)?outreign\.io/, "").replace(/[?#].*$/, "").replace(/(.)\/$/, "$1");
        if (path.startsWith("/blog/")) {
          expect(RETIRED_POSTS[path.slice(6)], `${post.slug} links to retired ${path}`).toBeUndefined();
        }
        expect(path, `${post.slug} links to the /apollo-alternative redirect`).not.toBe("/apollo-alternative");
      }
    }
  });

  it("leaves no title in the published set carrying a stale 2024", () => {
    for (const post of publicBlogPosts) expect(post.title, post.slug).not.toMatch(/\b2024\b/);
  });

  it("rewrites links in either form and leaves everything else alone", () => {
    expect(resolveRetiredHref("/blog/apollo-alternative-for-founders")).toBe(APOLLO_GUIDE_PATH);
    expect(resolveRetiredHref("https://outreign.io/blog/icp-criteria-revenue-operations/#step-1")).toBe(
      "https://outreign.io/blog/b2b-icp-criteria-template",
    );
    expect(resolveRetiredHref("/apollo-alternative")).toBe(APOLLO_GUIDE_PATH);
    expect(resolveRetiredHref("/blog/b2b-icp-criteria-template")).toBe("/blog/b2b-icp-criteria-template");
    expect(resolveRetiredHref("https://example.com/blog/apollo-alternative-for-founders")).toBe(
      "https://example.com/blog/apollo-alternative-for-founders",
    );
    expect(rewriteRetiredLinks("See [the guide](/blog/5-best-salesloft-alternatives-for-startups-in-2024) now.")).toBe(
      "See [the guide](/alternatives/salesloft) now.",
    );
  });

  it("forwards an old URL in the app and in the static build", () => {
    const page = readFileSync("src/pages/BlogPost.tsx", "utf8");
    expect(page).toContain("retiredTarget(slug)");
    expect(page).toContain("resolveRetiredHref(rawHref)");
    const plugin = readFileSync("vite-plugin-seo-routes.ts", "utf8");
    expect(plugin).toContain("Object.entries(RETIRED_POSTS)");
    expect(plugin).toContain("!isRedirect(route.path)");
    expect(readFileSync("scripts/check-head.mjs", "utf8")).toContain("http-equiv");
  });
});

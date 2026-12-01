import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { BlogPostMeta } from "@/data/blog-index";
import { publicBlogPosts } from "@/data/public-blog-posts";
import { COMPETITORS } from "@/data/competitors";
import { TARGETS, comparisonLinks, pickLinks, type Target } from "./comparison-links";

const post = (over: Partial<BlogPostMeta>): BlogPostMeta => ({
  slug: "a-post",
  title: "A post",
  description: "",
  publishedAt: "2026-01-01",
  readingTime: "5 min read",
  category: "Outbound",
  keywords: [],
  ...over,
});

/**
 * The comparison pages were cited in 0 of 47 AI answers on 2026-12-01 while
 * rivals' own comparison pages were cited dozens of times, and nothing on the
 * site linked to them.
 */
describe("articles link to the comparison page for a tool they discuss", () => {
  it("links an article that names a rival", () => {
    expect(comparisonLinks(post({ slug: "apollo-alternatives-2026" }))).toEqual([
      { href: "/vs-apollo", label: "OutReign vs Apollo", tool: "Apollo" },
    ]);
    expect(comparisonLinks(post({ keywords: ["zoominfo pricing"] }))[0].href).toBe("/vs-zoominfo");
    expect(comparisonLinks(post({ title: "Moving off Lusha" }))[0].href).toBe("/vs-lusha");
  });

  it("gives an article that names nobody no box at all", () => {
    // A "compare us to Apollo" box on an article about subject lines is link
    // stuffing: spam to a reader, a discounted site-wide link to a crawler.
    expect(comparisonLinks(post({
      slug: "cold-email-subject-lines",
      title: "47 cold email subject lines that work",
      keywords: ["cold email subject lines", "open rates"],
    }))).toEqual([]);
    expect(comparisonLinks(undefined)).toEqual([]);
  });

  it("matches whole words, so a word boundary cannot fake a match", () => {
    // Squashing punctuation so "Snov.io" meets the slug "snov-io" also runs
    // words together, and then "clay" matches "...musi(c lay)ered...". Every
    // token has to match a whole word.
    expect(comparisonLinks(post({ title: "A music layer for focus", keywords: ["music layered"] }))).toEqual([]);
    expect(comparisonLinks(post({ keywords: ["headhunters for sales"] }))).toEqual([]);
    expect(comparisonLinks(post({ keywords: ["clayton christensen on disruption"] }))).toEqual([]);
    // ...and the real name still matches.
    expect(comparisonLinks(post({ keywords: ["clay alternatives"] }))[0].href).toBe("/alternatives/clay");
  });

  it("reads a dotted name the way an article writes it", () => {
    // The page is /alternatives/snov-io; prose says "Snov.io" or "Snov".
    expect(comparisonLinks(post({ title: "Snov.io vs the alternatives" }))[0].href).toBe("/alternatives/snov-io");
    expect(comparisonLinks(post({ keywords: ["snov pricing"] }))[0].href).toBe("/alternatives/snov-io");
  });

  it("gives a tool one link, from its head-to-head page, when it has both kinds", () => {
    // Nothing has both today -- the five /vs- rivals and the eight
    // COMPETITORS are disjoint -- so asserting this against the real table
    // proves nothing: both the ordering and the de-duplication are
    // unreachable. COMPETITORS is a data file that can gain "apollo" any
    // time, and this is the behaviour that must hold when it does.
    const overlapping: Target[] = [
      { tool: "Apollo", href: "/vs-apollo", tokens: ["apollo"] },
      { tool: "Apollo", href: "/alternatives/apollo", tokens: ["apollo"] },
    ];
    const links = pickLinks(overlapping, new Set(["apollo"]), 3);
    expect(links).toHaveLength(1);
    expect(links[0].href).toBe("/vs-apollo");
    // ...and reversing the table is what the order is there to prevent.
    expect(pickLinks([...overlapping].reverse(), new Set(["apollo"]), 3)[0].href)
      .toBe("/alternatives/apollo");
  });

  it("puts every head-to-head page ahead of every alternatives page", () => {
    const firstAlt = TARGETS.findIndex((t) => t.href.startsWith("/alternatives/"));
    const lastVs = TARGETS.map((t) => t.href.startsWith("/vs-")).lastIndexOf(true);
    expect(lastVs).toBeLessThan(firstAlt);
  });

  it("never repeats a tool or an href on a real article", () => {
    for (const p of publicBlogPosts) {
      const links = comparisonLinks(p);
      expect(new Set(links.map((l) => l.tool)).size, p.slug).toBe(links.length);
      expect(new Set(links.map((l) => l.href)).size, p.slug).toBe(links.length);
    }
  });

  it("caps the list", () => {
    const many = post({ keywords: ["apollo", "instantly", "lusha", "zoominfo", "clay"] });
    expect(comparisonLinks(many)).toHaveLength(3);
    expect(comparisonLinks(many, 2)).toHaveLength(2);
    expect(new Set(comparisonLinks(many).map((l) => l.tool)).size).toBe(3);
  });

  it("points only at pages that exist", () => {
    const real = new Set<string>([
      "/vs-apollo", "/vs-instantly", "/vs-lusha", "/vs-zoominfo", "/vs-rocketreach",
      ...COMPETITORS.map((c) => `/alternatives/${c.slug}`),
    ]);
    for (const p of publicBlogPosts) {
      for (const link of comparisonLinks(p)) {
        expect(real, `${p.slug} -> ${link.href}`).toContain(link.href);
      }
    }
  });

  it("actually fires on the real articles", () => {
    const linked = publicBlogPosts.filter((p) => comparisonLinks(p).length > 0);
    // Narrow on purpose: a handful of genuinely-about-a-rival articles, not
    // a box on all sixty-nine.
    expect(linked.length).toBeGreaterThanOrEqual(8);
    expect(linked.length).toBeLessThan(publicBlogPosts.length / 2);
    const bySlug = (s: string) => comparisonLinks(publicBlogPosts.find((p) => p.slug === s)!).map((l) => l.href);
    expect(bySlug("7-best-apollo-io-alternatives-for-2026-outbound-tools-ranked")).toContain("/vs-apollo");
    expect(bySlug("lemlist-vs-instantly-vs-smartlead-2026-comparison")).toEqual(
      expect.arrayContaining(["/vs-instantly", "/alternatives/lemlist", "/alternatives/smartlead"]),
    );
  });

  it("is rendered on the article page", () => {
    const PAGE = readFileSync("src/pages/BlogPost.tsx", "utf8");
    expect(PAGE).toContain("comparisonLinks(post ?? undefined)");
    expect(PAGE).toContain("comparisons.length > 0 &&");
    expect(PAGE).toContain("{item.label}");
  });
});

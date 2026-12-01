import { COMPETITORS } from "@/data/competitors";
import type { BlogPostMeta } from "@/data/blog-index";

/**
 * Links from an article to the comparison page for a tool it talks about.
 *
 * The AI-search audit on 2026-12-01 found the comparison pages cited zero
 * times in 47 answers, while rivals' own comparison pages were cited dozens
 * of times -- apollo.io 24, clay.com 14. OutReign has thirteen such pages and
 * nothing pointed at them: the blog, the only part of the site that ranks for
 * anything, linked article to article and never sideways, so the pages with
 * buyer intent sat at the edge of the site with no internal authority
 * reaching them.
 *
 * The rule is deliberately narrow. A link is offered only where the article
 * actually discusses that tool, because a "compare us to Apollo" box on an
 * article about subject lines is link stuffing: it reads as spam to a person
 * and is discounted as a site-wide link by a crawler. An article that names
 * nobody gets no box and relies on `relatedPosts` for its way out.
 */
export interface ComparisonLink {
  href: string;
  label: string;
  /** The tool's name, for the box's copy. */
  tool: string;
}

export interface Target {
  tool: string;
  href: string;
  /** Lower-case words to look for, matched whole. */
  tokens: string[];
}

/**
 * The five head-to-head pages are separate React pages; the rest are
 * generated `/alternatives/{slug}` pages from `COMPETITORS`.
 */
const HEAD_TO_HEAD: Target[] = [
  { tool: "Apollo", href: "/vs-apollo", tokens: ["apollo", "apolloio"] },
  { tool: "Instantly", href: "/vs-instantly", tokens: ["instantly", "instantlyai"] },
  { tool: "Lusha", href: "/vs-lusha", tokens: ["lusha"] },
  { tool: "ZoomInfo", href: "/vs-zoominfo", tokens: ["zoominfo"] },
  { tool: "RocketReach", href: "/vs-rocketreach", tokens: ["rocketreach"] },
];

/**
 * Matched as whole words, never as substrings.
 *
 * Two different characters look like punctuation and are not the same thing.
 * The dot in "Snov.io" and the apostrophe in "Hunter's" sit inside one word,
 * so they are removed and the word closes up. A hyphen, underscore or slash
 * separates words -- above all in a slug, which is nothing but words and
 * hyphens -- so they split. Removing hyphens too, as this first did, turns
 * "apollo-alternatives-2026" into the single word "apolloalternatives2026"
 * and the token "apollo" stops matching the very slugs it exists for; it also
 * lets "clay" match "...musi(c lay)ered...". Hence the two classes.
 */
const words = (text: string): Set<string> =>
  new Set(
    text
      .toLowerCase()
      .replace(/['.]+/g, "")
      .split(/[^a-z0-9]+/)
      .filter(Boolean),
  );

/** "snov-io" -> "snovio", and "Snov.io" in prose normalises to the same word. */
const slugToken = (slug: string): string => slug.toLowerCase().replace(/[^a-z0-9]+/g, "");

const ALTERNATIVES: Target[] = COMPETITORS.map((c) => {
  const tokens = new Set([slugToken(c.slug), slugToken(c.name)]);
  // "Snov.io" is also written plainly as "Snov". The first segment of a
  // multi-part slug is a real alias; a single-word slug adds nothing.
  const head = c.slug.split("-")[0].toLowerCase();
  if (head && head !== slugToken(c.slug)) tokens.add(head);
  return { tool: c.name, href: `/alternatives/${c.slug}`, tokens: [...tokens] };
});

/**
 * Head-to-head pages first, so that a tool with both kinds of page gets the
 * fuller one -- the page built to answer "which should I use".
 *
 * No tool has both today: the five `/vs-` rivals and the eight `COMPETITORS`
 * are disjoint sets. `COMPETITORS` is a data file that can gain an entry at
 * any time, though, and the day it gains "apollo" an article naming Apollo
 * would otherwise be handed two links to the same comparison. The order and
 * the de-duplication below are what stop that, and `pickLinks` is exported so
 * a test can prove they work on an overlapping list rather than assert
 * against data where neither can fire.
 */
export const TARGETS: Target[] = [...HEAD_TO_HEAD, ...ALTERNATIVES];

/** Exported for the test; `comparisonLinks` is the entry point. */
export function pickLinks(targets: Target[], haystack: Set<string>, limit: number): ComparisonLink[] {
  const seen = new Set<string>();
  const out: ComparisonLink[] = [];
  for (const target of targets) {
    if (!target.tokens.some((t) => haystack.has(t))) continue;
    if (seen.has(target.tool)) continue;
    seen.add(target.tool);
    out.push({ href: target.href, label: `OutReign vs ${target.tool}`, tool: target.tool });
    if (out.length === limit) break;
  }
  return out;
}

export function comparisonLinks(post: BlogPostMeta | undefined, limit = 3): ComparisonLink[] {
  if (!post) return [];
  // The slug, title and keywords are where a tool's name is written plainly.
  // The description is prose and can name a tool in passing, which is not the
  // same as the article being about it.
  return pickLinks(TARGETS, words([post.slug, post.title, ...post.keywords].join(" ")), limit);
}

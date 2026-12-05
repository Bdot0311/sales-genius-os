import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { seoRoutesPlugin } from "../../vite-plugin-seo-routes";
import { clampTitle, formatPageTitle, SEARCH_TITLE_MAX } from "@/lib/seo-utils";

/**
 * Bing Webmaster Tools' Site Scan flags a <title> over 70 characters and a
 * meta description over 160. Checked against those limits in December 2026,
 * outreign.io had 20 article titles and 6 marketing descriptions over them,
 * mostly because " | OutReign" was added to every article title whatever its
 * length.
 */
const DESCRIPTION_MAX = 160;
const DESCRIPTION_MIN = 25;

/** Every page the build emits, rendered by the plugin as the build would. */
const pages = (() => {
  const emitted: Record<string, string> = {};
  const bundle: Record<string, { type: string; source: string }> = {
    "index.html": { type: "asset", source: readFileSync("index.html", "utf8") },
  };
  const plugin = seoRoutesPlugin() as unknown as {
    generateBundle: (this: unknown, options: unknown, bundle: unknown) => void;
  };
  plugin.generateBundle.call(
    {
      warn: () => {},
      info: () => {},
      emitFile: (file: { fileName: string; source: string }) => {
        emitted[file.fileName] = file.source;
      },
    },
    {},
    bundle,
  );
  emitted["index.html"] = bundle["index.html"].source;
  return Object.entries(emitted)
    .filter(([name, html]) => name.endsWith("index.html") && !html.includes('http-equiv="refresh"'))
    .map(([name, html]) => {
      const unescape = (v: string) =>
        v.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
      return {
        name,
        title: unescape(html.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? ""),
        description: unescape(html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? ""),
      };
    });
})();

describe("search title and description lengths", () => {
  it("renders every route", () => {
    expect(pages.length).toBeGreaterThan(50);
  });

  it.each(pages)("$name title fits in 70 characters", ({ title }) => {
    expect(title.length).toBeGreaterThan(0);
    expect(title.length).toBeLessThanOrEqual(SEARCH_TITLE_MAX);
  });

  it.each(pages)("$name description is 25 to 160 characters", ({ description }) => {
    expect(description.length).toBeGreaterThanOrEqual(DESCRIPTION_MIN);
    expect(description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
  });
});

describe("formatPageTitle", () => {
  it("adds the brand when it fits", () => {
    expect(formatPageTitle("Pricing")).toBe("Pricing | OutReign");
  });

  it("keeps a long title's own words instead of the brand", () => {
    const title = "How to Find Decision Makers on LinkedIn Without Sales Navigator";
    expect(formatPageTitle(title)).toBe(title);
  });

  it("shortens a title that is too long on its own without leaving a dangling word", () => {
    const out = clampTitle(
      "B2B Email Verification: The Complete Guide to Clean Contact Data and Higher Deliverability",
    );
    expect(out).toBe("B2B Email Verification: The Complete Guide to Clean Contact Data");
    expect(clampTitle("What Is ICP Scoring in Sales? (And Why It Replaces Manual Qualification)")).toBe(
      "What Is ICP Scoring in Sales?",
    );
  });
});

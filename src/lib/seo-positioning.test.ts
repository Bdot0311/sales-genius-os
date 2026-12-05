import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { OUTREIGN_DESCRIPTION } from "@/lib/seo-utils";

/**
 * One description of OutReign everywhere a search engine or AI agent reads it.
 * The four files that cannot import the constant carry the sentence verbatim.
 */
describe("how OutReign describes itself", () => {
  it("uses the same sentence in every machine-read surface", () => {
    for (const file of [
      "index.html",
      "public/llms.txt",
      "public/llms-full.txt",
      "supabase/functions/llms-txt/index.ts",
    ]) {
      expect(readFileSync(file, "utf8"), file).toContain(OUTREIGN_DESCRIPTION);
    }
  });

  it("puts the terms buyers search in the homepage title, the same in every copy", () => {
    const title = "AI SDR & Cold Email Software for Small B2B Teams | OutReign";
    expect(title.length).toBeLessThanOrEqual(60);
    expect(readFileSync("src/pages/Index.tsx", "utf8")).toContain(`title="${title}"`);
    expect(readFileSync("vite-plugin-seo-routes.ts", "utf8")).toContain(`title: "${title}"`);
    expect(readFileSync("index.html", "utf8")).toContain(`<title>${title.replace("&", "&amp;")}</title>`);
  });

  it("keeps the old slogan out of the search title", () => {
    for (const file of ["index.html", "src/pages/Index.tsx", "vite-plugin-seo-routes.ts"]) {
      expect(readFileSync(file, "utf8"), file).not.toContain("Outbound Superpowers for Lean Sales Teams");
    }
  });
});

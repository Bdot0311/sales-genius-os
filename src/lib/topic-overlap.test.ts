import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { duplicateOf, topicWords } from "../../supabase/functions/_shared/topic-overlap";

const TITLES = [
  "How to Build a B2B ICP: Criteria, Template and Scoring",
  "Email Deliverability for Cold Outreach: SPF, DKIM, DMARC in 2026",
  "47 Cold Email Subject Lines That Work: Data-Backed Examples",
  "Best Cold Email Software for Founders in 2026: A Full Guide",
  "salesloft alternative",
];

describe("the blog generator's near-duplicate check", () => {
  it("catches the topics that produced the duplicate articles", () => {
    expect(duplicateOf("how to build an ICP from scratch", TITLES)).toBe(TITLES[0]);
    expect(duplicateOf("SPF DKIM DMARC setup for cold email", TITLES)).toBe(TITLES[1]);
    expect(duplicateOf("best Salesloft alternatives for startups 2024", TITLES)).toBe("salesloft alternative");
    expect(duplicateOf("cold email subject lines", TITLES)).toBe(TITLES[2]);
  });

  it("lets a new subject through even when it shares a word or two", () => {
    expect(duplicateOf("cold email for recruiting agencies", TITLES)).toBeNull();
    expect(duplicateOf("how to write a LinkedIn connection note", TITLES)).toBeNull();
    expect(duplicateOf("email", TITLES)).toBeNull();
  });

  it("ignores years, numbers and filler words", () => {
    expect([...topicWords("The 7 Best Apollo Alternatives in 2026")]).toEqual(["apollo", "alternative"]);
  });

  it("is used before a post is written and before topics are queued", () => {
    const generator = readFileSync("supabase/functions/generate-blog-post/index.ts", "utf8");
    expect(generator).toContain("duplicateOf(String(candidate.target_keyword), covered)");
    const refill = readFileSync("supabase/functions/refill-blog-topics/index.ts", "utf8");
    expect(refill).toContain('from("blog_posts").select("title")');
    expect(refill).toContain("duplicateOf(r.target_keyword");
  });

  it("publishes once a week", () => {
    const migration = readFileSync("supabase/migrations/20261205090000_slow_blog_generator_weekly.sql", "utf8");
    expect(migration).toContain("schedule := '5 9 * * 2'");
    expect(migration).toContain("active := false");
  });
});

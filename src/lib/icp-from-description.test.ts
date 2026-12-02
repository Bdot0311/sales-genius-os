import { describe, expect, it } from "vitest";
import {
  draftIsEmpty,
  headcountRange,
  icpFromDescription,
  snapToOptions,
  summariseDraft,
} from "./icp-from-description";

const SENIORITY = ["Manager", "Director", "VP", "C-Level", "Founder / Owner"];
const INDUSTRIES = ["SaaS", "Fintech", "Healthcare", "E-commerce"];
const GEOS = ["US", "UK", "DACH", "Global"];

/**
 * Twelve multi-selects are a fine way to adjust an ICP and a poor way to state
 * one. A user reported leaving every filter empty and writing the ICP in
 * Notes instead, which reads as reasonable and searches for nothing: notes is
 * not one of the eight columns fetch-external-leads selects.
 */
describe("the headcount a set of buckets covers", () => {
  it("reads one bucket", () => {
    expect(headcountRange(["11-50"])).toEqual({ min: 11, max: 50 });
  });

  it("spans every bucket, not just the first", () => {
    // "startups and mid-market" means both. Taking the first would quietly
    // drop half of what was asked for.
    expect(headcountRange(["11-50", "201-500"])).toEqual({ min: 11, max: 500 });
  });

  it("leaves the ceiling open for a top-ended bucket", () => {
    // Inventing a maximum would put a limit in the profile nobody stated.
    expect(headcountRange(["1000+"])).toEqual({ min: 1000 });
    expect(headcountRange(["51-200", "1000+"])).toEqual({ min: 51 });
  });

  it("returns nothing it cannot read", () => {
    expect(headcountRange([])).toEqual({});
    expect(headcountRange(undefined)).toEqual({});
    expect(headcountRange(["enormous"])).toEqual({});
  });

  it("accepts the loose phrasings the parser passes through", () => {
    // normalizeCompanySizeBucket already handles these; this is the contract
    // between the two, so it fails here rather than in the editor.
    expect(headcountRange(["2-10"])).toEqual({ min: 2, max: 10 });
  });
});

describe("snapping to what the editor can show", () => {
  it("matches regardless of case and punctuation", () => {
    // A correctly-read value outside the option list renders as nothing
    // selected, which looks like the parse failed.
    expect(snapToOptions(["c level", "vp"], SENIORITY)).toEqual(["C-Level", "VP"]);
    expect(snapToOptions(["founder/owner"], SENIORITY)).toEqual(["Founder / Owner"]);
  });

  it("keeps a value with no match rather than dropping it", () => {
    // The user asked for it. Showing an unhighlighted value beats losing it.
    expect(snapToOptions(["Creator"], SENIORITY)).toEqual(["Creator"]);
  });

  it("drops blanks and duplicates", () => {
    expect(snapToOptions(["VP", " VP ", "", "  "], SENIORITY)).toEqual(["VP"]);
    expect(snapToOptions([], SENIORITY)).toBeUndefined();
    expect(snapToOptions(undefined, SENIORITY)).toBeUndefined();
  });
});

describe("the draft a sentence produces", () => {
  const parsed = {
    jobTitles: ["Head of Growth"],
    seniorities: ["vp"],
    industries: ["saas"],
    companySizes: ["11-50"],
    locations: ["us"],
    keywords: ["outbound"],
    excludeTitles: ["Intern"],
    excludeIndustries: ["Healthcare"],
    excludeKeywords: ["recruiting"],
  };

  it("fills the fields the provider actually reads", () => {
    const d = icpFromDescription(parsed, "VPs of growth at small SaaS in the US", {
      seniorities: SENIORITY, industries: INDUSTRIES, geographies: GEOS,
    });
    expect(d.target_titles).toEqual(["Head of Growth"]);
    expect(d.seniority_levels).toEqual(["VP"]);
    expect(d.industries).toEqual(["SaaS"]);
    expect(d.geographies).toEqual(["US"]);
    expect(d.company_size_min).toBe(11);
    expect(d.company_size_max).toBe(50);
    expect(d.exclude_titles).toEqual(["Intern"]);
  });

  it("keeps the sentence as well, because copy and scoring read it", () => {
    const d = icpFromDescription(parsed, "  VPs of growth at small SaaS  ", {});
    expect(d.notes).toBe("VPs of growth at small SaaS");
  });

  it("omits what the sentence did not say instead of writing blanks", () => {
    // An empty array saved over an existing value is data loss disguised as a
    // parse result.
    const d = icpFromDescription({ jobTitles: ["Founder"] }, "founders", {});
    expect(d).not.toHaveProperty("industries");
    expect(d).not.toHaveProperty("company_size_min");
    expect(d).not.toHaveProperty("exclude_titles");
  });

  it("counts a draft with only prose as empty", () => {
    // This is the exact trap being fixed: a description that produced no
    // filters would save, look right, and search for nothing.
    const onlyNotes = icpFromDescription({}, "people who make YouTube videos", {});
    expect(onlyNotes.notes).toBeTruthy();
    expect(draftIsEmpty(onlyNotes)).toBe(true);
    expect(draftIsEmpty(icpFromDescription({ jobTitles: ["CTO"] }, "ctos", {}))).toBe(false);
  });
});

describe("showing what was understood before anything is saved", () => {
  it("lists only what was filled", () => {
    const rows = summariseDraft(icpFromDescription({ jobTitles: ["CTO"] }, "ctos", {}));
    expect(rows).toEqual([{ label: "Titles", values: "CTO" }]);
  });

  it("writes an open-ended headcount as a floor", () => {
    const rows = summariseDraft(icpFromDescription({ companySizes: ["1000+"] }, "big", {}));
    expect(rows).toEqual([{ label: "Headcount", values: "1000+" }]);
  });

  it("says nothing at all for a sentence it could not read", () => {
    expect(summariseDraft(icpFromDescription({}, "hmm", {}))).toEqual([]);
  });
});

import { readFileSync } from "node:fs";

const PAGE = readFileSync("src/pages/ICP.tsx", "utf8");
const SOURCING = readFileSync("supabase/functions/fetch-external-leads/index.ts", "utf8");

/**
 * The trap this feature exists to close, asserted against the code that sets
 * it: lead sourcing selects eight columns from icp_profiles and `notes` is
 * not one of them.
 */
describe("a description alone cannot drive sourcing", () => {
  it("sourcing still reads only the structured columns", () => {
    const select = SOURCING.slice(SOURCING.indexOf("from('icp_profiles')"));
    const columns = select.slice(select.indexOf(".select('") + 9, select.indexOf("')", select.indexOf(".select('")));
    expect(columns).toContain("industries");
    expect(columns).toContain("target_titles");
    expect(columns).toContain("company_size_min");
    expect(
      columns,
      "if notes ever reaches sourcing, the warning in DescribeIcp is wrong and must change",
    ).not.toContain("notes");
  });

  it("the editor warns instead of saving prose that searches for nothing", () => {
    expect(PAGE).toContain("draftIsEmpty");
    expect(PAGE).toMatch(/has nothing to search/);
  });
});

describe("the describe panel is wired to the fields, not to notes", () => {
  it("uses the mapper rather than writing the sentence straight in", () => {
    expect(PAGE).toContain("icpFromDescription");
    expect(PAGE).toContain("parse-lead-query");
  });

  it("shows what was understood before anything is applied", () => {
    // A model silently rewriting a saved ICP is the failure mode here.
    expect(PAGE).toContain("summariseDraft");
    expect(PAGE).toContain("What it understood");
  });

  it("snaps to the lists the editor can actually render", () => {
    expect(PAGE).toContain("seniorities: SENIORITY");
    expect(PAGE).toContain("industries: INDUSTRY_OPTIONS");
    expect(PAGE).toContain("geographies: GEO_OPTIONS");
  });
});

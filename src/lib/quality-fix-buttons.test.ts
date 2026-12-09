import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { applyEmailQualityFix } from "./email-quality-fixes";
import { auditEmail } from "../../supabase/functions/_shared/email-audit";

/*
 * Dec 8: on a short reply draft, "Fix this" on Banned Phrases ("quick call")
 * and on Length (36 words) both ended in "The rewrite was empty". The fixer
 * knew eleven of the banned phrases, so the rest went to the email writer,
 * which refused with { error } at status 200, and the page read only
 * data.email.
 */
const reply = "Hi Edmond,\n\nGreat to hear phone is working well for you. Since you're scaling the SDR team, would it make sense to hop on a quick call to explore how we might support your growth targets?\n\nBrandon";

describe("Fix this on banned phrases", () => {
  it("removes every banned phrase locally, without the email writer", () => {
    const fixed = applyEmailQualityFix(reply, "Banned Phrases");
    expect(fixed).not.toMatch(/quick call/i);
    expect(fixed).toContain("hop on a call");
    const banned = auditEmail({ subject: "Re: Atlia's founding SDR", body: fixed, position: 1 }).filter((f) => f.rule === "banned_phrase");
    expect(banned).toHaveLength(0);
  });

  it("drops a closer that is banned outright", () => {
    expect(applyEmailQualityFix("Are you hiring? Let me know if you have any questions.\n\nBrandon", "Banned Phrases"))
      .not.toMatch(/let me know/i);
  });
});

describe("what the fix buttons say when they fail", () => {
  it("the quality fix shows generate-email's own refusal", () => {
    const src = readFileSync("src/pages/Outreach.tsx", "utf8");
    expect(src).toMatch(/typeof data\?\.error === "string" && data\.error\.trim\(\)/);
  });

  it("the rubric apply shows the function's reason and catches a thrown invoke", () => {
    const src = readFileSync("src/components/outreach/EmailRubricPanel.tsx", "utf8");
    expect(src).toContain('edgeErrorMessage(error, "couldn\'t apply that suggestion")');
    expect(src).toMatch(/\} catch \(err\) \{\n\s+toast\.error/);
  });

  it("a Length row that only says the email is short offers no Fix this", () => {
    const src = readFileSync("src/components/outreach/EmailQualityChecker.tsx", "utf8");
    expect(src).toContain("!onlyUnderLength(check)");
  });
});

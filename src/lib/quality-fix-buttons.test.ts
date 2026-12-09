import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { applyEmailQualityFix } from "./email-quality-fixes";
import { auditEmail } from "../../supabase/functions/_shared/email-audit";
import { scoreEmailQuality } from "@/components/outreach/EmailQualityChecker";

/*
 * Dec 8: on a short reply draft, "Fix this" on Banned Phrases ("quick call")
 * and on Length (36 words) both ended in "The rewrite was empty". The fixer
 * knew eleven of the banned phrases, so the rest went to the email writer,
 * which refused with { error } at status 200, and the page read only
 * data.email.
 */
const reply = "Hi Edmond,\n\nGreat to hear phone is working well for you. Since you're scaling the SDR team, would it make sense to hop on a quick call to explore how we might support your growth targets?\n\nBrandon";

const bannedFindings = (body: string) =>
  auditEmail({ subject: "Re: Atlia's founding SDR", body, position: 1 }).filter((f) => f.rule === "banned_phrase");

const bannedScore = (body: string) =>
  scoreEmailQuality("Re: Atlia's founding SDR", body, true).checks.find((c) => c.label === "Banned Phrases")!.score;

describe("Fix this on banned phrases", () => {
  it("removes every banned phrase locally, without the email writer", () => {
    const fixed = applyEmailQualityFix(reply, "Banned Phrases");
    expect(fixed).not.toMatch(/quick call/i);
    expect(fixed).toContain("hop on a call");
    expect(bannedFindings(fixed)).toHaveLength(0);
  });

  it("drops a closer that is its own sentence", () => {
    expect(applyEmailQualityFix("Are you hiring? Let me know if you have any questions.\n\nBrandon", "Banned Phrases"))
      .toBe("Are you hiring?\n\nBrandon");
  });

  it("swaps quick call and touching base, and the audit comes back clean", () => {
    const call = applyEmailQualityFix("Hop on a quick call tomorrow.", "Banned Phrases");
    expect(call).toBe("Hop on a call tomorrow.");
    expect(bannedFindings(call)).toHaveLength(0);

    const base = applyEmailQualityFix("Touching base on the pilot.", "Banned Phrases");
    expect(base).toBe("Following up on the pilot.");
    expect(bannedFindings(base)).toHaveLength(0);

    const checking = applyEmailQualityFix("Just checking in.", "Banned Phrases");
    expect(checking).toBe("Following up.");
    expect(bannedFindings(checking)).toHaveLength(0);
  });

  it("removes a standalone pleasantry or closer and recapitalizes the next sentence", () => {
    const pleasantry = applyEmailQualityFix(
      "I hope this finds you well. the pilot is still open.",
      "Banned Phrases",
    );
    expect(pleasantry).toBe("The pilot is still open.");
    expect(bannedFindings(pleasantry)).toHaveLength(0);

    const paragraph = applyEmailQualityFix(
      "Hi Edmond,\n\nI hope this finds you well.\n\nThe pilot is still open.\n\nBrandon",
      "Banned Phrases",
    );
    expect(paragraph).toBe("Hi Edmond,\n\nThe pilot is still open.\n\nBrandon");
    expect(bannedFindings(paragraph)).toHaveLength(0);

    const closer = applyEmailQualityFix(
      "Looking forward to hearing from you.\n\nThe pilot is still open.",
      "Banned Phrases",
    );
    expect(closer).toBe("The pilot is still open.");
    expect(bannedFindings(closer)).toHaveLength(0);

    const filler = applyEmailQualityFix("Bumping this. The pilot is still open.", "Banned Phrases");
    expect(filler).toBe("The pilot is still open.");
    expect(bannedFindings(filler)).toHaveLength(0);

    const both = applyEmailQualityFix(
      "I hope this finds you well. Let me know if you have any questions. The pilot is still open.",
      "Banned Phrases",
    );
    expect(both).toBe("The pilot is still open.");
    expect(bannedFindings(both)).toHaveLength(0);

    const commaClause = applyEmailQualityFix(
      "I hope this finds you well, the pilot is the issue.",
      "Banned Phrases",
    );
    expect(commaClause).toBe("The pilot is the issue.");
    expect(bannedFindings(commaClause)).toHaveLength(0);

    const thenSwap = applyEmailQualityFix(
      "I hope this finds you well. quick call tomorrow.",
      "Banned Phrases",
    );
    expect(thenSwap).toBe("Call tomorrow.");
    expect(bannedFindings(thenSwap)).toHaveLength(0);
  });
});

/*
 * Dec 9: every banned phrase without a swap was deleted wherever it sat, and
 * the tidy then ran on the whole draft. A local fix that raised the Banned
 * Phrases score was saved without the email writer, so the broken sentence
 * was the draft. Mid-sentence phrases have to stay so that score does not move.
 */
describe("banned-phrase fixes that would save broken copy", () => {
  const unchanged = [
    "We build solutions that cut SDR ramp time by half.",
    "Most teams like yours maximize reply rates by testing subject lines.",
    "Is this worth exploring next week?",
    "Any update on the pilot?",
    "I noticed you're hiring three SDRs.",
    "I help companies grow pipeline without a bigger team.",
    "We drive growth by hiring three SDRs.",
    "Companies like yours are opening a second office.",
    "I hope this finds you well today.",
    "I hope this finds you well, but the timing is off.",
    "See the docs... then reply.",
    "Intro stays.\n    See the docs... then reply.\n\tNext line stays.",
  ];

  it("leaves mid-sentence phrases and unrelated text byte-identical", () => {
    for (const text of unchanged) {
      expect(applyEmailQualityFix(text, "Banned Phrases"), text).toBe(text);
    }
  });

  it("does not raise the banned-phrase score when the phrase is still there", () => {
    for (const text of unchanged.slice(0, 8)) {
      const fixed = applyEmailQualityFix(text, "Banned Phrases");
      expect(bannedScore(fixed), text).toBe(bannedScore(text));
      expect(bannedScore(fixed), text).toBeLessThan(100);
    }
  });

  it("keeps a safe swap and does not delete the unsafe phrase beside it", () => {
    const input = "Worth a quick call? Most teams like yours are hiring.";
    const fixed = applyEmailQualityFix(input, "Banned Phrases");
    expect(fixed).toBe("Worth a call? Most teams like yours are hiring.");
    expect(bannedScore(fixed)).toBe(bannedScore(input));
    expect(bannedScore(fixed)).toBeLessThan(100);
  });

  it("drops a safe pleasantry and leaves the mid-sentence phrase", () => {
    const input = "I hope this finds you well. We build solutions that cut SDR ramp time by half.";
    expect(applyEmailQualityFix(input, "Banned Phrases"))
      .toBe("We build solutions that cut SDR ramp time by half.");
  });

  it("does not tidy a line it did not edit", () => {
    const input = "See the docs... then reply.\n    Worth a quick call?\n";
    expect(applyEmailQualityFix(input, "Banned Phrases"))
      .toBe("See the docs... then reply.\n    Worth a call?\n");

    const beside = "    See the docs... then reply.\n\nI hope this finds you well.\n\nThe pilot is open.";
    expect(applyEmailQualityFix(beside, "Banned Phrases"))
      .toBe("    See the docs... then reply.\n\nThe pilot is open.");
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

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bodyViolations, type EvidenceDecision } from "../../supabase/functions/_shared/evidence-contract";
import { addedRewriteViolations } from "../../supabase/functions/_shared/rubric-rewrite";

/**
 * A rubric suggestion used to be refused whenever the draft already had a
 * sentence the evidence check flags. The fix compared the check's messages
 * before and after. That comparison is empty in two cases that still have
 * to be judged: no approved research, where both sides are the single
 * sentence "No approved research is stored for this company.", and a
 * whole-draft message ("exactly one ask", "longer than 130 words") that
 * the draft already produced. A line the rewrite adds is judged anyway.
 * A line it leaves untouched is not.
 */

const FACT = "Vendr helps companies buy and manage SaaS with negotiated pricing and a single renewal calendar.";
const COMPANY = "Vendr";
const VIOLATING = "Your procurement team spends 12 hours a week on renewals.";
const HARMLESS_BEFORE = "Thanks for the reply.";
const HARMLESS_AFTER = "Thanks for writing back.";
const GROUNDED = "Negotiated pricing on a single renewal calendar could be worth a conversation.";
const INVENTED = "I noticed Dana joined after the $12 million Series B.";
const NO_RESEARCH = "No approved research is stored for this company.";

function decision(spans: string[]): EvidenceDecision {
  return {
    status: spans.length ? "ready" : "absent",
    reason: "",
    evidenceId: "evidence",
    conflicts: [],
    facts: spans.map((span, index) => ({
      id: `fact-${index}`,
      snapshotId: "snapshot",
      span,
      sourceUrl: "https://vendr.example/pricing",
      retrievedAt: "2026-11-07T12:00:00.000Z",
      publishedAt: null,
      role: "prospect_page" as const,
      provider: "site" as const,
    })),
  };
}

function judge(
  beforeBody: string,
  afterBody: string,
  evidence: EvidenceDecision,
  subjects: { before?: string; after?: string } = {},
) {
  return addedRewriteViolations({
    beforeBody,
    beforeSubject: subjects.before ?? "pricing",
    afterBody,
    afterSubject: subjects.after ?? subjects.before ?? "pricing",
    decision: evidence,
    company: COMPANY,
  });
}

describe("a rubric rewrite is judged on the lines it adds", () => {
  it("refuses a claim invented where no research is stored", () => {
    const before = `${HARMLESS_BEFORE}\n\nWorth a look?`;
    const after = `${INVENTED}\n\nWorth a look?`;
    const absent = decision([]);
    // Both drafts produce only the sentinel, so a before/after set difference
    // is empty and the invented funding, name, and event used to be accepted.
    expect(bodyViolations(before, absent)).toEqual([NO_RESEARCH]);
    expect(bodyViolations(after, absent)).toEqual([NO_RESEARCH]);
    expect(judge(before, after, absent, { before: "your note", after: "your note" })).toContain(INVENTED);
  });

  it("refuses a new URL when no research is stored", () => {
    const before = HARMLESS_BEFORE;
    const after = "More here: https://example.com/note";
    expect(judge(before, after, decision([]), { before: "your note", after: "your note" })).toEqual([after]);
  });

  it("accepts a wording change when no research is stored, and leaves an existing claim alone", () => {
    const before = `${INVENTED}\n${HARMLESS_BEFORE}`;
    const after = `${INVENTED}\n${HARMLESS_AFTER}`;
    const absent = decision([]);
    expect(bodyViolations(before, absent)).toEqual([NO_RESEARCH]);
    expect(bodyViolations(after, absent)).toEqual([NO_RESEARCH]);
    expect(judge(before, after, absent, { before: "your note", after: "following up" })).toEqual([]);
  });

  it("refuses a subject that adds a claim when the body is unchanged", () => {
    const body = HARMLESS_BEFORE;
    expect(judge(body, body, decision([]), {
      before: "your note",
      after: "Your $12 million Series B",
    })).toEqual(["Your $12 million Series B"]);
  });

  it("accepts a grounded rewrite while an unchanged violating line stays", () => {
    const before = `${VIOLATING}\nOne thought on the calendar.\nOpen to a look?`;
    const after = `${VIOLATING}\n${GROUNDED}\nOpen to a look?`;
    const ready = decision([FACT]);
    expect(bodyViolations(after, ready, "", "pricing", COMPANY)).toContain(VIOLATING);
    expect(bodyViolations(after, ready, "", "pricing", COMPANY)).not.toContain(GROUNDED);
    expect(judge(before, after, ready)).toEqual([]);
  });

  it("refuses a new ungrounded line even when the draft already fails a whole-draft check", () => {
    // No ask, so "exactly one ask" is already true of the original. That
    // message is the same after the rewrite and must not hide the new line.
    const before = `${VIOLATING}\nOne thought on the calendar.`;
    const after = `${VIOLATING}\n${INVENTED}`;
    const ready = decision([FACT]);
    const beforeFindings = bodyViolations(before, ready, "", "pricing", COMPANY);
    const afterFindings = bodyViolations(after, ready, "", "pricing", COMPANY);
    expect(beforeFindings).toContain("The draft needs exactly one ask.");
    expect(afterFindings).toContain("The draft needs exactly one ask.");
    expect(judge(before, after, ready)).toEqual([INVENTED]);
  });
});

describe("apply-rubric-suggestion uses the line check", () => {
  const source = readFileSync("supabase/functions/apply-rubric-suggestion/index.ts", "utf8");

  it("refuses from the lines the rewrite adds, not from a set of whole-draft messages", () => {
    expect(source).toContain("addedRewriteViolations({");
    expect(source).not.toContain("!before.has");
  });
});

describe("a reply written as one paragraph", () => {
  const BEFORE =
    "Hi Edmond,\n\nGreat to hear phone is working well for you. Since you're scaling the SDR team, would it make sense to hop on a call to explore how we might support your growth targets?\n\nBrandon";
  const AFTER_ASK =
    "Hi Edmond,\n\nGreat to hear phone is working well for you. Since you're scaling the SDR team, is ramp time for new SDRs the main bottleneck right now?\n\nBrandon";

  it("judges only the sentence the suggestion rewrote, not the rest of the paragraph", () => {
    const found = addedRewriteViolations({
      beforeBody: BEFORE,
      beforeSubject: "Re: Atlia's founding SDR",
      afterBody: AFTER_ASK,
      afterSubject: "Re: Atlia's founding SDR",
      decision: decision([FACT]),
      company: "Atlia",
      senderName: "Brandon",
    });
    expect(found).not.toContain("Great to hear phone is working well for you.");
  });

  it("in a reply thread, still refuses a number the draft never had", () => {
    const found = addedRewriteViolations({
      beforeBody: BEFORE,
      beforeSubject: "",
      afterBody: BEFORE.replace("Great to hear phone is working well for you.", "Teams like yours book 40% more calls by phone."),
      afterSubject: "",
      decision: decision([]),
      company: "Atlia",
      senderName: "Brandon",
      isReply: true,
    });
    expect(found.length).toBe(1);
  });

  it("in a reply thread, accepts a plain rewording", () => {
    const found = addedRewriteViolations({
      beforeBody: BEFORE,
      beforeSubject: "",
      afterBody: AFTER_ASK,
      afterSubject: "",
      decision: decision([]),
      company: "Atlia",
      senderName: "Brandon",
      isReply: true,
    });
    expect(found).toEqual([]);
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  capitalizeSentences,
  decodeEntities,
  fixEmptyCloser,
  junkSnippet,
  polishGeneratedEmail,
} from "../../supabase/functions/_shared/email-text-hygiene";
import { followUpFallbackDraft, isFollowUpGoal } from "../../supabase/functions/_shared/followup-fallback";
import { FALLBACK_ASK, usableFallbackFact } from "../../supabase/functions/_shared/first-touch-fallback";
import { plainBodyToHtml } from "../../supabase/functions/_shared/followup-html";
import { followupCopyBlockers } from "../../supabase/functions/_shared/sequence-step-guards";

const GEN = readFileSync("supabase/functions/generate-email/index.ts", "utf8");

/*
 * Each case is a line from an auto follow-up sent on Dec 11.
 */

describe("1. follow-ups do not fall back to the first-touch quote", () => {
  it("knows which goals are follow-ups", () => {
    expect(isFollowUpGoal("4ps_followup")).toBe(true);
    expect(isFollowUpGoal("4ps_elusive_followup")).toBe(true);
    expect(isFollowUpGoal("introduction")).toBe(false);
  });

  it("the follow-up fallback refers back and quotes no page", () => {
    const d = followUpFallbackDraft({ firstName: "James", senderName: "Brandon Yakubov", company: "Freebuff", lastSubject: "Freebuff's founding BDR" });
    expect(d.subject).toBe("Re: Freebuff's founding BDR");
    expect(d.body).toMatch(/^Hi James,\n\n/);
    expect(d.body).not.toMatch(/Saw this on/);
    expect(d.body).not.toMatch(/"/);
    expect(d.body).toMatch(/\?/);
    expect(d.body.trim().endsWith("Brandon Yakubov")).toBe(true);
  });

  it("never reuses a line the last email used", () => {
    const a = followUpFallbackDraft({ firstName: "James", senderName: "Brandon", company: "Freebuff" });
    const b = followUpFallbackDraft({ firstName: "James", senderName: "Brandon", company: "Freebuff", lastBody: a.body });
    expect(b.body).not.toBe(a.body);
    expect(followupCopyBlockers({ body: b.body, priorBodies: [a.body], contactName: "James Grugett" })).toHaveLength(0);
  });

  it("generate-email routes every follow-up fallback to it", () => {
    expect(GEN).toContain("const isFollowUp = isFollowUpGoal(goal);");
    expect(GEN).toMatch(/policyRewrite = async[\s\S]{0,200}if \(isFollowUp\) return \{ status: "refused"/);
    expect(GEN).toMatch(/releaseSafeObservation = async[\s\S]{0,200}if \(isFollowUp\) return false;/);
    expect(GEN).toMatch(/releaseThinLead = \(\)[\s\S]{0,200}isFollowUp \? followUpFallbackDraft/);
    expect(GEN).toMatch(/const thin = isFollowUp\s*\?\s*followUpFallbackDraft/);
    expect(GEN).toContain('console.warn("[generate-email] using follow-up fallback")');
    expect(GEN).toContain('do not open with \\"Saw this on\\"');
  });
});

describe("2. junk snippets are never quoted", () => {
  const JUNK = [
    "Careers at Isomorph Skip to content Isomorph Product Security Use cases Pricing Company Get started Book a demo Careers Join the founding team building the foundation for AI-built software.",
    "Mintive was founded by Jiquan Ngiam (pictured above, far right) and Vijay Vasudevan (pictured above far left).",
    "The list at a glance 1 Freebuff: best free agent.",
    "Home About Pricing Blog Careers Contact",
  ];
  for (const text of JUNK) {
    it(`rejects: ${text.slice(0, 40)}...`, () => {
      expect(junkSnippet(text)).toBe(true);
      expect(usableFallbackFact(text)).toBe(false);
    });
  }
  const REAL = [
    "A Zyphe agent picks it up with your policy and review scope.",
    "Cascade Debt addresses these challenges by providing automation tools, debtor account management and payment tracking.",
    "$2.5M in seed funding went to building the first model for spoken replies.",
  ];
  for (const text of REAL) {
    it(`keeps: ${text.slice(0, 40)}...`, () => {
      expect(junkSnippet(text)).toBe(false);
    });
  }
  it("generate-email drops junk facts before the writer sees them", () => {
    expect(GEN).toMatch(/\.filter\(\(fact\) => !junkSnippet\(fact\.span\)\)/);
  });
});

describe("3. no empty 'Worth a look?' closer", () => {
  it("replaces it when nothing is offered", () => {
    const body = 'Hi James,\n\nSaw this on Freebuff\'s site: "Freebuff is the best free agent."\n\nWorth a look?\n\nBrandon';
    const out = fixEmptyCloser(body);
    expect(out).not.toMatch(/Worth a look/);
    expect(out).toMatch(/\?\n\nBrandon$/);
  });
  it("drops it when the email already asks a question", () => {
    const out = fixEmptyCloser("Hi Mike,\n\nHow are you sourcing accounts today?\n\nWorth a look?\n\nBrandon");
    expect(out).not.toMatch(/Worth a look/);
    expect(out).toContain("How are you sourcing accounts today?");
  });
  it("keeps it when something is offered", () => {
    const body = "Hi Mike,\n\nI recorded a short video of how this works for a debt platform.\n\nWorth a look?\n\nBrandon";
    expect(fixEmptyCloser(body)).toBe(body);
  });
  it("the first-touch fallback ask is no longer 'Worth a look?'", () => {
    expect(FALLBACK_ASK).not.toMatch(/worth a look/i);
    expect(GEN).not.toContain("\\n\\nWorth a look?\\n\\n${resolvedSenderName}");
  });
});

describe("4. sentences start with a capital letter", () => {
  it("after a quote on its own paragraph", () => {
    const out = capitalizeSentences('Saw this: "A unified cloud-based platform."\n\nwhen you\'re sourcing new accounts, how much is manual?');
    expect(out).toContain("\n\nWhen you're sourcing");
  });
  it("after a sentence in the same paragraph", () => {
    expect(capitalizeSentences('It ships today." how much is manual?')).toBe('It ships today." How much is manual?');
    expect(capitalizeSentences("That helps. how are you doing it?")).toBe("That helps. How are you doing it?");
  });
  it("leaves abbreviations, quotes and odd casing alone", () => {
    expect(capitalizeSentences("Tools, e.g. scrapers, help.")).toBe("Tools, e.g. scrapers, help.");
    expect(capitalizeSentences("Built on iPhone apps.")).toBe("Built on iPhone apps.");
  });
});

describe("5. HTML entities are decoded", () => {
  it("decodes named, numeric and double-escaped entities", () => {
    expect(decodeEntities("Sphere&rsquo;s customers")).toBe("Sphere’s customers");
    expect(decodeEntities("A &amp; B &#39;x&#39; &#x2014;")).toBe("A & B 'x' —");
    expect(decodeEntities("Sphere&amp;rsquo;s")).toBe("Sphere’s");
  });
  it("research facts are decoded before they are quoted", () => {
    expect(GEN).toMatch(/span: decodeEntities\(fact\.span\)/);
  });
  it("every released draft is polished", () => {
    expect(GEN).toContain("email = polishGeneratedEmail(email);");
    const polished = polishGeneratedEmail('Subject: Re: Sphere\n\nHi Nick,\n\nSaw this on a16z.com: "Sphere&rsquo;s customers stay compliant."\n\nhow much prep goes into it?\n\nBrandon');
    expect(polished).toContain("Sphere’s");
    expect(polished).toContain("\n\nHow much prep");
    expect(polished.startsWith("Subject: Re: Sphere\n\n")).toBe(true);
  });
});

describe("6. the name is not shown twice", () => {
  const SIG = '<table><tr><td><h2>Brandon Yakubov</h2><p><span>Founder and CEO</span></p></td></tr></table>';
  it("drops a bare name line the signature carries", () => {
    const html = plainBodyToHtml("Hi James,\n\nQuick question?\n\nBrandon Yakubov", SIG);
    expect(html.match(/Brandon Yakubov/g)?.length).toBe(1);
  });
  it("drops the name under a sign-off word and keeps the word", () => {
    const html = plainBodyToHtml("Hi James,\n\nQuick question?\n\nBest,\nBrandon Yakubov", SIG);
    expect(html.match(/Brandon Yakubov/g)?.length).toBe(1);
    expect(html).toContain("Best,");
  });
  it("keeps the name when there is no signature", () => {
    expect(plainBodyToHtml("Hi James,\n\nQuick question?\n\nBrandon Yakubov", null)).toContain("Brandon Yakubov");
  });
});

describe("PR 518's repeat check still holds", () => {
  it("still flags a follow-up that repeats the first touch", () => {
    const first = 'Hi Deniz,\n\nSaw this on Tamarind Bio\'s site: "Tamarind Bio Selected by Eli Lilly as Technology Partner for TuneLab2.0."\n\nHow are you currently handling outbound to enterprise accounts like Lilly?\n\nBrandon Yakubov';
    const blockers = followupCopyBlockers({ body: first, priorBodies: [first], contactName: "Deniz Kavi" });
    expect(blockers.join(" ")).toMatch(/repeats a sentence/);
  });
});

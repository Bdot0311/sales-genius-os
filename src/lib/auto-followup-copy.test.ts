import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { followupCopyBlockers } from "../../supabase/functions/_shared/sequence-step-guards";
import { plainBodyToHtml } from "../../supabase/functions/_shared/followup-html";

/** The first touch and the hand-written follow-up that came before the first automatic one. */
const FIRST_TOUCH = `Hi Deniz,

Saw this on Tamarind Bio's site: "Tamarind Bio Selected by Eli Lilly as Technology Partner for TuneLab2.0."

How are you currently handling outbound to enterprise accounts like Lilly?

Brandon Yakubov`;

const MANUAL_FOLLOWUP = `Hi Deniz,

Following up on my note from a couple of weeks ago. Since then I saw you're hiring Tamarind's first GTM person.

Brandon`;

/** What the automatic follow-up actually sent on Dec 9. */
const SENT_DEC_9 = `Hi there,

Saw this on Tamarind Bio's site: "Tamarind Bio Selected by Eli Lilly as Technology Partner for TuneLab2.0."

how are you currently finding which research teams to connect with about new platform integrations?

Brandon Yakubov`;

describe("followupCopyBlockers", () => {
  it("holds the Dec 9 follow-up: generic greeting and the first touch's opening line again", () => {
    const blockers = followupCopyBlockers({
      body: SENT_DEC_9,
      priorBodies: [MANUAL_FOLLOWUP, FIRST_TOUCH],
      contactName: "Deniz Kavi",
    });
    expect(blockers).toHaveLength(2);
    expect(blockers[0]).toMatch(/there/);
    expect(blockers[1]).toMatch(/repeats a sentence/);
  });

  it("checks every earlier email, not only the newest", () => {
    const blockers = followupCopyBlockers({
      body: SENT_DEC_9.replace("Hi there,", "Hi Deniz,"),
      priorBodies: [MANUAL_FOLLOWUP, FIRST_TOUCH],
      contactName: "Deniz Kavi",
    });
    expect(blockers).toHaveLength(1);
  });

  it("lets a real follow-up through, including a shared short sign-off and greeting", () => {
    const body = `Hi Deniz,

Circling back on the Lilly partnership note. Once the new GTM hire starts, who will own enterprise outbound at Tamarind?

Brandon Yakubov`;
    expect(followupCopyBlockers({ body, priorBodies: [MANUAL_FOLLOWUP, FIRST_TOUCH], contactName: "Deniz Kavi" })).toEqual([]);
  });

  it("does not object to 'Hi there' when the lead has no name on record", () => {
    expect(followupCopyBlockers({ body: "Hi there,\n\nA new question for you about next quarter?\n\nB", priorBodies: [], contactName: "" })).toEqual([]);
  });
});

describe("plainBodyToHtml", () => {
  const SIGNATURE = '<table><tr><td><h2>Brandon Yakubov</h2><p><span>Founder and CEO</span></p></td></tr></table>';

  it("keeps each paragraph and adds the signature once, without a second name line", () => {
    const html = plainBodyToHtml("Hi Deniz,\n\nFirst paragraph.\n\nA question?\n\nBrandon Yakubov", SIGNATURE);
    expect(html).toBe("<p>Hi Deniz,</p>\n<p>First paragraph.</p>\n<p>A question?</p>\n" + SIGNATURE);
  });

  it("keeps the name line when there is no signature", () => {
    const html = plainBodyToHtml("Hi Deniz,\n\nA question?\n\nBrandon", null);
    expect(html).toBe('<p>Hi Deniz,</p>\n<p>A question?</p>\n<p style="margin:0">Brandon</p>');
  });

  it("escapes text so it cannot become markup", () => {
    expect(plainBodyToHtml("Hi <b>Deniz</b> & co", null)).toContain("Hi &lt;b&gt;Deniz&lt;/b&gt; &amp; co");
  });
});

describe("wiring", () => {
  const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

  it("generate-email fills lead fields the caller left out from the owned row", () => {
    const src = read("supabase/functions/generate-email/index.ts");
    expect(src).toMatch(/select\('id, user_id, company_name, contact_name/);
    expect(src).toMatch(/if \(empty && stored != null\)/);
  });

  it("process-sequence-step checks a follow-up against earlier mail before queuing it", () => {
    expect(read("supabase/functions/process-sequence-step/index.ts")).toMatch(/followupCopyBlockers\(/);
  });

  it("process-scheduled-emails lays out plain-text rows and signs sequence touches", () => {
    const src = read("supabase/functions/process-scheduled-emails/index.ts");
    expect(src).toMatch(/plainBodyToHtml\(email\.body_text, signature\)/);
    expect(src).toMatch(/email\.sequence_id\s*\n?\s*\? await getSignatureHtml/);
  });

  it("the bounce alert needs 50 outreach sends, not 50 including warm-up", () => {
    const src = read("supabase/functions/deliverability-alerts-scan/index.ts");
    expect(src).toMatch(/ratesMeaningful && bounceRate > 2/);
    expect(src).toMatch(/volume - \(Number\(row\.warmup_volume\)/);
  });
});

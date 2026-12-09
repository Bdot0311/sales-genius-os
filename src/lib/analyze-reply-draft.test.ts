import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/*
 * email_drafts_user_lead_key is a partial unique index (WHERE lead_id IS NOT
 * NULL). An upsert with onConflict "user_id,lead_id" cannot match it, so every
 * answer analyze-reply drafted was dropped with a logged error. Not one reply
 * draft had ever been stored when this was found on Dec 8.
 */
describe("analyze-reply stores its drafted answer", () => {
  const src = readFileSync("supabase/functions/analyze-reply/index.ts", "utf8");

  it("does not upsert into email_drafts on the partial index", () => {
    expect(src).not.toMatch(/onConflict:\s*['"]user_id,lead_id['"]/);
  });

  it("updates the lead's existing draft or inserts a new one", () => {
    expect(src).toContain(".from('email_drafts')\n        .select('id')");
    expect(src).toMatch(/\.insert\(\{ \.\.\.draftRow, user_id: user\.id, lead_id: ownedLeadId \}\)/);
  });
});

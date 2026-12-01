import { describe, expect, it } from "vitest";
import { bodyViolations } from "../../supabase/functions/_shared/evidence-contract.ts";

const facts = [{ span: "Acme helps SaaS teams book demos through outbound campaigns.", sourceUrl: "https://acme.com", role: "prospect_page" }] as any;
const decision = { status: "ready", reason: "", evidenceId: "", facts, conflicts: [] } as any;
const sender = "We research every lead and draft personalized outbound emails so SaaS teams book more demos with less manual prospecting.";

describe("research as reference, not body text", () => {
  it("releases a qualifying-question email that quotes no research", () => {
    const body = "Hi Sam,\n\nDon't respond if your outbound demos are already booking steadily. But if they aren't, let me know and I can show you how we're doing it with researched, personalized emails.\n\nBrandon";
    expect(bodyViolations(body, decision, "Brandon", "Are your outbound demos booking steadily?", "Acme", "first_touch", sender)).toEqual([]);
  });
  it("still refuses a number the sender never stated", () => {
    const body = "Hi Sam,\n\nDon't respond if your churn is below 5%. But if it's above, let me know.\n\nBrandon";
    expect(bodyViolations(body, decision, "Brandon", "", "Acme", "first_touch", sender).length).toBeGreaterThan(0);
  });
  it("still requires approved research to exist", () => {
    const none = { ...decision, facts: [] };
    expect(bodyViolations("Hi Sam,\n\nLet me know.\n\nBrandon", none, "Brandon", "", "Acme", "first_touch", sender)).toEqual(["No approved research is stored for this company."]);
  });
});

describe("any first touch may use research as reference", () => {
  it("releases a draft whose question builds on a finding without quoting it", () => {
    const body = "Hi Sam,\n\nHow are your outbound campaigns booking demos for SaaS teams right now?\n\nBrandon";
    expect(bodyViolations(body, decision, "Brandon", "", "Acme", "first_touch", sender)).toEqual([]);
  });
  it("refuses a generic draft the research did not shape", () => {
    const body = "Hi Sam,\n\nAre you short on new projects?\n\nBrandon";
    expect(bodyViolations(body, decision, "Brandon", "", "Acme", "first_touch", sender).length).toBeGreaterThan(0);
  });
});

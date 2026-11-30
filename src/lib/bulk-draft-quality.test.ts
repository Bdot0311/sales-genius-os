import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { playbookConstraints } from "../../supabase/functions/_shared/cold-email-playbook";
import { messagesForDraft, workspaceFromRows } from "../../supabase/functions/_shared/draft-context";
import { draftLeads, toDraftSettings, type DraftLead } from "../../supabase/functions/_shared/draft-one";

/**
 * Twenty-plus leads, one prompt each.
 *
 * The batch that produced gibberish was not a weaker model. It was the same
 * writer called without the offer, the operator instructions or the playbook,
 * and a cut-off response saved as a finished draft. This runs that batch with
 * a mock model and checks both halves.
 */

const OFFER = "OFFER-TOKEN we verify buyer emails before anyone writes to them.";
const PLAYBOOK = "PLAYBOOK-TOKEN use the short-trigger shape and never pitch the product on the first touch.";
const ASK = "Draft every lead in the short-trigger shape. Do not mention a meeting.";

const GOOD = (company: string) =>
  `Subject: ${company} outbound\n\nHi Ada,\n\n${company} ships warehouse software for mid-market teams. One idea: verifying each buyer could shorten the first week.\n\nWorth a look?\n\nBlair`;

function leads(n: number): DraftLead[] {
  return Array.from({ length: n }, (_, i) => {
    const kind = i < 8 ? "Garbage" : i < 10 ? "Weak" : "Good";
    const company = `${kind} Co ${String(i).padStart(2, "0")} Northwind`;
    return {
      id: `lead-${i}`,
      company_name: company,
      contact_name: `Ada ${i}`,
      contact_email: `ada${i}@${kind.toLowerCase()}-${i}.test`,
    };
  });
}

function memoryAdmin() {
  const drafts: Array<Record<string, unknown>> = [];
  const chain = {
    delete() { return chain; },
    eq() { return chain; },
    insert(row: Record<string, unknown>) {
      drafts.push(row);
      return chain;
    },
    select() { return chain; },
    single() {
      return Promise.resolve({ data: { id: `draft-${drafts.length}` } });
    },
  };
  return { drafts, from: () => chain };
}

describe("playbook constraints do not ask for four emails at once", () => {
  it("keeps the rules and drops the JSON sequence contract", () => {
    const text = playbookConstraints();
    expect(text).toContain("COLD EMAIL ENGINE RULES");
    expect(text).not.toContain('"touches"');
    expect(text).not.toContain("strict JSON");
  });
});

describe("a 22-lead bulk draft", () => {
  const batch = leads(22);
  const workspace = workspaceFromRows({
    profile: { full_name: "Blair", company_name: "Outreign", business_description: OFFER },
    config: {
      tone: "professional",
      persona: "direct and specific",
      role_instructions: PLAYBOOK,
      company_context: "Outbound for B2B teams",
      value_props: ["verified emails"],
    },
    senderEmail: "blair@outreign.io",
    batchInstruction: ASK,
  });

  it("puts skills, the playbook, the instructions and that lead's own data in every prompt", async () => {
    const admin = memoryAdmin();
    const seen: Array<Record<string, any>> = [];
    await draftLeads(
      {
        admin,
        userId: "user-1",
        invokeFn: async (_name, body) => {
          const payload = body as Record<string, any>;
          seen.push(payload);
          const company = String(payload.lead?.company_name ?? "");
          if (company.startsWith("Garbage")) {
            return { email: `{"touches":[{"subject":"Hi ${company}`, quality_status: "clear" };
          }
          if (company.startsWith("Weak")) {
            return { email: GOOD(company), quality_status: "needs_review", quality_weak: true };
          }
          return { email: GOOD(company), quality_status: "clear", quality_weak: false, skills_used: ["b2b-cold-email-copywriting"] };
        },
      },
      batch,
      (lead) => toDraftSettings(workspace, { goal: "introduction", triggerContext: "Bulk test" }),
      { concurrency: 4 },
    );

    expect(seen.length).toBeGreaterThanOrEqual(22);
    const companies = new Set(batch.map((lead) => String(lead.company_name)));
    for (const payload of seen) {
      const company = String(payload.lead.company_name);
      expect(companies.has(company)).toBe(true);
      expect(payload.lead.id).toBe(batch.find((lead) => lead.company_name === company)?.id);
      expect(payload.businessDescription).toContain("OFFER-TOKEN");
      expect(payload.writingInstructions).toContain("PLAYBOOK-TOKEN");
      expect(payload.writingInstructions).toContain("direct and specific");
      expect(payload.writingInstructions).toContain(ASK);
      // Another lead's company must not be in this request.
      for (const other of companies) {
        if (other !== company) expect(JSON.stringify(payload)).not.toContain(other);
      }
      const prompt = messagesForDraft({
        system: "",
        user: "Write the email.",
        goal: payload.goal,
        templateValue: payload.templateValue,
        writingInstructions: payload.writingInstructions,
        lead: payload.lead,
      });
      expect(prompt.system).toContain("--- SKILL:");
      expect(prompt.system).toContain("COLD EMAIL ENGINE RULES");
      expect(prompt.system).not.toContain('"touches"');
      expect(prompt.user).toContain("PLAYBOOK-TOKEN");
      expect(prompt.user).toContain(company);
      expect(prompt.user).toContain(String(payload.lead.contact_email));
    }

    const savedCompanies = admin.drafts.map((row) => String(row.body));
    for (const lead of batch.filter((row) => String(row.company_name).startsWith("Garbage"))) {
      expect(savedCompanies.some((body) => body.includes(String(lead.company_name)))).toBe(false);
    }
    const weak = admin.drafts.filter((row) => String(row.trigger_context).startsWith("Needs review"));
    expect(weak).toHaveLength(2);
    for (const row of weak) {
      expect(String(row.body)).toContain("Worth a look?");
      expect(String(row.body)).not.toContain('{"touches"');
    }
    const finished = admin.drafts.filter((row) => !String(row.trigger_context).startsWith("Needs review"));
    expect(finished).toHaveLength(12);
    for (const row of finished) {
      expect(String(row.trigger_context)).toBe("Bulk test");
      expect(String(row.body).length).toBeGreaterThan(40);
    }
    expect(admin.drafts).toHaveLength(14);
  });

  it("generate-email builds that same prompt, and no longer chops the offer at 500 characters", () => {
    const src = readFileSync("supabase/functions/generate-email/index.ts", "utf8");
    expect(src).toContain("messagesForDraft(");
    expect(src).toContain("writingInstructions");
    expect(src).toContain(".slice(0, 4000)");
    expect(src).not.toContain("businessDescription.trim().slice(0, 500)");
    expect(src).toContain('error_code: "truncated_output"');
  });
});

import { describe, expect, it, vi } from "vitest";
import { draftForLead } from "../../supabase/functions/_shared/draft-one";
import {
  classifyGeneratedDraft,
  isReachingOutFallback,
  LOW_RESEARCH_REVIEW_REASON,
  mayPayForResearchRetry,
} from "../../supabase/functions/_shared/research-personalization";
import { missionDraftReady, missionSendDecision } from "../../supabase/functions/_shared/agent-mission-logic";
import {
  agentJobRetry,
  draftsToStart,
  RATE_LIMIT_ATTEMPT_CAP,
} from "../../supabase/functions/_shared/bulk-run-logic";
import { backgroundBarMessage, researchForViewer } from "../../supabase/functions/_shared/customer-facing";

const lead = {
  id: "lead-1",
  company_name: "TF Business Solutions",
  contact_name: "Talha F.",
  contact_email: "talha@tf.example",
};

const settings = {
  goal: "introduction",
  tone: "professional",
  senderName: "Brandon Yakubov",
  senderEmail: "brandon@example.com",
  senderCompany: "Outreign",
  businessDescription: "Outbound for founders",
  triggerContext: "test",
};

function adminThatRecordsInserts() {
  const inserts: unknown[] = [];
  const admin = {
    from: () => ({
      delete: () => ({ eq: () => ({ eq: async () => ({}) }) }),
      insert: (row: unknown) => {
        inserts.push(row);
        return { select: () => ({ single: async () => ({ data: { id: "draft-1" } }) }) };
      },
    }),
  };
  return { admin, inserts };
}

describe("insufficient research is not saved as a ready draft", () => {
  it("does not pay for a second research when the plan has no credits", () => {
    expect(mayPayForResearchRetry({
      creditsRemaining: 0,
      billingExempt: false,
      isAdmin: false,
      accountLocked: false,
      alreadyFetchedThisRequest: false,
    })).toBe(false);
    expect(mayPayForResearchRetry({
      creditsRemaining: 0,
      billingExempt: false,
      isAdmin: false,
      accountLocked: false,
      alreadyFetchedThisRequest: true,
    })).toBe(false);
    expect(mayPayForResearchRetry({
      creditsRemaining: 3,
      billingExempt: false,
      isAdmin: false,
      accountLocked: false,
      alreadyFetchedThisRequest: false,
    })).toBe(true);
  });

  it("refuses the reaching-out subject and a thin template", () => {
    expect(isReachingOutFallback("Reaching out, TF Business Solutions")).toBe(true);
    expect(classifyGeneratedDraft({
      email: "Subject: Reaching out, TF Business Solutions\n\nHi Talha",
      subject: "Reaching out, TF Business Solutions",
      thinResearch: true,
      qualityStatus: "clear",
    })).toBe("needs_review");
    expect(classifyGeneratedDraft({
      email: null,
      errorCode: "research_too_thin",
      error: LOW_RESEARCH_REVIEW_REASON,
    })).toBe("needs_review");
  });

  it("does not save a generic draft for an insufficient lead", async () => {
    const { admin, inserts } = adminThatRecordsInserts();
    const result = await draftForLead(
      {
        admin,
        userId: "user-1",
        invokeFn: vi.fn(async () => ({
          email: "Subject: Reaching out, TF Business Solutions\n\nHi Talha,\n\nQuick question for a founder: how are you finding new customers at the moment?\n\nBrandon Yakubov",
          thin_research: true,
          quality_status: "needs_review",
          research: { quality: { score: 23, label: "insufficient", safe_to_personalize: false }, observations: [] },
        })),
      },
      lead,
      settings,
    );
    expect(inserts).toEqual([]);
    expect(result.draft_id).toBeNull();
    expect(result.needs_review).toBe(true);
    expect(result.review_reason).toBe(LOW_RESEARCH_REVIEW_REASON);
    expect(result.subject).toBeNull();
  });

  it("saves a grounded draft for a sufficient lead", async () => {
    const { admin, inserts } = adminThatRecordsInserts();
    const result = await draftForLead(
      {
        admin,
        userId: "user-1",
        invokeFn: vi.fn(async () => ({
          email: "Subject: Warehouse hiring at Northline\n\nHi Ana,\n\nNorthline opened a second warehouse in Ohio this spring.\n\nWorth a look?\n\nBrandon Yakubov",
          quality_status: "clear",
          research: {
            quality: { score: 80, label: "strong", safe_to_personalize: true },
            observations: [{ fact: "Northline opened a second warehouse in Ohio this spring.", source: "https://northline.example" }],
          },
        })),
      },
      { ...lead, id: "lead-2", company_name: "Northline", contact_name: "Ana" },
      settings,
    );
    expect(inserts).toHaveLength(1);
    expect(result.draft_id).toBe("draft-1");
    expect(result.needs_review).toBeUndefined();
    expect(result.subject).toBe("Warehouse hiring at Northline");
  });
});

describe("autopilot does not send a needs-review or generic draft", () => {
  const clear = {
    mode: "autopilot" as const,
    subject: "Warehouse hiring at Northline",
    body: "Northline opened a second warehouse in Ohio this spring.",
    sources: ["Northline opened a second warehouse in Ohio this spring."],
    qualityStatus: "clear",
    qualityWeak: false,
    rubricAvailability: "scored",
  };

  it("holds needs-review and the reaching-out subject", () => {
    expect(missionDraftReady({ ...clear, qualityStatus: "needs_review" }).ready).toBe(false);
    const generic = missionDraftReady({
      ...clear,
      subject: "Reaching out, TF Business Solutions",
      body: "Hi Talha, Quick question for a founder.",
    });
    expect(generic.ready).toBe(false);
    expect(generic.reason).toBe(LOW_RESEARCH_REVIEW_REASON);
    expect(missionSendDecision({
      ...clear,
      qualityStatus: "needs_review",
      persisted: true,
      stored: null,
      contentHash: "h",
      promptHash: "p",
      rubricPromptHash: "r",
      userId: "user-1",
    }).allow).toBe(false);
  });
});

describe("rate limits are retried instead of failed", () => {
  it("backs off with Retry-After and keeps going until the cap", () => {
    expect(agentJobRetry("AI is rate limited right now.", 1, () => 0.5, 45).retry).toBe(true);
    expect(agentJobRetry("AI is rate limited right now.", 1, () => 0.5, 45).delaySeconds).toBe(45);
    expect(agentJobRetry("AI is rate limited right now.", RATE_LIMIT_ATTEMPT_CAP - 1, () => 0.5).retry).toBe(true);
    expect(agentJobRetry("AI is rate limited right now.", RATE_LIMIT_ATTEMPT_CAP, () => 0.5).retry).toBe(false);
  });

  it("retries a scorer timeout once", () => {
    expect(agentJobRetry("The reply rubric did not return a score.", 1, () => 0.5).retry).toBe(true);
    expect(agentJobRetry("The reply rubric did not return a score.", 2, () => 0.5).retry).toBe(false);
  });

  it("starts only the workspace draft cap and leaves the rest for later", () => {
    const { start, defer } = draftsToStart(["a", "b", "c", "d"]);
    expect(start).toEqual(["a", "b"]);
    expect(defer).toEqual(["c", "d"]);
  });
});

describe("the working bar hides backend reasons from customers", () => {
  it("uses plain wording unless the viewer is an admin", () => {
    const customer = backgroundBarMessage({
      summary: "47 of 162 drafts",
      pausing: true,
      failed: 2,
      admin: false,
      failureDetail: "36 AI rate limited, 1 a research provider is not configured",
    });
    expect(customer.headline).toBe("Still working — 47 of 162 drafts");
    expect(customer.note).toContain("Taking a short pause to stay within limits, retrying automatically");
    expect(customer.note).toContain("2 couldn't be drafted");
    expect(customer.note).not.toContain("rate limited");
    expect(customer.note).not.toContain("Firecrawl");
    expect(customer.retry).toBe(true);

    const admin = backgroundBarMessage({
      summary: "47 of 162 drafts",
      pausing: false,
      failed: 2,
      admin: true,
      failureDetail: "1 scorer didn't respond, 1 AI rate limited",
    });
    expect(admin.note).toContain("scorer didn't respond");
    expect(admin.note).toContain("AI rate limited");
  });

  it("strips provider receipts before they reach a customer", () => {
    const viewed = researchForViewer({
      what_they_do: "Bookkeeping",
      retrieval: { firecrawl: { status: "ok" }, parallel: { status: "ok" } },
      snapshots: [{ provider: "firecrawl" }],
    }, false) as Record<string, unknown>;
    expect(viewed.what_they_do).toBe("Bookkeeping");
    expect(viewed.retrieval).toBeUndefined();
    expect(viewed.snapshots).toBeUndefined();
    const admin = researchForViewer({ retrieval: { firecrawl: { status: "ok" } } }, true) as { retrieval: unknown };
    expect(admin.retrieval).toBeTruthy();
  });
});

// Run: deno test supabase/functions/_tests/sequence-step-guards.test.ts
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  GMAIL_THREAD_LOOKUP_TIMEOUT_MS,
  threadParentForSend,
  threadingFromParent,
} from "../_shared/gmail-reply.ts";
import {
  MISSING_OFFER_RETRY_MS,
  READ_FAILURE_RETRY_MS,
  offerForSequenceStep,
  systemFollowupDecision,
} from "../_shared/sequence-step-guards.ts";

const AUTO_SCHEDULE =
  "Follows up in the same thread on day 3 and day 7 when a first touch gets no reply. Stops on a reply or bounce.";

Deno.test("an empty profile on the auto sequence does not become the schedule note", () => {
  const offer = offerForSequenceStep({
    profileDescription: "",
    sequenceDescription: AUTO_SCHEDULE,
    autoFollowup: true,
    agentFollowup: true,
  });
  assertEquals(offer.hold, true);
  assertEquals(offer.businessDescription, "");
  assert(offer.hold && offer.reason === "missing_business_description");
  assertEquals(offer.hold ? offer.retryMs : 0, MISSING_OFFER_RETRY_MS);
});

Deno.test("a user-built sequence still falls back to its own description", () => {
  const offer = offerForSequenceStep({
    profileDescription: "  ",
    sequenceDescription: "We reconcile freight invoices.",
    autoFollowup: false,
    agentFollowup: false,
  });
  assertEquals(offer, { businessDescription: "We reconcile freight invoices.", hold: false });
});

Deno.test("a bounce or alert query error skips instead of sending", () => {
  const failed = { data: null, error: { message: "timeout" } };
  const empty = { data: [], error: null };
  assertEquals(systemFollowupDecision({ bounces: failed, alerts: empty }), {
    action: "skip",
    reason: "bounce_check_failed",
    retryMs: READ_FAILURE_RETRY_MS,
  });
  assertEquals(systemFollowupDecision({ bounces: empty, alerts: failed }), {
    action: "skip",
    reason: "deliverability_check_failed",
    retryMs: READ_FAILURE_RETRY_MS,
  });
  assertEquals(systemFollowupDecision({ bounces: empty, alerts: empty }).action, "continue");
});

Deno.test("a thread lookup that times out falls back to a new email", async () => {
  assert(GMAIL_THREAD_LOOKUP_TIMEOUT_MS >= 10_000 && GMAIL_THREAD_LOOKUP_TIMEOUT_MS <= 15_000);
  const hanging: typeof fetch = (_url, init) =>
    new Promise((_resolve, reject) => {
      const signal = init?.signal;
      if (!signal) {
        reject(new Error("no timeout"));
        return;
      }
      const abort = () => reject(signal.reason ?? new Error("aborted"));
      if (signal.aborted) abort();
      else signal.addEventListener("abort", abort, { once: true });
    });
  const parent = await threadParentForSend("thread-1", "token", hanging, 30);
  assertEquals(parent, null);
  assertEquals(threadingFromParent("quick question", parent), {
    subject: "quick question",
    headers: [],
  });
});

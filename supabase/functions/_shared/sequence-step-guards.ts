/**
 * Decisions process-sequence-step has to make before it asks for copy.
 *
 * Kept here so a failed read and an empty offer can be tested without
 * standing up the dispatcher.
 */

const HOUR_MS = 60 * 60 * 1000;

/** Same backoff the reply-read failure already uses. */
export const READ_FAILURE_RETRY_MS = HOUR_MS;

/** The profile can be filled at any time; retry on the same hour. */
export const MISSING_OFFER_RETRY_MS = HOUR_MS;

/** An open critical alert already waited six hours. Leave that hold alone. */
export const DELIVERABILITY_HOLD_MS = 6 * HOUR_MS;

export interface SequenceOfferInput {
  profileDescription?: string | null;
  sequenceDescription?: string | null;
  autoFollowup?: boolean | null;
  agentFollowup?: boolean | null;
}

export type SequenceOffer =
  | { businessDescription: string; hold: false }
  | { businessDescription: ""; hold: true; retryMs: number; reason: "missing_business_description" };

/**
 * What generate-email may treat as the sender's offer.
 *
 * A sequence the user built may keep its offer in `description`, and this
 * sender has always fallen back to that when the profile is blank.
 *
 * System sequences must not. Auto follow-ups store the schedule ("Follows up
 * in the same thread on day 3 and day 7..."). AI SDR follow-ups store the
 * playbook note ("Touches 2-4 of the Cold Email Engine playbook..."). Both
 * flags are server-only, so a user-built sequence never has either set.
 * Passing that text makes every follow-up claim it as the product.
 *
 * A blank offer is not safe to send either. personalizedOutreach forwards
 * whatever description it is given and accepts a draft whose quality status
 * is clear. generate-email does not hold on an empty one: the introduction
 * prompt says to describe the product benefit in plain terms, and the
 * grounding check allows an idea line when the sender corpus is empty.
 * System sequences wait until the profile actually says what the sender sells.
 */
export function offerForSequenceStep(input: SequenceOfferInput): SequenceOffer {
  const profile = String(input.profileDescription ?? "").trim();
  if (profile) return { businessDescription: profile, hold: false };

  const system = input.autoFollowup === true || input.agentFollowup === true;
  if (system) {
    return {
      businessDescription: "",
      hold: true,
      retryMs: MISSING_OFFER_RETRY_MS,
      reason: "missing_business_description",
    };
  }

  return { businessDescription: String(input.sequenceDescription ?? "").trim(), hold: false };
}

export interface RowRead {
  data: { id?: string }[] | null;
  error: { message?: string } | null;
}

export type SystemFollowupDecision =
  | { action: "continue" }
  | { action: "stop"; reason: "bounced" }
  | {
      action: "skip";
      reason: "bounce_check_failed" | "deliverability_check_failed" | "deliverability_alert_open";
      retryMs: number;
    };

/**
 * Bounce and critical-alert reads for a system follow-up.
 *
 * A query error comes back as `{ data: null, error }`. Treating that null
 * as "no rows" sends the follow-up. A failed read waits an hour and tries
 * again, the same way a failed reply read does. An empty result with no
 * error is a real "nothing here" and continues.
 */
export function systemFollowupDecision(input: {
  bounces: RowRead;
  alerts: RowRead;
}): SystemFollowupDecision {
  if (input.bounces.error) {
    return { action: "skip", reason: "bounce_check_failed", retryMs: READ_FAILURE_RETRY_MS };
  }
  if ((input.bounces.data?.length ?? 0) > 0) {
    return { action: "stop", reason: "bounced" };
  }
  if (input.alerts.error) {
    return { action: "skip", reason: "deliverability_check_failed", retryMs: READ_FAILURE_RETRY_MS };
  }
  if ((input.alerts.data?.length ?? 0) > 0) {
    return { action: "skip", reason: "deliverability_alert_open", retryMs: DELIVERABILITY_HOLD_MS };
  }
  return { action: "continue" };
}

/** A follow-up that failed the repeat check is written again the next day. */
export const REPEATED_COPY_RETRY_MS = 24 * HOUR_MS;

/** Sentences shorter than this are greetings, sign-offs or filler, not copy. */
const MIN_REPEAT_WORDS = 6;

function normalizeForRepeat(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’“”]/g, "'")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Reasons a written follow-up must not go out as it stands.
 *
 * The first automatic follow-up to reach a prospect (Dec 9) opened "Hi there"
 * to a lead whose name was on record, and its first sentence was the first
 * touch's opening line, word for word. Each touch is written fresh at send
 * time, so a follow-up that comes back in the first-touch shape is held and
 * written again rather than sent: someone who read the first email reads the
 * same sentence twice and knows a machine sent it.
 *
 * `priorBodies` is every earlier email to this lead, newest first or not.
 */
export function followupCopyBlockers(input: {
  body: string;
  priorBodies: Array<string | null | undefined>;
  contactName?: string | null;
}): string[] {
  const blockers: string[] = [];
  const lines = String(input.body ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const firstName = String(input.contactName ?? "").trim().split(/\s+/)[0] ?? "";
  if (firstName && lines[0] && /^(hi|hello|hey|dear)\s+there\b/i.test(lines[0])) {
    blockers.push(`The follow-up greets the lead as "there" although their name (${firstName}) is on the lead.`);
  }

  const priors = input.priorBodies.map((b) => normalizeForRepeat(String(b ?? ""))).filter(Boolean);
  if (priors.length) {
    const sentences = lines
      .flatMap((line) => line.split(/(?<=[.!?]["')\]]?)\s+/))
      .map((s) => s.trim())
      .filter(Boolean);
    for (const sentence of sentences) {
      const norm = normalizeForRepeat(sentence);
      if (norm.split(" ").length < MIN_REPEAT_WORDS) continue;
      if (priors.some((prior) => prior.includes(norm))) {
        blockers.push(`The follow-up repeats a sentence from an earlier email to this lead: "${sentence.slice(0, 90)}"`);
        break;
      }
    }
  }
  return blockers;
}

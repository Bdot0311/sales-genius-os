import { bodyViolations, specificsGrounded, specificTokens, type EvidenceDecision } from "./evidence-contract.ts";
import { unsupportedClaims } from "./evidence.ts";

/**
 * Evidence findings a rubric rewrite introduces.
 *
 * A suggestion is refused for a line it adds or changes. A sentence already
 * in the draft stays the draft's problem: leaving it untouched is not the
 * suggestion inventing it.
 *
 * Whole-draft messages ("longer than 130 words", "exactly one ask", "needs
 * to be personalized") describe the draft as it already stood. They are not
 * findings about a new line, so a message that was already there cannot
 * hide one.
 *
 * With no approved facts, `bodyViolations` returns only "No approved research
 * is stored for this company." That string is identical before and after, so
 * comparing the two lists accepts every rewrite. A new line is then judged
 * on its own: a number, a name, a URL, an event, or an observation about the
 * prospect is a claim, and a wording change with none of those is not.
 */
export function addedRewriteViolations(input: {
  beforeBody: string;
  beforeSubject: string;
  afterBody: string;
  afterSubject: string;
  decision: EvidenceDecision;
  company?: string;
  senderName?: string;
  /**
   * A reply inside the Gmail thread this draft will be sent into, verified
   * the same way send-email does. A reply on the lead in another thread is
   * still cold outreach.
   */
  isReply?: boolean;
}): string[] {
  const company = input.company ?? "";
  const senderName = input.senderName ?? "";
  // Judge sentences, not lines. A reply is often one paragraph, so a one-word
  // change made the whole paragraph "new" and every untouched sentence in it
  // was blamed on the suggestion.
  const present = new Set(draftSentences(input.beforeBody));
  const beforeSubject = input.beforeSubject.trim();
  if (beforeSubject) present.add(beforeSubject);

  const newSentences = draftSentences(input.afterBody).filter((line) => !present.has(line));
  const afterSubject = input.afterSubject.trim();
  const subjectIsNew = afterSubject.length > 0 && !present.has(afterSubject);
  const changed = new Set(newSentences);
  if (subjectIsNew) changed.add(afterSubject);
  if (!changed.size) return [];

  // In a reply thread the send itself skips the cold-email evidence check
  // (send-email, isVerifiedReply). Echoing what the prospect said is fine;
  // a link, a number, a name or an event the draft never had is still refused.
  // Names and terms already in the draft are not new.
  if (input.isReply) {
    return [...changed].filter((line) =>
      /https?:\/\//i.test(line) || newSpecifics(line, [company, senderName, input.beforeBody, beforeSubject]).length > 0
    );
  }

  const facts = input.decision.facts.filter((fact) => fact.role !== "sender_proof");
  if (!facts.length) {
    return [...changed].filter((line) => ungroundedWithoutResearch(line, company, senderName));
  }

  const violations = bodyViolations(
    newSentences.join("\n"),
    input.decision,
    senderName,
    subjectIsNew ? afterSubject : "",
    company,
  );
  return violations.filter((violation) => changed.has(violation));
}

function draftSentences(body: string): string[] {
  return draftLines(body)
    .flatMap((line) => line.split(/(?<=[.!?])\s+(?=\S)/))
    .map((part) => part.trim())
    .filter(Boolean);
}

function draftLines(body: string): string[] {
  return body.split("\n").map((part) => part.trim()).filter(Boolean);
}

/**
 * The no-research stand-in for a line-level evidence check.
 * `specificsGrounded` with an empty fact list is false exactly when the line
 * carries a quote, a number, an event, or a name. `unsupportedClaims` catches
 * an observation about the prospect that has none of those tokens. A URL is
 * the same refusal `bodyViolations` makes once research exists.
 */
function ungroundedWithoutResearch(line: string, company: string, senderName: string): boolean {
  if (/https?:\/\//i.test(line)) return true;
  if (!specificsGrounded(line, [], [company, senderName])) return true;
  return unsupportedClaims(line, "").length > 0;
}

/**
 * Specific tokens (numbers, names, acronyms, quotes, events) in a line that
 * the draft and its known names do not already hold. A plural of a term
 * already there ("SDRs" beside "SDR") is not new.
 */
function newSpecifics(line: string, known: string[]): string[] {
  const haystack = known.filter(Boolean).join("\n").toLowerCase();
  const has = (token: string) => {
    if (token.includes(" ")) return haystack.includes(token);
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i").test(haystack);
  };
  return specificTokens(line).filter((token) => {
    if (has(token)) return false;
    const singular = token.replace(/(?:es|s)$/, "");
    return !(singular.length >= 2 && singular !== token && has(singular));
  });
}

/**
 * Whether this draft is a reply in the Gmail thread it will be sent into.
 *
 * send-email skips the cold-email checks only when `threadId` is a string
 * and `sent_emails` has a row for this user, that thread, and a `replied_at`.
 * A reply stored against the lead on some other thread is not this draft.
 * A lookup that failed is not a reply. The client does not get to say so.
 */
export function isVerifiedReplyThread(
  threadId: unknown,
  userId: unknown,
  lookup: { data: unknown; error: unknown } | null,
): boolean {
  if (!lookup || lookup.error) return false;
  if (typeof threadId !== "string" || !threadId) return false;
  if (typeof userId !== "string" || !userId) return false;
  if (!Array.isArray(lookup.data)) return false;
  return lookup.data.some((row) => {
    if (!row || typeof row !== "object") return false;
    const record = row as { user_id?: unknown; gmail_thread_id?: unknown; replied_at?: unknown };
    return record.user_id === userId && record.gmail_thread_id === threadId && record.replied_at != null;
  });
}

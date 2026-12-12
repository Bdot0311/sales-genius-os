/**
 * The fallback for a follow-up touch.
 *
 * Follow-ups used to fall back to the first-touch shape: a quote from the
 * prospect's site ("Saw this on <site>: ...") plus "Worth a look?". Every one
 * of the ten auto follow-ups sent on Dec 11 opened that way, which reads as a
 * second cold email that ignores the first. A follow-up builds on the email
 * already sent, so this shape refers back to it and quotes no page.
 *
 * It states nothing about the prospect, so no grounding check can refuse it.
 */
import { withoutDecoration } from "./first-touch-fallback.ts";

export const FOLLOW_UP_GOALS = new Set(["4ps_followup", "4ps_elusive_followup", "follow-up"]);

export function isFollowUpGoal(goal: string): boolean {
  return FOLLOW_UP_GOALS.has(String(goal ?? "").trim().toLowerCase());
}

function shapeIndex(seed: string, count: number): number {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return count > 0 ? hash % count : 0;
}

export function followUpFallbackDraft(input: {
  firstName: string;
  senderName: string;
  company?: string | null;
  lastSubject?: string | null;
  /** The last email sent. A line it already used is not used again. */
  lastBody?: string | null;
}): { subject: string; body: string } {
  const first = withoutDecoration(input.firstName) || "there";
  const company = withoutDecoration(input.company);
  const sender = input.senderName.trim();
  const last = String(input.lastSubject ?? "").replace(/^(?:re|fw|fwd):\s*/i, "").trim();
  const subject = last ? `Re: ${last}` : company ? `Following up, ${company}` : "Following up";

  const lines = [
    "Following up on my note from last week in case it got buried. Is this worth a short conversation, or should I check back later?",
    "Circling back on my last email. If the timing is off, would it help if I checked back next quarter instead?",
    `Bringing my earlier note back to the top of your inbox. Is this something ${company ? `${company} is` : "you're"} looking at right now?`,
    "A quick nudge on my last message. Would a one-line reply, yes, no or not now, be easy enough?",
  ];
  // Start at a stable shape per company, then skip any line the last email
  // already used, so touch 3 never repeats touch 2 (PR 518's repeat check
  // would hold it).
  const lastBody = String(input.lastBody ?? "").replace(/\s+/g, " ");
  const start = shapeIndex(company || first, lines.length);
  let line = lines[start];
  for (let i = 0; i < lines.length; i++) {
    const candidate = lines[(start + i) % lines.length];
    if (!lastBody.includes(candidate.split(". ")[0])) { line = candidate; break; }
  }
  return { subject, body: `Hi ${first},\n\n${line}\n\n${sender}` };
}

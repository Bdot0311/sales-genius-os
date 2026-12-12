/**
 * Turning generated touches into a sequence the dispatcher can walk.
 *
 * The AI builder produced touches and let you copy them. Nothing persisted
 * them and nothing enrolled anyone, so "build a sequence for these leads" ended
 * at the clipboard.
 *
 * Two details in the engine decide whether a saved sequence actually sends on
 * the cadence it was written for, and both are easy to get wrong by reading the
 * column names alone.
 */

/** One generated touch. `day` is its offset from the start of the sequence. */
export interface Touch {
  day: number;
  subject: string;
  body: string;
  purpose?: string;
  /**
   * Email when absent. A profile visit has no text; an invite with no body
   * goes without a note; an invite with a body, a LinkedIn message and a
   * WhatsApp message are written per lead when they send.
   */
  channel?: TouchChannel;
  /** introduction | follow_up | meeting | after_accept, for the per-lead writer. */
  goal?: string | null;
  /** This touch's place among the touches on its own channel, counted from 1. */
  channelTouch?: number;
  blocked?: boolean;
}

export type TouchChannel = "email" | "linkedin_profile_view" | "linkedin_connect" | "linkedin_dm" | "whatsapp";

/** The touches that carry their own words (all but a profile visit and a note-less invite). */
export function isWrittenTouch(touch: Touch): boolean {
  const channel = touch.channel ?? "email";
  if (channel === "linkedin_profile_view") return false;
  if (channel === "email") return Boolean(touch.subject?.trim() && touch.body?.trim());
  return Boolean(touch.body?.trim());
}

/** The touches worth saving: written ones, plus profile visits and note-less invites. */
export function savableTouches(touches: Touch[]): Touch[] {
  return touches.filter((t) => {
    if (t.blocked) return false;
    const channel = t.channel ?? "email";
    if (channel === "linkedin_profile_view") return true;
    if (channel === "linkedin_connect" && !t.body?.trim()) return true;
    return isWrittenTouch(t);
  });
}

/** Plain JSON flags for a channel step (a jsonb column), e.g. { send_without_note: true }. */
export type ChannelConfig = { [key: string]: string | number | boolean };

export interface SequenceStepRow {
  step_number: number;
  delay_days: number;
  delay_hours: number;
  subject_template: string;
  body_template: string;
  step_type: "initial" | "follow_up";
  trigger_condition: "on_enroll" | "on_delay";
  channel?: string;
  channel_config?: ChannelConfig;
}

/**
 * The enrolment's starting current_step.
 *
 * process-sequence-step reads `enrollment.current_step + 1` and fetches the
 * step with that number, so an enrolment starting at 1 begins at step 2 and
 * the first email is never sent. The column's own default is 1, which is the
 * trap: taking it skips the opener silently.
 */
export const ENROLMENT_START_STEP = 0;

/**
 * A step's delay is the wait AFTER it, not before it.
 *
 * After sending step N the dispatcher sets next_action_at to now plus that
 * same step's delay_days, so the number on a step governs the gap to the one
 * that follows. Touches carry absolute day offsets instead — day 0, 3, 8, 14 —
 * so each step takes the distance to the next touch, and the last takes zero
 * because nothing follows it.
 *
 * Reading delay_days as "wait this long before sending me" would compress the
 * whole sequence by one touch: a 0/3/8/14 cadence would go out on days 3, 5, 6
 * and 6.
 */
export function stepsFromTouches(touches: Touch[]): SequenceStepRow[] {
  return touches.map((touch, i) => {
    const next = touches[i + 1];
    const gap = next ? Math.max(0, Math.round(next.day - touch.day)) : 0;
    /*
     * The text written in the builder is for the preview lead. A LinkedIn
     * note or message, or a WhatsApp message, is written again for each lead
     * when it sends (ai_write), and never falls back to the preview text
     * (ai_written). An invite with no text goes without a note.
     */
    const channel = touch.channel ?? "email";
    let channelConfig: ChannelConfig = {};
    if (channel === "linkedin_connect" && !touch.body?.trim()) {
      channelConfig = { send_without_note: true };
    } else if (channel === "linkedin_connect" || channel === "linkedin_dm" || channel === "whatsapp") {
      channelConfig = {
        ai_write: true,
        ai_written: true,
        goal: touch.goal || (channel === "linkedin_dm" ? "after_accept" : "introduction"),
        ...(touch.channelTouch ? { touch_number: touch.channelTouch } : {}),
      };
    }
    return {
      step_number: i + 1,
      delay_days: gap,
      delay_hours: 0,
      subject_template: touch.subject ?? "",
      body_template: touch.body ?? "",
      step_type: i === 0 ? "initial" : "follow_up",
      // The first step fires on enrolment; the rest wait out the step before.
      trigger_condition: i === 0 ? "on_enroll" : "on_delay",
      ...(touch.channel && touch.channel !== "email"
        ? {
          channel: touch.channel,
          channel_config: channelConfig,
        }
        : {}),
    };
  });
}

/**
 * When the first email should go out, as an ISO timestamp.
 *
 * Almost always now: a sequence whose first touch is day 0 starts immediately.
 * A generator that opens on a later day is honoured rather than flattened.
 */
export function firstActionAt(touches: Touch[], from: Date = new Date()): string {
  const openingDay = Math.max(0, Math.round(touches[0]?.day ?? 0));
  const at = new Date(from);
  at.setDate(at.getDate() + openingDay);
  return at.toISOString();
}

/**
 * The emails plus two LinkedIn touches: a profile visit on the day of the
 * first email and an invite (no note) the day after. A lead with no LinkedIn
 * profile skips both and gets the emails as before.
 */
export function withLinkedInTouches(emails: Touch[]): Touch[] {
  if (emails.length === 0) return emails;
  const first = Math.max(0, Math.round(emails[0].day));
  const linkedIn: Touch[] = [
    { day: first, subject: "", body: "", channel: "linkedin_profile_view", purpose: "Visit their LinkedIn profile" },
    { day: first + 1, subject: "", body: "", channel: "linkedin_connect", purpose: "LinkedIn invite, no note" },
  ];
  // Stable: on a shared day the visit comes first, then the email.
  return [...linkedIn, ...emails]
    .map((t, i) => ({ t, i }))
    .sort((a, b) => a.t.day - b.t.day || a.i - b.i)
    .map(({ t }) => t);
}

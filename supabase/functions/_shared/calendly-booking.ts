/**
 * Telling a customer's own Calendly booking apart from a BDØT setup call.
 *
 * Two kinds of booking reach calendly-webhook. A visitor booking a campaign
 * setup call with BDØT, and a prospect booking time on an Outreign customer's
 * own Calendly, through the subscription calendly-oauth-callback registers
 * when that customer connects Calendly. Both arrive at the same URL signed
 * with the same key, and the webhook used to treat every one as a setup call:
 * the customer heard nothing, and BDØT's sales inbox got their prospect.
 *
 * A booking belongs to a customer when its host (or the user who created the
 * subscription) is a Calendly user an Outreign account has connected, and
 * that account is not an admin's. An admin's own Calendly is where the setup
 * calls are booked, so it keeps the old path even if an admin connects it.
 *
 * Pure functions only, so they can be tested without a database.
 */

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Every Calendly user URI that could own this booking, most specific first. */
export function calendlyHostUris(event: unknown): string[] {
  const e = (event ?? {}) as Record<string, unknown>;
  const payload = (e.payload ?? {}) as Record<string, unknown>;
  const scheduled = (payload.scheduled_event ?? {}) as Record<string, unknown>;
  const memberships = Array.isArray(scheduled.event_memberships) ? scheduled.event_memberships : [];
  const uris = [
    ...memberships.map((m) => str((m as Record<string, unknown>)?.user, 300)),
    str(e.created_by, 300),
  ].filter((u) => u.startsWith("https://api.calendly.com/users/"));
  return [...new Set(uris)];
}

export interface CustomerBooking {
  canceled: boolean;
  /**
   * Calendly reports a reschedule as a cancel of the old time plus a new
   * booking. The cancel half is marked so it can stay quiet: the person
   * did not cancel, and the new booking's notification says the new time.
   */
  rescheduled: boolean;
  inviteeName: string | null;
  inviteeEmail: string | null;
  startsAt: string | null;
  eventName: string;
}

export function customerBooking(event: unknown): CustomerBooking {
  const e = (event ?? {}) as Record<string, unknown>;
  const p = (e.payload ?? {}) as Record<string, unknown>;
  const scheduled = (p.scheduled_event ?? {}) as Record<string, unknown>;
  return {
    canceled: str(e.event, 60) === "invitee.canceled",
    rescheduled: p.rescheduled === true,
    inviteeName: str(p.name, 120) || null,
    inviteeEmail: str(p.email, 200).toLowerCase() || null,
    startsAt: str(scheduled.start_time, 60) || null,
    eventName: str(scheduled.name, 120) || "Meeting",
  };
}

/** The calendar row's title. Also how a retried webhook finds the row it already wrote. */
export function meetingSubject(b: CustomerBooking): string {
  const who = b.inviteeName || b.inviteeEmail || "Calendly invitee";
  return `${b.eventName} with ${who}`.slice(0, 200);
}

export function meetingDescription(b: CustomerBooking): string {
  return [
    "Booked through Calendly.",
    b.inviteeEmail ? `Invitee: ${b.inviteeEmail}` : null,
  ].filter(Boolean).join("\n");
}

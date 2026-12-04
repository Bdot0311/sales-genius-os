import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  calendlyHostUris,
  customerBooking,
  meetingDescription,
  meetingSubject,
} from "../../supabase/functions/_shared/calendly-booking";

const WEBHOOK = readFileSync("supabase/functions/calendly-webhook/index.ts", "utf8");
const CALLBACK = readFileSync("supabase/functions/calendly-oauth-callback/index.ts", "utf8");
const EVENTS = readFileSync("supabase/functions/_shared/notify-events.ts", "utf8");

/** Source with comments removed, so an assertion cannot match its own explanation. */
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");

const HOST = "https://api.calendly.com/users/CUSTOMER";
const booked = {
  event: "invitee.created",
  created_by: HOST,
  payload: {
    name: "Nate Ortiz",
    email: "Nate@Quilt.io",
    scheduled_event: {
      name: "Intro call",
      start_time: "2026-12-08T15:00:00.000000Z",
      event_memberships: [{ user: HOST, user_email: "owner@example.com" }],
    },
  },
};

/**
 * A prospect booking time on an Outreign customer's own Calendly was treated
 * as a BDØT campaign setup call: the customer heard nothing, and the booking
 * landed in BDØT's sales inbox instead.
 */
describe("whose booking it is", () => {
  it("reads the host from the event, then the subscription's creator", () => {
    expect(calendlyHostUris(booked)).toEqual([HOST]);
    expect(
      calendlyHostUris({ ...booked, created_by: "https://api.calendly.com/users/OTHER" }),
    ).toEqual([HOST, "https://api.calendly.com/users/OTHER"]);
  });

  it("ignores anything that is not a Calendly user", () => {
    expect(calendlyHostUris({ created_by: "https://evil.example/users/x", payload: {} })).toEqual([]);
    expect(calendlyHostUris(null)).toEqual([]);
  });

  it("matches a connected customer before any setup-call handling", () => {
    const webhook = code(WEBHOOK);
    expect(webhook).toContain('.in("config->>calendlyUserUri", hosts)');
    expect(webhook.indexOf("customerForBooking(admin, event)")).toBeLessThan(
      webhook.indexOf('from("campaign_setup_requests")'),
    );
  });

  it("keeps an admin's own Calendly on the setup-call path", () => {
    expect(code(WEBHOOK)).toContain('admin.rpc("has_role", { _user_id: row.user_id, _role: "admin" })');
    expect(code(WEBHOOK)).toContain("if (isAdmin === true) return null;");
  });

  it("sends a customer's booking nowhere near BDØT's sales inbox", () => {
    const handler = code(WEBHOOK).slice(code(WEBHOOK).indexOf("async function handleCustomerBooking"));
    expect(handler).not.toContain("sendAppEmail");
    expect(handler).not.toContain("campaign_setup_requests");
  });
});

describe("what the customer gets", () => {
  it("a calendar row and a push for a booking", () => {
    const handler = code(WEBHOOK).slice(code(WEBHOOK).indexOf("async function handleCustomerBooking"));
    expect(handler).toContain('type: "meeting"');
    expect(handler).toContain("notifyMeetingBooked(customer.userId, meeting)");
    expect(handler).toContain("notifyMeetingCanceled(customer.userId, meeting)");
  });

  it("one push per booking when Calendly retries", () => {
    const handler = code(WEBHOOK).slice(code(WEBHOOK).indexOf("async function handleCustomerBooking"));
    expect(handler).toContain("if (await find(subject)) return { recorded: false, notified: 0 };");
    expect(handler).toContain("if (await find(cancelledSubject)) return { recorded: false, notified: 0 };");
  });

  it("no cancel buzz for the cancel half of a reschedule", () => {
    expect(customerBooking({ ...booked, event: "invitee.canceled", payload: { ...booked.payload, rescheduled: true } }).rescheduled).toBe(true);
    expect(code(WEBHOOK)).toContain("booking.rescheduled ? 0 : await notifyMeetingCanceled");
  });

  it("says who and when, at high urgency, in the host's zone when known", () => {
    const b = customerBooking(booked);
    expect(b).toMatchObject({
      canceled: false,
      inviteeName: "Nate Ortiz",
      inviteeEmail: "nate@quilt.io",
      startsAt: "2026-12-08T15:00:00.000000Z",
      eventName: "Intro call",
    });
    expect(meetingSubject(b)).toBe("Intro call with Nate Ortiz");
    expect(meetingDescription(b)).toContain("nate@quilt.io");
    const fn = code(EVENTS).slice(code(EVENTS).indexOf("export async function notifyMeetingBooked"));
    expect(fn).toContain("booked a meeting");
    expect(fn).toContain("urgent: true");
    expect(fn).toContain('url: "/dashboard/calendar"');
    expect(code(CALLBACK)).toContain("calendlyTimezone = userInfo.resource?.timezone ?? null;");
  });
});

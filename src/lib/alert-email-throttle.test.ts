import { describe, expect, it } from "vitest";
import {
  ALERT_EMAIL_COOLDOWN_MS,
  alertMuteReason,
  alertWindowStart,
  shouldSendAlertEmail,
} from "../../supabase/functions/_shared/alert-throttle.ts";

/**
 * The mailbox flood of 2026-12-03.
 *
 * stripe-webhook raises stripe_webhook_failure on every signature
 * verification failure, and that endpoint is public and unauthenticated. A
 * host POSTing junk at it made this inbox receive mail back to back for as
 * long as it kept sending. The helper's own comment said "email on
 * error/critical only -- avoid noisy mailbox", but severity is not a rate:
 * it only ever skipped info and warning.
 */
describe("one mail per category per window", () => {
  it("sends the first error in the window", () => {
    expect(shouldSendAlertEmail("error", 0)).toBe(true);
    expect(shouldSendAlertEmail("critical", 0)).toBe(true);
  });

  it("stays quiet while another of the same category is inside it", () => {
    expect(shouldSendAlertEmail("error", 1)).toBe(false);
    expect(shouldSendAlertEmail("critical", 40)).toBe(false);
  });

  it("never mails info or warning, however quiet the window is", () => {
    expect(shouldSendAlertEmail("info", 0)).toBe(false);
    expect(shouldSendAlertEmail("warning", 0)).toBe(false);
  });

  it("fails open when the count could not be determined", () => {
    // A monitor that silences itself because its own bookkeeping broke is
    // worse than a noisy one, so an unknown count still sends.
    expect(shouldSendAlertEmail("error", null)).toBe(true);
    expect(shouldSendAlertEmail("critical", null)).toBe(true);
    // Still only for the severities that mail at all.
    expect(shouldSendAlertEmail("warning", null)).toBe(false);
  });

  it("collapses a burst to a single mail", () => {
    // Fifty failures arriving inside the window: the first mails, the rest
    // are counted and silent. Every one is still written to system_alerts.
    const mails = Array.from({ length: 50 }, (_, i) => shouldSendAlertEmail("error", i)).filter(Boolean);
    expect(mails).toHaveLength(1);
  });

  it("keeps the window long enough to matter and short enough to notice", () => {
    expect(ALERT_EMAIL_COOLDOWN_MS).toBeGreaterThanOrEqual(5 * 60 * 1000);
    expect(ALERT_EMAIL_COOLDOWN_MS).toBeLessThanOrEqual(60 * 60 * 1000);
  });
});

/**
 * The off switch the alert mail tells the reader to go and use.
 *
 * "Open Admin -> Alerts to pause, restore or investigate this account" is in
 * the footer of every one of these. The per-category mute it refers to was
 * nested inside an `isBilling` branch, so it applied to billing_* categories
 * and silently did nothing for any other -- including the one category raised
 * by a public unauthenticated endpoint.
 *
 * Asserted by behaviour. An earlier version of this file read the calling
 * source for the shape of its if-statement, and putting `isBilling &&` back
 * in front of the mute passed all eight tests.
 */
describe("the per-category mute reaches every category", () => {
  const on = { enabled: true, events: {} as Record<string, boolean> };

  it("mutes a non-billing category, which is the whole point", () => {
    expect(alertMuteReason("stripe_webhook_failure", {
      enabled: true, events: { stripe_webhook_failure: false },
    })).toBe("event_muted");
  });

  it("mutes a billing category too", () => {
    expect(alertMuteReason("billing_auto_paused", {
      enabled: true, events: { billing_auto_paused: false },
    })).toBe("event_muted");
  });

  it("sends anything not explicitly muted", () => {
    expect(alertMuteReason("stripe_webhook_failure", on)).toBeNull();
    expect(alertMuteReason("outreach_send_error", on)).toBeNull();
    expect(alertMuteReason("billing_auto_resumed", on)).toBeNull();
    // An unrelated mute must not silence this one.
    expect(alertMuteReason("stripe_webhook_failure", {
      enabled: true, events: { billing_auto_paused: false },
    })).toBeNull();
  });

  it("keeps the global switch billing-only, as its name says", () => {
    const off = { enabled: false, events: {} as Record<string, boolean> };
    expect(alertMuteReason("billing_auto_paused", off)).toBe("billing_alerts_disabled");
    // Turning billing mail off must not blind the operator to everything else.
    expect(alertMuteReason("stripe_webhook_failure", off)).toBeNull();
    expect(alertMuteReason("outreach_send_error", off)).toBeNull();
  });
});

describe("mail windows are fixed buckets", () => {
  it("puts every moment inside one cooldown-long window", () => {
    const t = Date.parse("2026-12-04T19:07:30Z");
    const start = alertWindowStart(t);
    expect(start).toBeLessThanOrEqual(t);
    expect(t - start).toBeLessThan(ALERT_EMAIL_COOLDOWN_MS);
    expect(start % ALERT_EMAIL_COOLDOWN_MS).toBe(0);
  });

  it("moves to a new window after the cooldown, however often a category fires", () => {
    // A sliding count never reached zero while junk kept arriving every few
    // minutes, so nothing in that category ever mailed again.
    const t = Date.parse("2026-12-04T19:00:00Z");
    expect(alertWindowStart(t + ALERT_EMAIL_COOLDOWN_MS)).toBe(alertWindowStart(t) + ALERT_EMAIL_COOLDOWN_MS);
  });
});

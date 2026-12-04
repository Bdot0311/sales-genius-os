// The rate decision for system alert mail, kept apart from the IO.
//
// alerts.ts imports the Supabase client over https, which the app's test
// runner cannot resolve, so the part worth testing lives here where it can be
// imported directly from Node. Nothing in this file does IO.

export type AlertSeverity = "info" | "warning" | "error" | "critical";

/**
 * How long one category stays quiet after it has emailed.
 *
 * stripe-webhook calls logSystemAlert on every signature verification
 * failure, and that endpoint is public and unauthenticated: anybody who POSTs
 * junk at it makes the support inbox receive mail, as fast as they can send
 * requests. On 2026-12-03 that arrived back to back from one host. Severity
 * filtering is not a throttle -- the old note about avoiding a noisy mailbox
 * only ever skipped info and warning.
 *
 * Every occurrence is still written to system_alerts. Only the mail is
 * collapsed, so the admin page keeps the full picture while the mailbox gets
 * one message per category per window.
 */
export const ALERT_EMAIL_COOLDOWN_MS = 15 * 60 * 1000;

/**
 * Where the current mail window starts.
 *
 * Windows are fixed buckets, not "the last 15 minutes". Counting rows in a
 * sliding window meant a category that kept firing more often than the
 * cooldown (junk POSTs at the public webhook) never mailed again, including a
 * real failure in the same category. With fixed buckets a steady stream still
 * sends one mail per window.
 */
export function alertWindowStart(now: number, cooldownMs: number = ALERT_EMAIL_COOLDOWN_MS): number {
  return Math.floor(now / cooldownMs) * cooldownMs;
}

/**
 * Whether this alert should send mail, given how many others of the same
 * category are already inside the window.
 *
 * Fails open: a count the caller could not determine arrives as null and the
 * mail goes out. A monitor that silences itself when its own bookkeeping
 * breaks is worse than a noisy one.
 */
export function shouldSendAlertEmail(
  severity: AlertSeverity,
  othersInWindow: number | null,
): boolean {
  if (severity !== "error" && severity !== "critical") return false;
  if (othersInWindow === null) return true;
  return othersInWindow <= 0;
}

export interface AlertNotifySettings {
  /** The global billing switch. Named for billing, so it only gates billing. */
  enabled: boolean;
  /** Per-category opt-out, keyed by the category string itself. */
  events: Record<string, boolean>;
}

/**
 * Why this category should not be emailed, or null to send it.
 *
 * The per-category mute used to be nested inside the caller's `isBilling`
 * branch, so muting anything without a billing_ prefix silently did nothing.
 * stripe_webhook_failure is raised by a public unauthenticated endpoint and
 * was therefore the category that most needed an off switch and the one that
 * did not have one, while every alert mail's own footer told the reader to go
 * to Admin and use it.
 *
 * Pure, so the rule is asserted by behaviour rather than by reading the
 * calling file for the shape of an if-statement.
 */
export function alertMuteReason(
  category: string,
  settings: AlertNotifySettings,
): "billing_alerts_disabled" | "event_muted" | null {
  if (category.startsWith("billing_") && !settings.enabled) {
    return "billing_alerts_disabled";
  }
  if (settings.events[category] === false) return "event_muted";
  return null;
}

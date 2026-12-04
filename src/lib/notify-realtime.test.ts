import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const EVENTS = readFileSync("supabase/functions/_shared/notify-events.ts", "utf8");
const PUSH = readFileSync("supabase/functions/_shared/notify-push.ts", "utf8");
const TEST_SEND = readFileSync("supabase/functions/send-push-notification/index.ts", "utf8");
const INBOX = readFileSync("supabase/functions/inbox-sync/index.ts", "utf8");
const DRIZZLE = readFileSync("drizzle/migrations/0111_reply_push_claims.sql", "utf8");
const SUPA = readFileSync("supabase/migrations/20261205000000_reply_push_claims.sql", "utf8");

/** Source with comments removed, so an assertion cannot match its own explanation. */
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");
const fn = (src: string, name: string) => {
  const start = src.indexOf(`export async function ${name}`);
  const next = src.indexOf("\nexport ", start + 1);
  return code(src.slice(start, next === -1 ? undefined : next));
};

/**
 * Notifications either never came or came at random. Three causes in the
 * sender: overlapping mailbox sweeps each announced the same reply, a sweep
 * that found an old reply announced it as if it had just arrived, and the push
 * service was allowed to hold a message for four weeks at normal urgency, so
 * a sleeping phone or a closed laptop showed it whenever it next woke up.
 */
describe("a reply buzzes once, now, or not at all", () => {
  it("claims each reply before announcing it", () => {
    const inbox = code(INBOX);
    expect(inbox).toContain("claimReplyNotifications(");
    expect(inbox.indexOf("claimReplyNotifications(")).toBeLessThan(
      inbox.indexOf("notifyRepliesReceived(\n"),
    );
  });

  it("lets only the sweep whose insert lands send the push", () => {
    const claim = fn(EVENTS, "claimReplyNotifications");
    expect(claim).toContain('from("reply_push_claims")');
    expect(claim).toContain('onConflict: "user_id,gmail_message_id"');
    expect(claim).toContain("ignoreDuplicates: true");
    expect(claim).toContain("won.has(r.gmailMessageId)");
  });

  it("keeps an old reply off the lock screen", () => {
    expect(EVENTS).toContain("REPLY_PUSH_MAX_AGE_MS = 24 * 60 * 60 * 1000");
    const claim = fn(EVENTS, "claimReplyNotifications");
    expect(claim).toContain("now - at <= REPLY_PUSH_MAX_AGE_MS");
    // A reply with no time cannot prove it is recent.
    expect(claim).toContain("Number.isFinite(at)");
  });

  it("still notifies when the claim table is missing", () => {
    // A duplicate is better than a reply nobody hears about.
    const claim = fn(EVENTS, "claimReplyNotifications");
    expect(claim).toContain("return recent;");
  });
});

describe("the push service delivers now, and gives up when it is stale", () => {
  it("sends with a short life instead of web-push's four weeks", () => {
    expect(PUSH).toContain("PUSH_TTL_SECONDS = 12 * 60 * 60");
    expect(code(PUSH)).toContain("TTL: PUSH_TTL_SECONDS");
  });

  it("marks what they should act on as high urgency", () => {
    expect(code(PUSH)).toContain('urgency: payload.urgent ? "high" : "normal"');
    expect(fn(EVENTS, "notifyRepliesReceived")).toContain("urgent: true");
    expect(fn(EVENTS, "notifyMeetingRequested")).toContain("urgent: true");
    expect(fn(EVENTS, "notifyInboxSyncStalled")).toContain("urgent: true");
    // A run summary can wait for the phone to wake.
    expect(fn(EVENTS, "notifyAgentRunFinished")).not.toContain("urgent");
  });

  it("sends the test notification the way a real reply is sent", () => {
    expect(code(TEST_SEND)).toContain('{ TTL: 12 * 60 * 60, urgency: "high" }');
  });
});

describe("the claim table", () => {
  it("is the same in both migration streams", () => {
    const body = (s: string) => s.slice(s.indexOf("-- Several sweeps"));
    expect(body(SUPA)).toBe(body(DRIZZLE));
  });

  it("allows one row per reply and keeps rows private", () => {
    expect(DRIZZLE).toContain("PRIMARY KEY (user_id, gmail_message_id)");
    expect(DRIZZLE).toContain("REVOKE ALL ON public.reply_push_claims FROM PUBLIC, anon, authenticated");
    expect(DRIZZLE).toContain("ENABLE ROW LEVEL SECURITY");
    expect(DRIZZLE).toContain("USING (user_id = (SELECT auth.uid()))");
  });
});

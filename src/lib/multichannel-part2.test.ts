import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  signGatewayBody,
  verifyGatewaySignature,
  MAX_SKEW_MS,
} from "../../supabase/functions/_shared/channel-gateway";
import {
  applySessionStatus,
  channelReplyTriage,
  CHANNEL_NOT_INTERESTED_FROM,
  CHANNEL_REPLIED_FROM,
  connectionHoldsPlanSlot,
  failedStartStatus,
  gatewayStatusFromDetail,
  isUniqueViolation,
  matchingManualSend,
  monthNamed,
  notInterestedStage,
  parseIngestEvent,
  planActionResult,
  planChannelStep,
  renderChannelTemplate,
  resumeStatusAfterPause,
  sentMessageExternalId,
  LINKEDIN_NOTE_MAX,
  type ManualSendRow,
} from "../../supabase/functions/_shared/channel-steps";
import { autoCreatedLead } from "../../supabase/functions/_shared/channel-identity";

const CONN = "6f1c2c1e-1111-4a3b-9c2d-1234567890ab";
const ACTION = "7a2d3e4f-2222-4b3c-8d4e-abcdefabcdef";

describe("gateway signatures", () => {
  it("accepts its own signature and refuses a changed body", async () => {
    const body = JSON.stringify({ type: "message" });
    const { timestamp, signature } = await signGatewayBody("s3cret", body);
    expect(await verifyGatewaySignature("s3cret", body, timestamp, signature)).toEqual({ ok: true });
    expect((await verifyGatewaySignature("s3cret", body + " ", timestamp, signature)).ok).toBe(false);
    expect((await verifyGatewaySignature("other", body, timestamp, signature)).ok).toBe(false);
  });
  it("refuses an old or missing signature and an unset secret", async () => {
    const body = "{}";
    const old = Date.now() - MAX_SKEW_MS - 1000;
    const { timestamp, signature } = await signGatewayBody("k", body, old);
    expect(await verifyGatewaySignature("k", body, timestamp, signature)).toEqual({ ok: false, reason: "Signature expired" });
    expect((await verifyGatewaySignature("k", body, null, null)).ok).toBe(false);
    expect((await verifyGatewaySignature("", body, timestamp, signature)).ok).toBe(false);
  });
});

describe("ingest events", () => {
  it("parses an inbound WhatsApp message", () => {
    const r = parseIngestEvent({
      type: "message", connection_id: CONN, direction: "inbound", external_message_id: "ABC",
      sender: { external_id: "19175550100@s.whatsapp.net", display_name: "Sam" }, body_text: "hi",
      occurred_at: "2026-12-10T12:00:00Z",
    });
    expect("event" in r && r.event.type === "message" && r.event.sender.display_name).toBe("Sam");
  });
  it("refuses events without the keys that make them idempotent", () => {
    expect("error" in parseIngestEvent({ type: "message", connection_id: CONN, direction: "inbound", sender: { external_id: "1" } })).toBe(true);
    expect("error" in parseIngestEvent({ type: "action_result", connection_id: CONN })).toBe(true);
    expect("error" in parseIngestEvent({ type: "message", connection_id: "nope" })).toBe(true);
    expect("error" in parseIngestEvent({ type: "session_status", connection_id: CONN, status: "hacked" })).toBe(true);
    expect("error" in parseIngestEvent({ type: "whatever", connection_id: CONN })).toBe(true);
  });
  it("clamps a future timestamp to now", () => {
    const r = parseIngestEvent({ type: "action_result", connection_id: CONN, action_id: ACTION, ok: true, occurred_at: "2099-01-01T00:00:00Z" });
    expect("event" in r && Date.parse((r.event as { occurred_at: string }).occurred_at) <= Date.now() + 1000).toBe(true);
  });
});

describe("sequence steps on other channels", () => {
  const lead = { contact_name: "Dana Ortiz", company_name: "Quilt", contact_phone: "+1 917 555 0100", linkedin_url: "https://www.linkedin.com/in/dana-ortiz/", country: "US" };
  it("fills placeholders and drops unknown ones", () => {
    expect(renderChannelTemplate("Hi {{first_name}}, saw {{company}} {{mystery}}.", lead)).toBe("Hi Dana, saw Quilt.");
  });
  it("email stays on the email path", () => {
    expect(planChannelStep({ channel: "email" }, lead)).toEqual({ kind: "email" });
    expect(planChannelStep({ channel: null }, lead)).toEqual({ kind: "email" });
  });
  it("queues a WhatsApp message and a LinkedIn invite", () => {
    const wa = planChannelStep({ channel: "whatsapp", body_template: "Hi {{first_name}}" }, lead);
    expect(wa).toEqual({ kind: "action", channel: "whatsapp", actionKind: "whatsapp_message", body: "Hi Dana" });
    const li = planChannelStep({ channel: "linkedin_connect", body_template: "", channel_config: {} }, lead);
    expect(li).toEqual({ kind: "action", channel: "linkedin", actionKind: "linkedin_connect", body: null });
  });
  it("skips, with the email fallback when asked, if the lead can't be reached", () => {
    const r = planChannelStep({ channel: "whatsapp", body_template: "x", channel_config: { fallback_channel: "email" } }, { ...lead, contact_phone: null });
    expect(r).toEqual({ kind: "skip", reason: "The lead has no phone number WhatsApp can use", fallback: "email" });
    expect(planChannelStep({ channel: "linkedin_dm", body_template: "x" }, { ...lead, linkedin_url: null }).kind).toBe("skip");
  });
  it("refuses an invite note over LinkedIn's limit", () => {
    const r = planChannelStep({ channel: "linkedin_connect", body_template: "a".repeat(LINKEDIN_NOTE_MAX + 1) }, lead);
    expect(r.kind).toBe("skip");
  });
});

describe("channel reply triage", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  it("separates stop, later, no and a real reply", () => {
    expect(channelReplyTriage("STOP", now).triage).toBe("unsubscribe");
    expect(channelReplyTriage("no thanks", now).triage).toBe("hard_no");
    expect(channelReplyTriage("Sounds good, call me Thursday", now).triage).toBe("reply");
    const later = channelReplyTriage("Not right now, reach out in March", now);
    expect(later.triage).toBe("soft_no");
    expect(later.checkBackAt).toBe("2027-03-01T14:00:00.000Z");
  });
  it("puts a named month in the future", () => {
    expect(monthNamed("try me in december", now)).toBe("2027-12-01T14:00:00.000Z");
    expect(monthNamed("nothing here", now)).toBeNull();
  });

  it("treats a clear opt-out as unsubscribe", () => {
    for (const body of [
      "STOP",
      "Stop.",
      "unsubscribe",
      "Please stop messaging me",
      "stop texting me",
      "Please stop sending these",
      "remove me",
      "leave me alone",
      "don't message me",
      "do not contact me",
      "opt out",
      "STOPALL",
    ]) {
      expect(channelReplyTriage(body, now).triage, body).toBe("unsubscribe");
    }
  });

  it("does not treat a usable reply that mentions stop as an opt-out", () => {
    for (const body of [
      "Sure, stop by Thursday",
      "Please don't stop sending these",
      "Can you stop by our office Tuesday?",
      "Don't stop the trial, we want to continue",
      "Yes, send the contract",
      "This looks great, let's talk",
      "Sounds good, call me Thursday",
    ]) {
      expect(channelReplyTriage(body, now).label, body).toBe("reply");
    }
  });

  it("treats a clear decline as a hard no", () => {
    for (const body of [
      "no thanks",
      "No thank you",
      "not interested",
      "we're good",
      "we're all set",
      "pass on this",
      "Thanks, but no thanks",
    ]) {
      expect(channelReplyTriage(body, now).triage, body).toBe("hard_no");
    }
  });

  it("does not treat a positive sentence that shares those words as a hard no", () => {
    for (const body of [
      "We're good to go, send the contract",
      "No thanks needed, happy to chat",
      "We're good for a call next week",
      "We're all set to sign, send the contract",
    ]) {
      expect(channelReplyTriage(body, now).label, body).toBe("reply");
    }
  });
});

describe("a hard no does not move a late pipeline stage", () => {
  it("moves only the early stages ingest already treats as open", () => {
    expect([...CHANNEL_REPLIED_FROM]).toEqual(["new", "contacted", "no_response"]);
    expect([...CHANNEL_NOT_INTERESTED_FROM]).toEqual(["new", "contacted", "no_response", "replied"]);
    for (const stage of CHANNEL_NOT_INTERESTED_FROM) {
      expect(notInterestedStage("unsubscribe", stage)).toBe("not_interested");
      expect(notInterestedStage("not_interested", stage)).toBe("not_interested");
    }
    for (const stage of ["meeting_booked", "qualified", "won", "lost", "bounced"]) {
      expect(notInterestedStage("unsubscribe", stage), stage).toBeNull();
      expect(notInterestedStage("not_interested", stage), stage).toBeNull();
    }
    expect(notInterestedStage("reply", "new")).toBeNull();
    expect(notInterestedStage("later", "contacted")).toBeNull();
  });
});

describe("an owner pause survives gateway status", () => {
  const base = { channel: "whatsapp" as const, recordedGateway: null };

  it("keeps paused through every gateway status, including active", () => {
    for (const incoming of ["active", "restricted", "logged_out", "awaiting_qr", "pending_verification", "error"] as const) {
      const decision = applySessionStatus({ ...base, current: "paused", incoming, detail: null });
      expect(decision.status, incoming).toBe("paused");
      expect(decision.ignore, incoming).toBe(false);
    }
  });

  it("records a problem and alerts once, then a later active still does not resume", () => {
    const loggedOut = applySessionStatus({ ...base, current: "paused", incoming: "logged_out", detail: "phone signed out" });
    expect(loggedOut.status_detail).toContain("[gateway:logged_out]");
    expect(loggedOut.alert).toBe(true);
    expect(gatewayStatusFromDetail(loggedOut.status_detail)).toBe("logged_out");

    const again = applySessionStatus({
      ...base, current: "paused", incoming: "logged_out", detail: "phone signed out", recordedGateway: "logged_out",
    });
    expect(again.alert).toBe(false);

    const recovered = applySessionStatus({
      ...base, current: "paused", incoming: "active", detail: null, recordedGateway: "logged_out",
    });
    expect(recovered.status).toBe("paused");
    expect(recovered.status_detail).toBeNull();
    expect(resumeStatusAfterPause(recovered.status_detail)).toBe("active");
  });

  it("does not resume into active when the gateway reported a session that cannot send", () => {
    expect(resumeStatusAfterPause("[gateway:logged_out] signed out")).toBe("logged_out");
    expect(resumeStatusAfterPause("[gateway:restricted] limited")).toBe("restricted");
    expect(resumeStatusAfterPause("[gateway:error] boom")).toBe("error");
    expect(resumeStatusAfterPause("[gateway:awaiting_qr] scan")).toBe("awaiting_qr");
    expect(resumeStatusAfterPause("[gateway:pending_verification] pin")).toBe("pending_verification");
    expect(resumeStatusAfterPause(null)).toBe("active");
    expect(resumeStatusAfterPause("Paused by you")).toBe("active");
  });

  it("leaves a disconnected account alone and still applies a status when it is not paused", () => {
    expect(applySessionStatus({ ...base, current: "disconnected", incoming: "active", detail: null }).ignore).toBe(true);
    const restricted = applySessionStatus({ ...base, current: "active", incoming: "restricted", detail: "limited" });
    expect(restricted.status).toBe("restricted");
    expect(restricted.alert).toBe(true);
    expect(restricted.status_detail).toBe("limited");
  });

  it("records a gateway disconnect while paused as logged out, without freeing the slot", () => {
    const dropped = applySessionStatus({ ...base, current: "paused", incoming: "disconnected", detail: null });
    expect(dropped.status).toBe("paused");
    expect(gatewayStatusFromDetail(dropped.status_detail)).toBe("logged_out");
    expect(connectionHoldsPlanSlot("paused")).toBe(true);
    expect(connectionHoldsPlanSlot("error")).toBe(true);
    expect(connectionHoldsPlanSlot(failedStartStatus())).toBe(false);
  });
});

describe("a manual send is idempotent while it is in flight", () => {
  const row = (over: Partial<ManualSendRow>): ManualSendRow => ({
    id: "a",
    status: "queued",
    kind: "whatsapp_message",
    body_text: "Hello",
    source: "manual",
    idempotency_key: null,
    ...over,
  });

  it("returns the in-flight row for the same body and ignores a finished one", () => {
    expect(matchingManualSend([row({})], { kind: "whatsapp_message", body: "Hello", idempotencyKey: null })?.id).toBe("a");
    expect(matchingManualSend([row({ status: "sent" })], { kind: "whatsapp_message", body: "Hello", idempotencyKey: null })).toBeNull();
    expect(matchingManualSend([row({ body_text: "Other" })], { kind: "whatsapp_message", body: "Hello", idempotencyKey: null })).toBeNull();
    expect(matchingManualSend([row({ source: "sequence" })], { kind: "whatsapp_message", body: "Hello", idempotencyKey: null })).toBeNull();
    expect(matchingManualSend([row({ kind: "linkedin_dm" })], { kind: "whatsapp_message", body: "Hello", idempotencyKey: null })).toBeNull();
  });

  it("returns the original action for the same client key after it has been sent", () => {
    const sent = row({ status: "sent", idempotency_key: "click-1", body_text: "Hello" });
    expect(matchingManualSend([sent], { kind: "linkedin_dm", body: "Changed", idempotencyKey: "click-1" })?.id).toBe("a");
  });

  it("recognises the unique-violation the insert race raises", () => {
    expect(isUniqueViolation({ code: "23505", message: "duplicate key" })).toBe(true);
    expect(isUniqueViolation({ message: "duplicate key value violates unique constraint" })).toBe(true);
    expect(isUniqueViolation({ code: "23514", message: "check" })).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
  });
});

describe("a sent action can repair a missing conversation row", () => {
  it("writes the message before treating a sent action as a duplicate", () => {
    expect(planActionResult("sent", true, "whatsapp_message")).toEqual({ kind: "repair_sent_message" });
    expect(planActionResult("sent", true, "linkedin_profile_view")).toEqual({ kind: "duplicate_terminal" });
    expect(planActionResult("claimed", true, "linkedin_dm")).toEqual({ kind: "record_sent", writeMessage: true });
    expect(planActionResult("sending", true, "linkedin_profile_view")).toEqual({ kind: "record_sent", writeMessage: false });
    expect(planActionResult("claimed", false, "whatsapp_message")).toEqual({ kind: "fail" });
    expect(planActionResult("failed", true, "whatsapp_message")).toEqual({ kind: "duplicate_terminal" });
    expect(planActionResult("cancelled", false, "linkedin_dm")).toEqual({ kind: "duplicate_terminal" });
  });

  it("retries onto the same external id when the gateway omitted one", () => {
    expect(sentMessageExternalId(ACTION, null)).toBe(`action:${ACTION}`);
    expect(sentMessageExternalId(ACTION, "  ")).toBe(`action:${ACTION}`);
    expect(sentMessageExternalId(ACTION, "wamid.1")).toBe("wamid.1");
  });
});

describe("auto-created leads", () => {
  it("always has the NOT NULL columns leads needs", () => {
    const wa = autoCreatedLead("whatsapp", "owner", { external_id: "19175550100" });
    expect(wa.contact_name).toBe("+19175550100");
    expect(wa.company_name).toBe("");
    const li = autoCreatedLead("linkedin", "owner", { external_id: "urn:li:member:1" });
    expect(li.contact_name).toBe("LinkedIn contact");
  });
});

describe("wiring", () => {
  const read = (p: string) => readFileSync(p, "utf8");
  it("ingest is signed, not JWT-gated, and never logs bodies", () => {
    expect(read("supabase/config.toml")).toMatch(/\[functions\.channel-events-ingest\][\s\S]*?verify_jwt = false/);
    const ingest = read("supabase/functions/channel-events-ingest/index.ts");
    expect(ingest).toContain("verifyGatewaySignature");
    expect(ingest).toContain("apply_reply_to_sequence");
  });
  it("connect never stores or logs a LinkedIn password", () => {
    const src = read("supabase/functions/channel-connect/index.ts");
    expect(src).not.toMatch(/console\.(log|error|warn)\([^)]*password/);
    expect(src).not.toMatch(/insert\([^)]*password/);
    expect(src).toContain("risk_not_accepted");
    expect(src).toContain("channel_limit_reached");
  });
  it("a failed start releases the slot and the sealed session", () => {
    const src = read("supabase/functions/channel-connect/index.ts");
    expect(src).toContain("releaseFailedStart");
    expect(src).toContain('from("channel_sessions").delete()');
    expect(src).toContain('from("channel_proxies").delete()');
    expect(src).not.toContain('status: "error"');
    expect(src).toContain("resumeStatusAfterPause");
  });
  it("process-sequence-step routes non-email steps to channel_actions", () => {
    const src = read("supabase/functions/process-sequence-step/index.ts");
    expect(src).toContain("planChannelStep(nextStep");
    expect(src).toContain("channel_action_has_consent");
  });
  it("dispatch-agent-events handles channel replies", () => {
    const src = read("supabase/functions/dispatch-agent-events/index.ts");
    expect(src).toContain('ev.kind === "channel_reply_received"');
    expect(src).toContain("CHANNEL_NOT_INTERESTED_FROM");
  });
  it("ingest repairs a sent message and keeps an owner pause", () => {
    const src = read("supabase/functions/channel-events-ingest/index.ts");
    expect(src).toContain("planActionResult");
    expect(src).toContain("if (error) throw new Error(`channel_messages: ${error.message}`)");
    expect(src).toContain("applySessionStatus");
    expect(src).toContain("CHANNEL_REPLIED_FROM");
  });
  it("manual sends dedupe on the in-flight unique indexes", () => {
    const src = read("supabase/functions/channel-send/index.ts");
    expect(src).toContain("matchingManualSend");
    expect(src).toContain("isUniqueViolation");
    expect(src).toContain("idempotency_key");
    const sql = read("drizzle/migrations/0147_channel_send_idempotency.sql");
    expect(sql).toContain("channel_actions_manual_inflight_key");
    expect(sql).toContain("channel_actions_idempotency_key");
    const journal = read("drizzle/migrations/meta/_journal.json");
    expect(journal).toContain("0147_channel_send_idempotency");
  });
});

import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import {
  signGatewayBody,
  verifyGatewaySignature,
  MAX_SKEW_MS,
} from "../../supabase/functions/_shared/channel-gateway";
import {
  channelReplyTriage,
  monthNamed,
  parseIngestEvent,
  planChannelStep,
  renderChannelTemplate,
  LINKEDIN_NOTE_MAX,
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
  it("process-sequence-step routes non-email steps to channel_actions", () => {
    const src = read("supabase/functions/process-sequence-step/index.ts");
    expect(src).toContain("planChannelStep(nextStep");
    expect(src).toContain("channel_action_has_consent");
  });
  it("dispatch-agent-events handles channel replies", () => {
    expect(read("supabase/functions/dispatch-agent-events/index.ts")).toContain('ev.kind === "channel_reply_received"');
  });
});

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import {
  cloudWebhookEvents,
  inboundText,
  normalizeTemplate,
  parseCloudSession,
  validPhoneNumberId,
  verifyMetaSignature,
  webhookUrl,
} from "../../supabase/functions/_shared/whatsapp-cloud.ts";
import {
  CloudApiAdapter,
  classifyCloudError,
  parseCloudCredentials,
  templatePayload,
} from "../../services/channel-gateway/src/whatsapp/cloud.ts";

const read = (p: string) => readFileSync(p, "utf8");
const CONN = "11111111-2222-3333-4444-555555555555";

const session = JSON.stringify({
  kind: "whatsapp_cloud",
  phone_number_id: "1234567890",
  access_token: "EAAG-test-token-xxxxxxxxxxxxxxxx",
  app_secret: "0123456789abcdef0123",
  verify_token: "vt",
  template_name: "intro_message",
  template_language: "en_US",
  template_param: "first_name",
});

describe("WhatsApp Cloud API webhook", () => {
  const payload = {
    object: "whatsapp_business_account",
    entry: [{
      changes: [{
        field: "messages",
        value: {
          metadata: { phone_number_id: "1234567890" },
          contacts: [{ wa_id: "15551234567", profile: { name: "Dana" } }],
          messages: [
            { from: "15551234567", id: "wamid.A", timestamp: "1700000000", type: "text", text: { body: "Sounds good" } },
            { from: "15551234567", id: "wamid.B", timestamp: "1700000001", type: "reaction", reaction: { emoji: "👍" } },
            { from: "15551234567", id: "wamid.C", timestamp: "1700000002", type: "image", image: { caption: "here" } },
          ],
          statuses: [
            { id: "wamid.OUT", status: "read", timestamp: "1700000003" },
            { id: "wamid.OUT2", status: "delivered", timestamp: "1700000003" },
          ],
        },
      }, {
        field: "messages",
        value: { metadata: { phone_number_id: "999" }, messages: [{ from: "15550000000", id: "x", type: "text", text: { body: "other number" } }] },
      }],
    }],
  };

  it("turns messages into inbound events on the same thread id as WhatsApp Web", () => {
    const events = cloudWebhookEvents(CONN, "1234567890", payload);
    const msgs = events.filter((e) => e.type === "message");
    expect(msgs.map((m) => m.external_message_id)).toEqual(["wamid.A", "wamid.C"]);
    expect(msgs[0]).toMatchObject({
      direction: "inbound",
      external_thread_id: "15551234567@s.whatsapp.net",
      body_text: "Sounds good",
      sender: { external_id: "15551234567", phone_e164: "+15551234567", display_name: "Dana" },
      occurred_at: new Date(1700000000 * 1000).toISOString(),
    });
    expect(msgs[1]).toMatchObject({ body_text: "here", attachments: [{ type: "image" }] });
  });

  it("keeps read receipts, drops other statuses and other numbers' messages", () => {
    const events = cloudWebhookEvents(CONN, "1234567890", payload);
    expect(events.filter((e) => e.type === "read_receipt").map((e) => e.external_message_id)).toEqual(["wamid.OUT"]);
    expect(events.some((e) => e.external_message_id === "x")).toBe(false);
  });

  it("skips reactions and system messages", () => {
    expect(inboundText({ type: "reaction" })).toBeNull();
    expect(inboundText({ type: "system" })).toBeNull();
    expect(inboundText({ type: "button", button: { text: "Yes" } })?.body).toBe("Yes");
  });

  it("checks Meta's signature with the account's own app secret", async () => {
    const body = JSON.stringify(payload);
    const good = "sha256=" + createHmac("sha256", "0123456789abcdef0123").update(body).digest("hex");
    expect(await verifyMetaSignature("0123456789abcdef0123", body, good)).toBe(true);
    expect(await verifyMetaSignature("another-app-secret-123", body, good)).toBe(false);
    expect(await verifyMetaSignature("0123456789abcdef0123", body + " ", good)).toBe(false);
    expect(await verifyMetaSignature("0123456789abcdef0123", body, null)).toBe(false);
  });

  it("validates ids and templates", () => {
    expect(validPhoneNumberId("1234567890")).toBe(true);
    expect(validPhoneNumberId("12a")).toBe(false);
    expect(normalizeTemplate("", "")).toEqual({ ok: true, name: null, language: null });
    expect(normalizeTemplate("intro_message", "")).toEqual({ ok: true, name: "intro_message", language: "en_US" });
    expect(normalizeTemplate("Intro Message", "en")).toMatchObject({ ok: false });
    expect(normalizeTemplate("intro", "english")).toMatchObject({ ok: false });
  });

  it("reads a sealed session and builds the per-account URL", () => {
    expect(parseCloudSession(session)?.template_param).toBe("first_name");
    expect(parseCloudSession('{"kind":"li_at"}')).toBeNull();
    expect(webhookUrl("https://x.supabase.co/", CONN)).toBe(`https://x.supabase.co/functions/v1/channel-whatsapp-cloud-webhook?c=${CONN}`);
  });
});

describe("WhatsApp Cloud API sender (gateway)", () => {
  const action = { id: "a1", user_id: "u", lead_id: "l", connection_id: CONN, kind: "whatsapp_message" as const, body_text: "Hi Dana", source: "sequence" };
  const target = { whatsapp_jid: "15551234567@s.whatsapp.net", first_name: "Dana" };

  function adapter(responses: { status: number; body: unknown }[]) {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const emitted: Record<string, unknown>[] = [];
    const http = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      const r = responses.shift()!;
      return new Response(JSON.stringify(r.body), { status: r.status });
    }) as unknown as typeof fetch;
    const a = new CloudApiAdapter({
      conn: { id: CONN, user_id: "u", channel: "whatsapp", provider: "whatsapp_cloud", status: "active", sign_in_method: "cloud_api", external_account_id: null, display_name: null, proxy_id: null, timezone: "UTC" },
      proxy: null,
      session,
      saveSession: async () => undefined,
      emit: (e) => emitted.push(e),
    }, http);
    return { a, calls, emitted };
  }

  it("sends text and returns Meta's message id", async () => {
    const { a, calls } = adapter([{ status: 200, body: { messages: [{ id: "wamid.S" }] } }]);
    await a.start();
    expect(a.ready).toBe(true);
    const r = await a.perform(action, target);
    expect(r).toEqual({ ok: true, external_message_id: "wamid.S", external_thread_id: "15551234567@s.whatsapp.net" });
    expect(calls[0].url).toContain("/1234567890/messages");
    expect(calls[0].body).toMatchObject({ to: "15551234567", type: "text", text: { body: "Hi Dana" } });
  });

  it("falls back to the template outside the 24-hour window", async () => {
    const { a, calls } = adapter([
      { status: 400, body: { error: { code: 131047, message: "Re-engagement message" } } },
      { status: 200, body: { messages: [{ id: "wamid.T" }] } },
    ]);
    await a.start();
    const r = await a.perform(action, target);
    expect(r.ok).toBe(true);
    expect(calls[1].body).toMatchObject({
      type: "template",
      template: { name: "intro_message", language: { code: "en_US" }, components: [{ type: "body", parameters: [{ type: "text", text: "Dana" }] }] },
    });
  });

  it("logs the account out when Meta refuses the token", async () => {
    const { a, emitted } = adapter([{ status: 401, body: { error: { code: 190, message: "expired" } } }]);
    await a.start();
    const r = await a.perform(action, target);
    expect(r.ok).toBe(false);
    expect(emitted).toContainEqual(expect.objectContaining({ type: "session_status", status: "logged_out" }));
  });

  it("explains the 24-hour rule when no template is set", async () => {
    const noTemplate = JSON.stringify({ ...JSON.parse(session), template_name: null });
    const creds = parseCloudCredentials(noTemplate);
    expect(creds?.template_name).toBeNull();
    expect(classifyCloudError(131047)).toBe("reengagement");
    expect(classifyCloudError(368)).toBe("restricted");
    expect(templatePayload("1555", { ...creds!, template_name: "t", template_param: "none" }, null).template).not.toHaveProperty("components");
  });
});

describe("WhatsApp Cloud API wiring", () => {
  it("adds the sign-in method in migration 0160 and the journal", () => {
    const sql = read("drizzle/migrations/0160_whatsapp_cloud_api.sql");
    expect(sql).toMatch(/'cloud_api'/);
    const tags = JSON.parse(read("drizzle/migrations/meta/_journal.json")).entries.map((e: { tag: string }) => e.tag);
    expect(tags).toContain("0160_whatsapp_cloud_api");
  });

  it("lets Meta call the webhook without a JWT", () => {
    expect(read("supabase/config.toml")).toMatch(/\[functions\.channel-whatsapp-cloud-webhook\][\s\S]*?verify_jwt = false/);
  });

  it("routes whatsapp_cloud rows to the Cloud API adapter", () => {
    expect(read("services/channel-gateway/src/supervisor.ts")).toMatch(/provider === "whatsapp_cloud"\) return new CloudApiAdapter/);
  });
});

// WhatsApp through Meta's official Cloud API (MULTICHANNEL_SPEC.md D5, phase 3).
//
// The second WhatsApp provider, next to the WhatsApp Web (Baileys) sign-in.
// The customer brings their own Meta app: a phone number ID, a permanent
// access token and the app secret. Those are sealed into channel_sessions
// like any other session, so only the gateway (sending) and the webhook
// (receiving) ever open them.
//
// Pure helpers only: shared by channel-connect, the webhook and the tests.

export const GRAPH_VERSION = "v21.0";
export const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

export type TemplateParam = "none" | "first_name";

export interface CloudSession {
  kind: "whatsapp_cloud";
  phone_number_id: string;
  access_token: string;
  app_secret: string;
  verify_token: string;
  template_name: string | null;
  template_language: string | null;
  template_param: TemplateParam;
}

const PHONE_ID = /^\d{5,30}$/;
const TEMPLATE_NAME = /^[a-z0-9_]{1,512}$/;
const TEMPLATE_LANG = /^[a-z]{2,3}(_[A-Z]{2})?$/;

export function validPhoneNumberId(v: string): boolean {
  return PHONE_ID.test(v.trim());
}

/** Meta template names are lower case with underscores; languages look like en or en_US. */
export function normalizeTemplate(name: string | null | undefined, language: string | null | undefined):
  { ok: true; name: string | null; language: string | null } | { ok: false; error: string } {
  const n = (name ?? "").trim();
  const l = (language ?? "").trim();
  if (!n) return { ok: true, name: null, language: null };
  if (!TEMPLATE_NAME.test(n)) return { ok: false, error: "A template name uses lower-case letters, digits and underscores, as Meta shows it" };
  const lang = l || "en_US";
  if (!TEMPLATE_LANG.test(lang)) return { ok: false, error: "The template language looks like en or en_US" };
  return { ok: true, name: n, language: lang };
}

export function parseCloudSession(plaintext: string): CloudSession | null {
  try {
    const s = JSON.parse(plaintext) as Partial<CloudSession>;
    if (s?.kind !== "whatsapp_cloud" || !s.phone_number_id || !s.access_token || !s.app_secret || !s.verify_token) return null;
    return {
      kind: "whatsapp_cloud",
      phone_number_id: String(s.phone_number_id),
      access_token: String(s.access_token),
      app_secret: String(s.app_secret),
      verify_token: String(s.verify_token),
      template_name: s.template_name ? String(s.template_name) : null,
      template_language: s.template_language ? String(s.template_language) : null,
      template_param: s.template_param === "first_name" ? "first_name" : "none",
    };
  } catch {
    return null;
  }
}

/** A long random token for Meta's webhook check, hex. */
export function newVerifyToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function webhookUrl(supabaseUrl: string, connectionId: string): string {
  return `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/channel-whatsapp-cloud-webhook?c=${connectionId}`;
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** X-Hub-Signature-256: "sha256=" + hex HMAC-SHA256 of the raw body with the app secret. */
export async function verifyMetaSignature(appSecret: string, rawBody: string, header: string | null): Promise<boolean> {
  if (!appSecret || !header) return false;
  const given = header.trim().toLowerCase();
  if (!given.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  const hex = Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
  return constantTimeEqual(`sha256=${hex}`, given);
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? v as Json : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const s = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

const MEDIA_TYPES = new Set(["image", "video", "audio", "document", "sticker"]);

/** The text a person reads for one inbound Cloud API message, or null to skip it. */
export function inboundText(m: Json): { body: string | null; attachments: { type: string; name?: string }[] } | null {
  const type = s(m.type);
  if (!type) return null;
  if (type === "text") return { body: s(obj(m.text).body), attachments: [] };
  if (type === "button") return { body: s(obj(m.button).text), attachments: [] };
  if (type === "interactive") {
    const i = obj(m.interactive);
    const reply = obj(i.button_reply ?? i.list_reply);
    return { body: s(reply.title), attachments: [] };
  }
  if (MEDIA_TYPES.has(type)) {
    const media = obj(m[type]);
    return {
      body: s(media.caption),
      attachments: [{ type, ...(s(media.filename) ? { name: s(media.filename)! } : {}) }],
    };
  }
  if (type === "location") return { body: "[location]", attachments: [] };
  if (type === "contacts") return { body: "[contact card]", attachments: [] };
  // reaction, system, unsupported, order...: nothing a sequence should treat as a reply.
  return null;
}

export interface CloudEvent {
  type: "message" | "read_receipt";
  connection_id: string;
  [key: string]: unknown;
}

/**
 * Meta's webhook payload, turned into the events channel-events-ingest takes.
 * Only changes for this connection's own phone number are used; anything
 * for another number on the same app is ignored.
 */
export function cloudWebhookEvents(connectionId: string, phoneNumberId: string, payload: unknown): CloudEvent[] {
  const events: CloudEvent[] = [];
  for (const entry of arr(obj(payload).entry)) {
    for (const change of arr(obj(entry).changes)) {
      const c = obj(change);
      if (c.field !== "messages") continue;
      const value = obj(c.value);
      if (s(obj(value.metadata).phone_number_id) !== phoneNumberId) continue;
      const names = new Map<string, string>();
      for (const contact of arr(value.contacts)) {
        const k = obj(contact);
        const id = s(k.wa_id);
        const name = s(obj(k.profile).name);
        if (id && name) names.set(id, name);
      }
      for (const raw of arr(value.messages)) {
        const m = obj(raw);
        const from = (s(m.from) ?? "").replace(/\D/g, "");
        const id = s(m.id);
        if (!from || !id || from.length < 8 || from.length > 15) continue;
        const text = inboundText(m);
        if (!text) continue;
        const ts = Number(m.timestamp);
        events.push({
          type: "message",
          connection_id: connectionId,
          direction: "inbound",
          external_thread_id: `${from}@s.whatsapp.net`,
          external_message_id: id,
          sender: { external_id: from, phone_e164: `+${from}`, display_name: names.get(from) ?? null },
          body_text: text.body,
          attachments: text.attachments,
          occurred_at: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000).toISOString() : new Date().toISOString(),
        });
      }
      for (const raw of arr(value.statuses)) {
        const st = obj(raw);
        const id = s(st.id);
        if (id && st.status === "read") {
          const ts = Number(st.timestamp);
          events.push({
            type: "read_receipt",
            connection_id: connectionId,
            external_message_id: id,
            occurred_at: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000).toISOString() : new Date().toISOString(),
          });
        }
      }
    }
  }
  return events;
}

/** Meta error codes the sender treats specially. */
export const CLOUD_ERRORS = {
  /** Outside the 24-hour customer service window: a template is required. */
  reengagement: new Set([131047]),
  /** The token no longer works. */
  auth: new Set([190, 102, 10]),
  /** Meta blocked or restricted the number. */
  restricted: new Set([368, 131031, 130497]),
} as const;

import type { ActionResult, ActionTarget, AdapterContext, ChannelActionRecord, ChannelAdapter } from "../adapters/types.ts";
import { jidDigits } from "./jid.ts";
import { log } from "../log.ts";

/**
 * WhatsApp through Meta's official Cloud API (MULTICHANNEL_SPEC.md D5).
 *
 * No socket and no browser: the session is the customer's own Meta
 * credentials (sealed by channel-connect), and a send is one HTTPS call.
 * Replies come in through the channel-whatsapp-cloud-webhook edge function,
 * not through here. The supervisor still leases the account, so hours, daily
 * caps, the human pacing and the last sendable check apply exactly as they
 * do for WhatsApp Web.
 *
 * Meta lets a business send free text only within 24 hours of the person's
 * last message. Outside that window a send needs an approved template; when
 * the account has one set, the sender falls back to it.
 */
export const GRAPH_BASE = "https://graph.facebook.com/v21.0";

export interface CloudCredentials {
  phone_number_id: string;
  access_token: string;
  template_name: string | null;
  template_language: string | null;
  template_param: "none" | "first_name";
}

export function parseCloudCredentials(plaintext: string | null): CloudCredentials | null {
  if (!plaintext) return null;
  try {
    const s = JSON.parse(plaintext) as Record<string, unknown>;
    if (s.kind !== "whatsapp_cloud" || typeof s.phone_number_id !== "string" || typeof s.access_token !== "string") return null;
    return {
      phone_number_id: s.phone_number_id,
      access_token: s.access_token,
      template_name: typeof s.template_name === "string" && s.template_name ? s.template_name : null,
      template_language: typeof s.template_language === "string" && s.template_language ? s.template_language : null,
      template_param: s.template_param === "first_name" ? "first_name" : "none",
    };
  } catch {
    return null;
  }
}

export type CloudFailure = "reengagement" | "auth" | "restricted" | "other";

/** Which kind of Meta error this is (https://developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes). */
export function classifyCloudError(code: number | null | undefined): CloudFailure {
  if (code === 131047) return "reengagement";
  if (code === 190 || code === 102 || code === 10) return "auth";
  if (code === 368 || code === 131031 || code === 130497) return "restricted";
  return "other";
}

export function textPayload(to: string, body: string) {
  return { messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { preview_url: false, body } };
}

export function templatePayload(to: string, creds: CloudCredentials, firstName: string | null) {
  const name = (firstName ?? "").trim().split(/\s+/)[0] || "there";
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "template",
    template: {
      name: creds.template_name,
      language: { code: creds.template_language ?? "en_US" },
      ...(creds.template_param === "first_name"
        ? { components: [{ type: "body", parameters: [{ type: "text", text: name }] }] }
        : {}),
    },
  };
}

type Fetch = typeof fetch;

export class CloudApiAdapter implements ChannelAdapter {
  readonly channel = "whatsapp" as const;
  private creds: CloudCredentials | null = null;

  constructor(private readonly ctx: AdapterContext, private readonly http: Fetch = fetch) {}

  get ready() {
    return this.creds != null;
  }

  async start(): Promise<{ pairing_code?: string | null }> {
    this.creds = parseCloudCredentials(this.ctx.session);
    if (!this.creds) {
      this.ctx.emit({
        type: "session_status", connection_id: this.ctx.conn.id, status: "error",
        detail: "The WhatsApp Business API details are missing. Connect the account again.",
      });
    }
    return {};
  }

  private async post(payload: unknown): Promise<{ ok: true; id: string | null } | { ok: false; code: number | null; message: string }> {
    const creds = this.creds!;
    try {
      const res = await this.http(`${GRAPH_BASE}/${encodeURIComponent(creds.phone_number_id)}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${creds.access_token}` },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(20_000),
      });
      const data = await res.json().catch(() => ({})) as {
        messages?: { id?: string }[];
        error?: { code?: number; message?: string; error_data?: { details?: string } };
      };
      if (res.ok) return { ok: true, id: data.messages?.[0]?.id ?? null };
      return {
        ok: false,
        code: typeof data.error?.code === "number" ? data.error.code : null,
        message: (data.error?.error_data?.details ?? data.error?.message ?? `Meta answered ${res.status}`).slice(0, 300),
      };
    } catch (e) {
      return { ok: false, code: null, message: e instanceof Error && e.name === "TimeoutError" ? "Meta did not answer in time" : "Meta could not be reached" };
    }
  }

  async perform(action: ChannelActionRecord, target: ActionTarget): Promise<ActionResult> {
    if (!this.creds) return { ok: false, error: "WhatsApp is not connected" };
    if (action.kind !== "whatsapp_message") return { ok: false, error: `WhatsApp can't do ${action.kind}` };
    const to = jidDigits(target.whatsapp_jid);
    if (!to) return { ok: false, error: "The lead has no WhatsApp number" };
    const text = (action.body_text ?? "").trim();
    if (!text) return { ok: false, error: "The message is empty" };

    let r = await this.post(textPayload(to, text));
    // Compare ok to a literal: the app builds without strictNullChecks, where !r.ok does not narrow the union.
    if (r.ok === false && classifyCloudError(r.code) === "reengagement") {
      if (!this.creds.template_name) {
        return {
          ok: false,
          error: "WhatsApp's official API only allows a free message within 24 hours of the lead's last message. Add an approved template to this account to start new conversations.",
        };
      }
      r = await this.post(templatePayload(to, this.creds, target.first_name ?? null));
    }
    if (r.ok === true) return { ok: true, external_message_id: r.id, external_thread_id: `${to}@s.whatsapp.net` };

    const kind = classifyCloudError(r.code);
    log.warn("cloud api send failed", { connection: this.ctx.conn.id, code: r.code, kind });
    if (kind === "auth") {
      this.ctx.emit({
        type: "session_status", connection_id: this.ctx.conn.id, status: "logged_out",
        detail: "Meta no longer accepts this access token. Add a new permanent token to reconnect.",
      });
      return { ok: false, error: "Meta no longer accepts the access token" };
    }
    if (kind === "restricted") return { ok: false, error: `Meta blocked the send: ${r.message}`, restricted: true };
    return { ok: false, error: r.message };
  }

  async flush() {}

  async stop() {
    this.creds = null;
  }
}

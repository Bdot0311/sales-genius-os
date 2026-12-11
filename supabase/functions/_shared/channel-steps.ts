/**
 * Pure helpers for multichannel part 2: how a sequence step becomes a
 * channel action, and how gateway events are checked before ingest writes
 * anything. Kept free of I/O so `bun test` covers them.
 */
import { actionKindForStepChannel, isStepChannel, type StepChannel } from "./sequence-steps.ts";
import { linkedinSlug, normalizePhone } from "./channel-identity.ts";

export const LINKEDIN_NOTE_MAX = 300;
export const CHANNEL_MESSAGE_MAX = 4000;
export const RISK_TERMS_VERSION = "2026-12-10";

export type ChannelLead = {
  contact_name?: string | null;
  company_name?: string | null;
  contact_phone?: string | null;
  linkedin_url?: string | null;
  country?: string | null;
};

/** First word of the contact's name, or an empty string. */
export function firstName(name: string | null | undefined): string {
  return String(name ?? "").trim().split(/\s+/)[0] ?? "";
}

/**
 * Fill {{first_name}}, {{name}}, {{company}} and {{company_name}} from the
 * lead. An unknown placeholder is left out rather than sent as braces.
 */
export function renderChannelTemplate(template: string | null | undefined, lead: ChannelLead): string {
  const values: Record<string, string> = {
    first_name: firstName(lead.contact_name),
    firstname: firstName(lead.contact_name),
    name: String(lead.contact_name ?? "").trim(),
    contact_name: String(lead.contact_name ?? "").trim(),
    company: String(lead.company_name ?? "").trim(),
    company_name: String(lead.company_name ?? "").trim(),
  };
  return String(template ?? "")
    .replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_m, key: string) => values[key.toLowerCase()] ?? "")
    .replace(/[ \t]+([,.!?])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export type ChannelStepPlan =
  | { kind: "email" }
  | {
      kind: "action";
      channel: "whatsapp" | "linkedin";
      actionKind: "whatsapp_message" | "linkedin_connect" | "linkedin_dm" | "linkedin_profile_view";
      body: string | null;
    }
  | { kind: "skip"; reason: string; fallback: "email" | null };

/** The connection channel a step channel needs. */
export function connectionChannelFor(step: StepChannel): "whatsapp" | "linkedin" | null {
  if (step === "email") return null;
  return step === "whatsapp" ? "whatsapp" : "linkedin";
}

/**
 * Decide what a due step does before any database write. Missing contact
 * details skip the step (and follow the email fallback when the step asks for
 * one) instead of holding the whole sequence.
 */
export function planChannelStep(
  step: { channel?: string | null; body_template?: string | null; channel_config?: unknown },
  lead: ChannelLead,
): ChannelStepPlan {
  const channel = isStepChannel(step.channel) ? step.channel : "email";
  if (channel === "email") return { kind: "email" };
  const config = (step.channel_config && typeof step.channel_config === "object")
    ? step.channel_config as Record<string, unknown>
    : {};
  const fallback = config.fallback_channel === "email" ? "email" as const : null;
  const conn = connectionChannelFor(channel)!;
  const actionKind = actionKindForStepChannel(channel) as Exclude<ReturnType<typeof actionKindForStepChannel>, null>;

  if (conn === "whatsapp" && !normalizePhone(lead.contact_phone, lead.country)) {
    return { kind: "skip", reason: "The lead has no phone number WhatsApp can use", fallback };
  }
  if (conn === "linkedin" && !linkedinSlug(lead.linkedin_url)) {
    return { kind: "skip", reason: "The lead has no LinkedIn profile URL", fallback };
  }

  if (actionKind === "linkedin_profile_view") return { kind: "action", channel: conn, actionKind, body: null };

  let body = renderChannelTemplate(step.body_template, lead);
  if (actionKind === "linkedin_connect") {
    if (config.send_without_note === true) body = "";
    if (body.length > LINKEDIN_NOTE_MAX) {
      return { kind: "skip", reason: `The invite note is over ${LINKEDIN_NOTE_MAX} characters`, fallback };
    }
    return { kind: "action", channel: conn, actionKind, body: body || null };
  }
  if (!body) return { kind: "skip", reason: "The step has no message text", fallback };
  if (body.length > CHANNEL_MESSAGE_MAX) {
    return { kind: "skip", reason: `The message is over ${CHANNEL_MESSAGE_MAX} characters`, fallback };
  }
  return { kind: "action", channel: conn, actionKind, body };
}

// ---------------------------------------------------------------------------
// Gateway events (NormalizedChannelEvent, spec §1.4)
// ---------------------------------------------------------------------------

export const CONNECTION_STATUSES = [
  "pending", "awaiting_qr", "pending_verification", "active", "paused",
  "restricted", "logged_out", "error", "disconnected",
] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

export type IngestEvent =
  | {
      type: "message";
      connection_id: string;
      direction: "inbound" | "outbound";
      message_kind: "message" | "connection_request" | "connection_accepted";
      external_thread_id: string | null;
      external_message_id: string;
      sender: { external_id: string; display_name: string | null; phone_e164: string | null; profile_url: string | null };
      body_text: string | null;
      attachments: { type: string; name?: string; size?: number }[];
      occurred_at: string;
      action_id: string | null;
    }
  | {
      type: "action_result";
      connection_id: string;
      action_id: string;
      ok: boolean;
      error: string | null;
      external_message_id: string | null;
      external_thread_id: string | null;
      occurred_at: string;
    }
  | {
      type: "session_status";
      connection_id: string;
      status: ConnectionStatus;
      detail: string | null;
      qr_payload: string | null;
      verification_kind: "email_pin" | "sms_pin" | "app_approval" | "captcha" | null;
      external_account_id: string | null;
      display_name: string | null;
    }
  | { type: "read_receipt"; connection_id: string; external_message_id: string; occurred_at: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: unknown, max = 500): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
const isoOrNow = (v: unknown): string => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  // A clock far in the future would sort a message above everything else.
  return Number.isFinite(t) && t <= Date.now() + 5 * 60_000 ? new Date(t).toISOString() : new Date().toISOString();
};

/** Validate one event from the gateway. Returns null with a reason when it is malformed. */
export function parseIngestEvent(raw: unknown): { event: IngestEvent } | { error: string } {
  if (!raw || typeof raw !== "object") return { error: "Event is not an object" };
  const e = raw as Record<string, unknown>;
  const connection_id = str(e.connection_id, 64);
  if (!connection_id || !UUID.test(connection_id)) return { error: "connection_id is missing" };

  switch (e.type) {
    case "message": {
      const direction = e.direction === "outbound" ? "outbound" : e.direction === "inbound" ? "inbound" : null;
      if (!direction) return { error: "direction must be inbound or outbound" };
      const external_message_id = str(e.external_message_id, 300);
      if (!external_message_id) return { error: "external_message_id is missing" };
      const s = (e.sender && typeof e.sender === "object") ? e.sender as Record<string, unknown> : {};
      const external_id = str(s.external_id, 300);
      if (!external_id) return { error: "sender.external_id is missing" };
      const kind = e.message_kind === "connection_request" || e.message_kind === "connection_accepted"
        ? e.message_kind
        : "message";
      const attachments = Array.isArray(e.attachments)
        ? e.attachments.slice(0, 20).map((a) => {
            const r = (a && typeof a === "object") ? a as Record<string, unknown> : {};
            return { type: str(r.type, 40) ?? "file", name: str(r.name, 200) ?? undefined, size: typeof r.size === "number" ? r.size : undefined };
          })
        : [];
      const action_id = str(e.action_id, 64);
      return {
        event: {
          type: "message",
          connection_id,
          direction,
          message_kind: kind,
          external_thread_id: str(e.external_thread_id, 300),
          external_message_id,
          sender: {
            external_id,
            display_name: str(s.display_name, 200),
            phone_e164: str(s.phone_e164, 40),
            profile_url: str(s.profile_url, 500),
          },
          body_text: typeof e.body_text === "string" ? e.body_text.slice(0, 20_000) : null,
          attachments,
          occurred_at: isoOrNow(e.occurred_at),
          action_id: action_id && UUID.test(action_id) ? action_id : null,
        },
      };
    }
    case "action_result": {
      const action_id = str(e.action_id, 64);
      if (!action_id || !UUID.test(action_id)) return { error: "action_id is missing" };
      return {
        event: {
          type: "action_result",
          connection_id,
          action_id,
          ok: e.ok === true,
          error: str(e.error, 500),
          external_message_id: str(e.external_message_id, 300),
          external_thread_id: str(e.external_thread_id, 300),
          occurred_at: isoOrNow(e.occurred_at),
        },
      };
    }
    case "session_status": {
      const status = CONNECTION_STATUSES.find((s) => s === e.status);
      if (!status) return { error: "status is not a connection status" };
      const vk = ["email_pin", "sms_pin", "app_approval", "captcha"].find((k) => k === e.verification_kind) as
        | "email_pin" | "sms_pin" | "app_approval" | "captcha" | undefined;
      return {
        event: {
          type: "session_status",
          connection_id,
          status,
          detail: str(e.detail, 300),
          qr_payload: str(e.qr_payload, 2000),
          verification_kind: vk ?? null,
          external_account_id: str(e.external_account_id, 300),
          display_name: str(e.display_name, 200),
        },
      };
    }
    case "read_receipt": {
      const external_message_id = str(e.external_message_id, 300);
      if (!external_message_id) return { error: "external_message_id is missing" };
      return { event: { type: "read_receipt", connection_id, external_message_id, occurred_at: isoOrNow(e.occurred_at) } };
    }
    default:
      return { error: "Unknown event type" };
  }
}

/** A connection status that needs the owner to act, so it gets an alert. */
export function statusNeedsOwner(status: ConnectionStatus): boolean {
  return status === "restricted" || status === "logged_out" || status === "error";
}

/** Plain words for a status, used in the alert and the app. */
export function statusSentence(channel: "whatsapp" | "linkedin", status: ConnectionStatus): string {
  const name = channel === "whatsapp" ? "WhatsApp" : "LinkedIn";
  switch (status) {
    case "restricted": return `${name} restricted this account, so sends on it are paused.`;
    case "logged_out": return `${name} signed this account out, so it needs to be connected again.`;
    case "error": return `The ${name} connection hit an error and stopped sending.`;
    default: return `${name} account is ${status.replace(/_/g, " ")}.`;
  }
}

// ---------------------------------------------------------------------------
// A first, rule-based read of a WhatsApp or LinkedIn reply. Short chat
// messages carry no headers to spot auto-replies by, so this only separates
// the answers that change what the sequence does: stop for good, try later,
// or a person talking. The inbox shows the label; the owner can change it.
// ---------------------------------------------------------------------------
export type ChannelReplyTriage = {
  label: "unsubscribe" | "not_interested" | "later" | "auto_reply" | "reply";
  triage: "unsubscribe" | "hard_no" | "soft_no" | "ooo" | "reply";
  checkBackAt: string | null;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** The first day of a month named in the text, in the future, as an ISO date. */
export function monthNamed(text: string, now = new Date()): string | null {
  const m = text.toLowerCase().match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/);
  if (!m) return null;
  const month = MONTHS.indexOf(m[1]);
  let year = now.getUTCFullYear();
  if (month <= now.getUTCMonth()) year += 1;
  return new Date(Date.UTC(year, month, 1, 14)).toISOString();
}

export function channelReplyTriage(body: string, now = new Date()): ChannelReplyTriage {
  const t = body.toLowerCase().replace(/\s+/g, " ").trim();
  if (/\b(stop|unsubscribe|remove me|don'?t (message|contact|text) me|leave me alone)\b/.test(t)) {
    return { label: "unsubscribe", triage: "unsubscribe", checkBackAt: null };
  }
  if (/\b(auto(matic)?[ -]?reply|out of (the )?office|on (vacation|holiday|leave) until)\b/.test(t)) {
    return { label: "auto_reply", triage: "ooo", checkBackAt: null };
  }
  if (/\b(not (right )?now|maybe later|reach out (again )?(in|next)|circle back|check back|try (me )?(again )?(in|next))\b/.test(t)) {
    const month = monthNamed(t, now);
    const quarter = /\bnext quarter\b/.test(t) ? new Date(now.getTime() + 90 * 86_400_000).toISOString() : null;
    const later = month ?? quarter ?? (/\bnext (month|year)\b/.test(t)
      ? new Date(now.getTime() + (/(year)/.test(t) ? 300 : 30) * 86_400_000).toISOString()
      : null);
    return { label: "later", triage: "soft_no", checkBackAt: later };
  }
  if (/\b(not interested|no thanks|no thank you|we'?re (all )?set|we'?re good|pass on this)\b/.test(t)) {
    return { label: "not_interested", triage: "hard_no", checkBackAt: null };
  }
  return { label: "reply", triage: "reply", checkBackAt: null };
}

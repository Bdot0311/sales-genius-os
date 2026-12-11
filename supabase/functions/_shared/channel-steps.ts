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
          // A PNG data URL of the QR code (about 3 to 8 KB), or the raw string.
          qr_payload: str(e.qr_payload, 16000),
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

/**
 * Statuses a gateway event must not promote an owner-paused account into.
 * Resume lands on one of these instead of `active` when the gateway reported
 * it while the account was paused: claim_channel_actions only sends for
 * `active`, so a logged-out or restricted session cannot start sending again
 * just because the owner clicked Resume.
 */
export const RESUME_HOLDS_GATEWAY: readonly ConnectionStatus[] = [
  "pending", "awaiting_qr", "pending_verification", "restricted", "logged_out", "error",
];

const GATEWAY_MARK = /\[gateway:([a-z_]+)\]/;

export function gatewayStatusFromDetail(detail: string | null | undefined): ConnectionStatus | null {
  const match = String(detail ?? "").match(GATEWAY_MARK);
  if (!match) return null;
  return CONNECTION_STATUSES.find((status) => status === match[1]) ?? null;
}

/** Human sentence with the gateway mark removed, for a status the owner now sees directly. */
export function gatewayDetailHuman(detail: string | null | undefined): string | null {
  const text = String(detail ?? "").replace(/\[gateway:[a-z_]+\]\s*/g, "").trim();
  return text || null;
}

/** status_detail while an owner pause is held. The mark is what Resume reads. */
export function formatGatewayDetail(
  status: ConnectionStatus,
  detail: string | null,
  channel: "whatsapp" | "linkedin",
): string {
  const human = detail?.trim() || statusSentence(channel, status);
  return `[gateway:${status}] ${human}`;
}

export type SessionStatusDecision = {
  /** Disconnected is the owner's choice. The gateway cannot write the row. */
  ignore: boolean;
  status: ConnectionStatus;
  status_detail: string | null;
  alert: boolean;
  /** Which gateway status the alert is about, when alert is set. */
  alertStatus: ConnectionStatus | null;
  qr: "set" | "clear";
  verification: "set" | "clear";
};

/**
 * What one gateway session_status does to a connection.
 *
 * An owner pause stays `paused` for every gateway status, including `active`.
 * Anything else used to be written over the pause, and the next `active`
 * event then passed claim_channel_actions's `c.status = 'active'` check, so
 * the account started sending again. The gateway's own state is kept in
 * status_detail, and a problem status still alerts, so a logout is visible
 * without ending the pause.
 */
export function applySessionStatus(input: {
  current: ConnectionStatus;
  incoming: ConnectionStatus;
  detail: string | null;
  channel: "whatsapp" | "linkedin";
  recordedGateway: ConnectionStatus | null;
}): SessionStatusDecision {
  if (input.current === "disconnected") {
    return {
      ignore: true, status: "disconnected", status_detail: null,
      alert: false, alertStatus: null, qr: "clear", verification: "clear",
    };
  }

  const qr = input.incoming === "awaiting_qr" ? "set" as const : "clear" as const;
  const verification = input.incoming === "pending_verification" ? "set" as const : "clear" as const;

  if (input.current === "paused") {
    // The gateway saying "disconnected" is the session dropping, not the
    // owner freeing the plan slot. Record it as logged out so Resume does
    // not turn sending back on and the row still counts as connected.
    const recorded: ConnectionStatus = input.incoming === "disconnected" || input.incoming === "paused"
      ? "logged_out"
      : input.incoming;
    if (recorded === "active") {
      return {
        ignore: false, status: "paused", status_detail: null,
        alert: false, alertStatus: null, qr: "clear", verification: "clear",
      };
    }
    const alert = statusNeedsOwner(recorded) && input.recordedGateway !== recorded;
    return {
      ignore: false,
      status: "paused",
      status_detail: formatGatewayDetail(recorded, input.detail, input.channel),
      alert,
      alertStatus: alert ? recorded : null,
      qr,
      verification,
    };
  }

  const alert = statusNeedsOwner(input.incoming) && input.current !== input.incoming;
  return {
    ignore: false,
    status: input.incoming,
    status_detail: input.detail,
    alert,
    alertStatus: alert ? input.incoming : null,
    qr,
    verification,
  };
}

/** Where Resume lands. A healthy or unknown gateway state starts sending; a problem state does not. */
export function resumeStatusAfterPause(statusDetail: string | null | undefined): ConnectionStatus {
  const gateway = gatewayStatusFromDetail(statusDetail);
  if (gateway && (RESUME_HOLDS_GATEWAY as readonly string[]).includes(gateway)) return gateway;
  return "active";
}

/**
 * A connect that never reached a live session. `error` still counts toward
 * the plan limit (only `disconnected` is excluded), which is how a gateway
 * 503 used to block a one-account plan until someone disconnected the row.
 */
export function failedStartStatus(): "disconnected" {
  return "disconnected";
}

export function connectionHoldsPlanSlot(status: string): boolean {
  return status !== "disconnected";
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

/**
 * Stages a channel reply may label `replied`. Ingest uses this so a meeting
 * or a won deal is not pulled backwards. `replied` itself is not in the list:
 * it is already there.
 */
export const CHANNEL_REPLIED_FROM = ["new", "contacted", "no_response"] as const;

/**
 * Stages an unsubscribe or a hard no may move to `not_interested`.
 * Includes `replied`, because ingest has just put an early lead there, and
 * excludes meeting_booked, qualified, won and lost.
 */
export const CHANNEL_NOT_INTERESTED_FROM = ["new", "contacted", "no_response", "replied"] as const;

export function notInterestedStage(
  label: ChannelReplyTriage["label"],
  stage: string,
): "not_interested" | null {
  if (label !== "unsubscribe" && label !== "not_interested") return null;
  return (CHANNEL_NOT_INTERESTED_FROM as readonly string[]).includes(stage) ? "not_interested" : null;
}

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

/**
 * A message that is an opt-out, not a sentence that happens to contain "stop".
 *
 * "Sure, stop by Thursday" and "Please don't stop sending these" used to
 * match `\bstop\b` and unsubscribe the lead. A bare STOP / unsubscribe, or
 * "stop messaging me", still does.
 */
function isOptOut(text: string): boolean {
  const bare = text.replace(/[!?.]+/g, "").replace(/\s+/g, " ").trim();
  if (/^(please\s+)?(stop|stop all|stopall|unsubscribe|opt out|opt-out|remove me|cancel|end|quit)(\s+please)?$/.test(bare)) {
    return true;
  }
  const negated = /\b(don'?t|do not|never)\s+stop\b/.test(text);
  if (/\bstop\s+(messaging|texting|text|contacting|emailing|calling|sending)\b/.test(text)) {
    return !negated;
  }
  if (/\b(unsubscribe|opt[\s-]?out|remove me|leave me alone|take me off)\b/.test(text)) {
    return !/\b(don'?t|do not)\s+(unsubscribe|opt[\s-]?out|remove me)\b/.test(text);
  }
  return /\b(don'?t|do not|never)\s+(message|contact|text|email|call)\s+me\b/.test(text);
}

/**
 * A decline, not a sentence that shares the words with one.
 *
 * "We're good to go, send the contract" and "No thanks needed, happy to chat"
 * used to match `we're good` and `no thanks`.
 */
function isHardNo(text: string): boolean {
  const bare = text.replace(/[!?.]+/g, "").replace(/\s+/g, " ").trim();
  if (/^(no thanks|no thank you|not interested|we'?re good|we are good|we'?re all set|we are all set|pass on this|not for us)$/.test(bare)) {
    return true;
  }
  if (/\bnot interested\b/.test(text) && !/\bnot interested,? but\b/.test(text)) return true;
  if (/\b(no thank you|not for us|no longer interested|we'?ll pass|we will pass)\b/.test(text)) return true;
  if (/\bpass on this\b/.test(text) && !/\bpass on this to\b/.test(text)) return true;
  if (/\bno thanks\b/.test(text) && !/\bno thanks needed\b/.test(text)) {
    if (/\b(happy to|let'?s|sounds good|love to|glad to)\b/.test(text)) return false;
    return true;
  }
  if (/\bwe'?re good to\b|\bwe are good to\b|\bwe'?re good (?:for|with|on)\b|\bwe are good (?:for|with|on)\b/.test(text)) {
    return false;
  }
  if (/\bwe'?re (?:all )?set to\b|\bwe are (?:all )?set to\b/.test(text)) return false;
  if (/\bwe'?re good\b|\bwe are good\b/.test(text)) {
    if (/\b(send|contract|go ahead|let'?s|sounds good)\b/.test(text)) return false;
    return true;
  }
  if (/\bwe'?re all set\b|\bwe are all set\b/.test(text)) return true;
  return false;
}

export function channelReplyTriage(body: string, now = new Date()): ChannelReplyTriage {
  const t = body.toLowerCase().replace(/\s+/g, " ").trim();
  if (isOptOut(t)) {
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
  if (isHardNo(t)) {
    return { label: "not_interested", triage: "hard_no", checkBackAt: null };
  }
  return { label: "reply", triage: "reply", checkBackAt: null };
}

// ---------------------------------------------------------------------------
// Manual sends. A double click inserts two queued rows and the lead gets the
// same WhatsApp or LinkedIn message twice. The in-flight statuses are the
// window: a clock cannot be a partial unique index (now() is not immutable),
// and once the first action has left these statuses the same text may be
// queued again. An idempotency key matches in any status, so a client retry
// after the send still returns the original row.
// ---------------------------------------------------------------------------

export const IN_FLIGHT_SEND_STATUSES = ["queued", "claimed", "sending"] as const;
export const MANUAL_SEND_SOURCES = ["manual", "inbox_reply"] as const;

export type ManualSendRow = {
  id: string;
  status: string;
  kind: string;
  body_text: string | null;
  source: string;
  idempotency_key: string | null;
};

export function matchingManualSend(
  rows: readonly ManualSendRow[],
  incoming: { kind: string; body: string | null; idempotencyKey: string | null },
): ManualSendRow | null {
  if (incoming.idempotencyKey) {
    const byKey = rows.find((row) => row.idempotency_key === incoming.idempotencyKey);
    if (byKey) return byKey;
  }
  const body = incoming.body ?? "";
  return rows.find((row) =>
    (IN_FLIGHT_SEND_STATUSES as readonly string[]).includes(row.status)
    && (MANUAL_SEND_SOURCES as readonly string[]).includes(row.source)
    && row.kind === incoming.kind
    && (row.body_text ?? "") === body
  ) ?? null;
}

export function isUniqueViolation(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "23505" || /23505|duplicate key/i.test(error.message ?? "");
}

// ---------------------------------------------------------------------------
// A finished send. Marking the action `sent` and then ignoring a failed
// channel_messages upsert lost the message: the gateway's retry saw `sent`
// and returned duplicate before writing it. The message is written for a
// fresh success and again when the action is already `sent`.
// ---------------------------------------------------------------------------

export type ActionResultPlan =
  | { kind: "duplicate_terminal" }
  | { kind: "repair_sent_message" }
  | { kind: "fail" }
  | { kind: "record_sent"; writeMessage: boolean };

export function planActionResult(status: string, ok: boolean, kind: string): ActionResultPlan {
  if (status === "sent") {
    return kind === "linkedin_profile_view" ? { kind: "duplicate_terminal" } : { kind: "repair_sent_message" };
  }
  if (status === "failed" || status === "cancelled" || status === "skipped") return { kind: "duplicate_terminal" };
  if (!ok) return { kind: "fail" };
  return { kind: "record_sent", writeMessage: kind !== "linkedin_profile_view" };
}

/** The id the conversation row is stored under. A missing provider id still retries onto the same row. */
export function sentMessageExternalId(actionId: string, externalMessageId: string | null | undefined): string {
  const id = externalMessageId?.trim();
  return id ? id : `action:${actionId}`;
}

// ---------------------------------------------------------------------------
// LinkedIn DMs wait for the invite (part 5).
//
// LinkedIn only delivers a message to a first-degree connection. A sequence
// of "invite, then DM two days later" sent the DM whether or not the invite
// had been accepted, and the gateway failed it. The DM step now waits while a
// recent invite is still open, and the acceptance itself brings the DM
// forward (channel-events-ingest). An invite that sits for three weeks is
// treated as declined: the step is skipped, with the email fallback if set.
// ---------------------------------------------------------------------------

export const INVITE_WAIT_DAYS = 21;
export const INVITE_RECHECK_HOURS = 12;
/** A short pause after an acceptance, so the DM does not land the same second. */
export const ACCEPTED_DM_DELAY_MINUTES = 10;

export type LinkedinDmGate =
  | { action: "send" }
  | { action: "wait"; retryAt: string }
  | { action: "skip"; reason: string };

export function linkedinDmGate(input: {
  /** lead_channel_identities.connection_degree; 1 means connected. */
  degree: number | null | undefined;
  /** The newest linkedin_connect action for this lead and account, if any. */
  invite: { status: string; created_at: string; completed_at?: string | null } | null;
  now?: Date;
}): LinkedinDmGate {
  const now = input.now ?? new Date();
  if (input.degree === 1) return { action: "send" };
  const invite = input.invite;
  // No invite from this account: nothing to wait for. They may already be
  // connected, and the gateway reports it if not.
  if (!invite || ["failed", "cancelled", "skipped"].includes(invite.status)) return { action: "send" };
  const since = new Date(invite.completed_at ?? invite.created_at).getTime();
  if (Number.isFinite(since) && now.getTime() - since > INVITE_WAIT_DAYS * 86_400_000) {
    return { action: "skip", reason: `The LinkedIn invite wasn't accepted within ${INVITE_WAIT_DAYS} days` };
  }
  return { action: "wait", retryAt: new Date(now.getTime() + INVITE_RECHECK_HOURS * 3_600_000).toISOString() };
}


/**
 * Which email this step is, counting only email steps.
 *
 * A sequence can open with a LinkedIn visit or invite, so the first email may
 * be step 2 or 3. The email writer, the first-touch checks and threading all
 * ask "is this the first email?", and the step number alone answered wrong.
 * A step with no channel is an email. A non-email step reads as touch 0.
 */
export function emailTouchPosition(
  steps: { step_number: number; channel?: string | null }[],
  stepNumber: number,
): { touch: number; total: number } {
  const emails = steps
    .filter((s) => (s.channel ?? "email") === "email")
    .map((s) => Number(s.step_number))
    .sort((a, b) => a - b);
  const index = emails.indexOf(stepNumber);
  return { touch: index + 1, total: emails.length };
}

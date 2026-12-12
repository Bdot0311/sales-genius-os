/**
 * WhatsApp and LinkedIn, as the app's screens see them.
 *
 * The server side lives in supabase/functions/channel-* (part 2) and the
 * gateway in services/channel-gateway (part 3). This file holds the shapes the
 * screens read, the labels they show, and the few rules the screens enforce
 * before a request ever leaves the browser. It has no React in it so the rules
 * can be tested on their own (src/lib/channels.test.ts).
 */

export type Channel = "whatsapp" | "linkedin";
export type ChannelFilter = "all" | "email" | Channel;

export type ConnectionStatus =
  | "pending" | "awaiting_qr" | "pending_verification" | "active" | "paused"
  | "restricted" | "logged_out" | "error" | "disconnected";

export type SignInMethod = "qr" | "pairing_code" | "credentials" | "li_at" | "cloud_api";

export interface ChannelConnection {
  id: string;
  channel: Channel;
  provider: string | null;
  display_name: string | null;
  external_account_id: string | null;
  status: ConnectionStatus;
  status_detail: string | null;
  verification_kind: "email_pin" | "sms_pin" | "app_approval" | "captcha" | null;
  verification_expires_at: string | null;
  qr_payload: string | null;
  qr_expires_at: string | null;
  sign_in_method: SignInMethod | null;
  timezone: string | null;
  working_hours: unknown;
  daily_limits: Record<string, number> | null;
  counters_date: string | null;
  counters: Record<string, number> | null;
  weekly_invites: number | null;
  warmup_started_at: string | null;
  proxy_source: "byop" | "managed" | null;
  risk_accepted_at: string | null;
  last_heartbeat_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChannelConnectionsResponse {
  plan: string;
  limits: Record<Channel, { limit: number; used: number }>;
  connections: ChannelConnection[];
  gateway_configured: boolean;
  /** The managed proxy add-on; absent from older servers. */
  managed_proxy?: {
    available: boolean;
    monthly_cents: number;
    yearly_cents: number;
    countries: string[];
  };
}

/** Country names for the managed proxy picker. */
export const PROXY_COUNTRY_LABEL: Record<string, string> = {
  US: "United States", GB: "United Kingdom", CA: "Canada", DE: "Germany", FR: "France",
  NL: "Netherlands", ES: "Spain", IT: "Italy", AU: "Australia",
};

/** "$9/month" from cents. */
export function proxyPriceLabel(monthlyCents: number): string {
  const dollars = monthlyCents / 100;
  return `$${Number.isInteger(dollars) ? dollars : dollars.toFixed(2)}/month`;
}

export interface ChannelMessage {
  id: string;
  channel: Channel;
  direction: "inbound" | "outbound";
  kind: "message" | "connection_request" | "connection_accepted" | "system";
  body_text: string | null;
  attachments: unknown;
  occurred_at: string;
  read: boolean | null;
  read_by_lead_at: string | null;
  connection_id: string;
}

export interface LeadChannelIdentity {
  channel: Channel;
  external_id: string;
  consent_source: string | null;
  consent_recorded_at: string | null;
  connection_degree: number | null;
}

export interface PendingChannelAction {
  id: string;
  kind: ChannelActionKind;
  status: "draft" | "queued" | "claimed" | "sending" | "failed" | "skipped";
  body_text: string | null;
  run_after: string | null;
  error_message: string | null;
  source: string | null;
  completed_at: string | null;
}

export interface LeadChannelTimelineResponse {
  messages: ChannelMessage[];
  identities: LeadChannelIdentity[];
  pending_actions: PendingChannelAction[];
}

export type ChannelActionKind =
  | "whatsapp_message" | "linkedin_dm" | "linkedin_connect" | "linkedin_profile_view";

/** The kinds a person can send by hand from the inbox or a lead. */
export type ManualSendKind = "whatsapp_message" | "linkedin_dm" | "linkedin_connect";

/** sequence_steps.channel. Kept in step with STEP_CHANNELS on the server. */
export const STEP_CHANNELS = [
  "email", "linkedin_connect", "linkedin_dm", "linkedin_profile_view", "whatsapp",
] as const;
export type StepChannel = (typeof STEP_CHANNELS)[number];

export const STEP_CHANNEL_LABEL: Record<StepChannel, string> = {
  email: "Email",
  linkedin_connect: "LinkedIn invite",
  linkedin_dm: "LinkedIn message",
  linkedin_profile_view: "LinkedIn profile view",
  whatsapp: "WhatsApp message",
};

/** Same limits the server checks (supabase/functions/_shared/channel-steps.ts). */
export const LINKEDIN_NOTE_MAX = 300;
export const CHANNEL_MESSAGE_MAX = 4000;

export const CHANNEL_LABEL: Record<Channel, string> = { whatsapp: "WhatsApp", linkedin: "LinkedIn" };

export const STATUS_LABEL: Record<ConnectionStatus, string> = {
  pending: "Signing in",
  awaiting_qr: "Waiting for the QR scan",
  pending_verification: "Needs a verification code",
  active: "Connected",
  paused: "Paused",
  restricted: "Restricted by the platform",
  logged_out: "Signed out",
  error: "Error",
  disconnected: "Disconnected",
};

export type StatusTone = "good" | "wait" | "warn" | "bad";
export function statusTone(status: ConnectionStatus): StatusTone {
  switch (status) {
    case "active": return "good";
    case "pending": case "awaiting_qr": case "pending_verification": return "wait";
    case "paused": return "warn";
    default: return "bad";
  }
}

/** A sign-in still in progress: the screen polls while one exists. */
export function isSigningIn(status: ConnectionStatus): boolean {
  return status === "pending" || status === "awaiting_qr" || status === "pending_verification";
}

/** The channel a sequence step sends on, reading older rows that have none as email. */
export function stepChannelOf(step: { channel?: string | null }): StepChannel {
  const c = step.channel ?? "email";
  return (STEP_CHANNELS as readonly string[]).includes(c) ? (c as StepChannel) : "email";
}

/** Which account a step channel needs connected. */
export function accountChannelFor(step: StepChannel): Channel | null {
  if (step === "email") return null;
  return step === "whatsapp" ? "whatsapp" : "linkedin";
}

export interface StepChannelConfig {
  fallback_channel?: "email";
  send_without_note?: boolean;
}

/**
 * What a step needs before it can be saved, as one plain sentence, or null.
 * Email keeps its old rule (subject and body). A profile view has no text, and
 * an invite may go without a note.
 */
export function stepFormProblem(form: {
  channel: StepChannel;
  subject_template: string;
  body_template: string;
  channel_config: StepChannelConfig;
}): string | null {
  const body = form.body_template.trim();
  // The fallback email is sent from this step's own subject and text.
  if (form.channel !== "email" && form.channel !== "linkedin_profile_view" &&
      form.channel_config.fallback_channel === "email" && !form.subject_template.trim()) {
    return "Add a subject for the fallback email.";
  }
  switch (form.channel) {
    case "email":
      if (!form.subject_template.trim() || !body) return "An email step needs a subject and a body.";
      return null;
    case "linkedin_profile_view":
      return null;
    case "linkedin_connect":
      if (form.channel_config.send_without_note) return null;
      if (!body) return "Write an invite note, or send the invite without one.";
      if (body.length > LINKEDIN_NOTE_MAX) return `LinkedIn invite notes are capped at ${LINKEDIN_NOTE_MAX} characters.`;
      return null;
    default:
      if (!body) return "Write the message this step sends.";
      if (body.length > CHANNEL_MESSAGE_MAX) return `Messages are capped at ${CHANNEL_MESSAGE_MAX} characters.`;
      return null;
  }
}

/** The text limit the composer shows for a kind of send. */
export function maxLengthFor(kind: ManualSendKind | StepChannel): number {
  return kind === "linkedin_connect" ? LINKEDIN_NOTE_MAX : CHANNEL_MESSAGE_MAX;
}

/**
 * Whether a lead can be reached on a channel from what the lead record already
 * holds. Sends use the lead's existing LinkedIn URL and phone number; nothing
 * new is searched for.
 */
export function leadReachableOn(
  channel: Channel,
  lead: { contact_phone?: string | null; linkedin_url?: string | null },
): boolean {
  if (channel === "whatsapp") return (lead.contact_phone ?? "").replace(/\D/g, "").length >= 7;
  return /linkedin\.com\/in\//i.test(lead.linkedin_url ?? "");
}

/** A WhatsApp send from a sequence needs consent; a reply from the inbox doesn't. */
export function hasWhatsAppConsent(identities: LeadChannelIdentity[]): boolean {
  return identities.some((i) => i.channel === "whatsapp" && !!i.consent_source);
}

/** A QR image the browser can show, or null when only a raw string came back. */
export function qrImageSrc(payload: string | null | undefined): string | null {
  if (!payload) return null;
  return /^data:image\/(png|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(payload) ? payload : null;
}

/** Today's sends against the daily limit for one action, for the accounts list. */
export function usageToday(conn: Pick<ChannelConnection, "counters" | "counters_date" | "daily_limits">, kind: string, today: string): { used: number; limit: number | null } {
  const used = conn.counters_date === today ? Number(conn.counters?.[kind] ?? 0) : 0;
  const raw = conn.daily_limits?.[kind];
  return { used, limit: typeof raw === "number" ? raw : null };
}

/** The inbox's channel chips. */
export const CHANNEL_FILTERS: { value: ChannelFilter; label: string }[] = [
  { value: "all", label: "All channels" },
  { value: "email", label: "Email" },
  { value: "linkedin", label: "LinkedIn" },
  { value: "whatsapp", label: "WhatsApp" },
];

export function matchesChannelFilter(filter: ChannelFilter, conversationChannel: "email" | Channel): boolean {
  return filter === "all" || filter === conversationChannel;
}

/**
 * The version of the LinkedIn risk wording the person agrees to. The server
 * refuses a LinkedIn connect with any other value (RISK_TERMS_VERSION in
 * supabase/functions/_shared/channel-steps.ts); a test keeps the two equal.
 */
export const LINKEDIN_RISK_TERMS_VERSION = "2026-12-10";

/** A WhatsApp Cloud API account's webhook: what the owner pastes into their Meta app. */
export interface CloudWebhookInfo {
  url: string;
  verify_token: string;
}

export const isCloudApi = (c: { provider?: string | null }) => c.provider === "whatsapp_cloud";

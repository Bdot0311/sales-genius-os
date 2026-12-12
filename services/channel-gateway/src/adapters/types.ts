export type Channel = "whatsapp" | "linkedin";
export type ActionKind = "whatsapp_message" | "linkedin_connect" | "linkedin_dm" | "linkedin_profile_view";

export interface ConnectionRecord {
  id: string;
  user_id: string;
  channel: Channel;
  provider: "baileys" | "playwright" | "whatsapp_cloud";
  status: string;
  sign_in_method: "qr" | "pairing_code" | "credentials" | "li_at" | "cloud_api" | null;
  external_account_id: string | null;
  display_name: string | null;
  proxy_id: string | null;
  timezone: string;
}

export interface ProxySettings {
  protocol: "http" | "https" | "socks5";
  host: string;
  port: number;
  username: string | null;
  password: string | null;
}

export interface ChannelActionRecord {
  id: string;
  user_id: string;
  lead_id: string;
  connection_id: string;
  kind: ActionKind;
  body_text: string | null;
  source: string;
  claimed_at?: string | null;
}

/** Where to send: resolved by the supervisor from the lead and its identity. */
export interface ActionTarget {
  whatsapp_jid?: string;   // 19175550100@s.whatsapp.net
  linkedin_url?: string;   // https://www.linkedin.com/in/slug/
  /** The lead's first name, for a WhatsApp template that greets by name. */
  first_name?: string | null;
}

export type ActionResult =
  | { ok: true; external_message_id?: string | null; external_thread_id?: string | null }
  | { ok: false; error: string; restricted?: boolean };

/** One-time sign-in input from /connect. Held in memory only, never stored. */
export interface SignInInput {
  method: "qr" | "pairing_code" | "credentials" | "li_at";
  phone_number?: string | null;
  email?: string | null;
  password?: string | null;
}

export interface NormalizedChannelEvent {
  type: "message" | "action_result" | "session_status" | "read_receipt";
  connection_id: string;
  [key: string]: unknown;
}

export interface AdapterContext {
  conn: ConnectionRecord;
  proxy: ProxySettings | null;
  /** The stored session, decrypted, or null on a first sign-in. */
  session: string | null;
  saveSession(plaintext: string): Promise<void>;
  emit(event: NormalizedChannelEvent): void;
}

export interface ChannelAdapter {
  readonly channel: Channel;
  start(signIn?: SignInInput): Promise<{ pairing_code?: string | null }>;
  /** A verification code LinkedIn asked for during sign-in. */
  submitVerification?(code: string): Promise<void>;
  /** Run one outbox action. Called only after channel_action_still_sendable said yes. */
  perform(action: ChannelActionRecord, target: ActionTarget): Promise<ActionResult>;
  /** Persist auth state now (SIGTERM, before stop). */
  flush(): Promise<void>;
  stop(reason: string): Promise<void>;
  readonly ready: boolean;
}

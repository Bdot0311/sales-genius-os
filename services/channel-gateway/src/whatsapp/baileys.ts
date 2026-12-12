import makeWASocket, {
  Browsers,
  BufferJSON,
  DisconnectReason,
  fetchLatestBaileysVersion,
  initAuthCreds,
  proto,
  type AuthenticationCreds,
  type SignalDataTypeMap,
  type WASocket,
  type WAMessage,
} from "@whiskeysockets/baileys";
import type {
  ActionResult, ActionTarget, AdapterContext, ChannelActionRecord, ChannelAdapter, SignInInput,
} from "../adapters/types.ts";
import { debounce, type Debounced, reconnectDelayMs, sleep, typingDelayMs } from "../timing.ts";
import QRCode from "qrcode";
import { log, quietBaileysLogger } from "../log.ts";
import { proxyAgent } from "../proxy.ts";
import { isDirectChat, jidDigits } from "./jid.ts";
import { ownSendActionId, rememberOwnSend } from "./own-send.ts";

interface StoredState {
  creds: AuthenticationCreds;
  keys: Record<string, Record<string, unknown>>;
}

/** The whole auth state as one JSON string (sealed by the caller). */
export function serializeState(state: StoredState): string {
  return JSON.stringify(state, BufferJSON.replacer);
}

export function deserializeState(raw: string | null): StoredState {
  if (!raw) return { creds: initAuthCreds(), keys: {} };
  try {
    const parsed = JSON.parse(raw, BufferJSON.reviver) as StoredState;
    if (parsed?.creds) return { creds: parsed.creds, keys: parsed.keys ?? {} };
  } catch { /* fall through to a fresh state */ }
  return { creds: initAuthCreds(), keys: {} };
}



/**
 * WhatsApp drops sockets that announce an old web client version (a close
 * with 405 right after connecting, before any QR), and the version built into
 * a Baileys release goes stale within weeks. Ask for the current one once an
 * hour; fall back to the built-in one if that lookup fails.
 */
let waVersionCache: { at: number; version: [number, number, number] | undefined } | null = null;
export async function waVersion(): Promise<[number, number, number] | undefined> {
  if (waVersionCache && Date.now() - waVersionCache.at < 3_600_000) return waVersionCache.version;
  let version: [number, number, number] | undefined;
  try {
    const latest = await fetchLatestBaileysVersion();
    version = latest.version as [number, number, number];
  } catch (e) {
    log.warn("whatsapp version lookup failed", { error: e });
  }
  waVersionCache = { at: Date.now(), version };
  return version;
}

export function messageText(m: proto.IMessage | null | undefined): string | null {
  if (!m) return null;
  return m.conversation
    ?? m.extendedTextMessage?.text
    ?? m.imageMessage?.caption
    ?? m.videoMessage?.caption
    ?? m.documentMessage?.caption
    ?? m.ephemeralMessage?.message?.conversation
    ?? m.ephemeralMessage?.message?.extendedTextMessage?.text
    ?? null;
}

function attachmentsOf(m: proto.IMessage | null | undefined) {
  if (!m) return [];
  const out: { type: string; name?: string; size?: number }[] = [];
  if (m.imageMessage) out.push({ type: "image" });
  if (m.videoMessage) out.push({ type: "video" });
  if (m.audioMessage) out.push({ type: "audio" });
  if (m.documentMessage) out.push({ type: "file", name: m.documentMessage.fileName ?? undefined, size: Number(m.documentMessage.fileLength ?? 0) || undefined });
  return out;
}

/**
 * One WhatsApp account through Baileys (MIT). The auth state lives in memory
 * and is sealed into channel_sessions: debounced on every creds change (D6:
 * 2 to 5 s), and at once on flush() (SIGTERM, stop).
 */
export class BaileysAdapter implements ChannelAdapter {
  readonly channel = "whatsapp" as const;
  private sock: WASocket | null = null;
  private state: StoredState;
  private persist: Debounced;
  private stopped = false;
  private reconnects = 0;
  private open = false;
  private pairing: { resolve: (code: string | null) => void } | null = null;
  /** external message id -> outbox action id, for fromMe echoes of our own sends. */
  private readonly ownSends = new Map<string, string>();

  constructor(private readonly ctx: AdapterContext, private readonly flushDebounceMs: number) {
    this.state = deserializeState(ctx.session);
    this.persist = debounce(() => { void this.flush(); }, flushDebounceMs);
  }

  get ready() { return this.open; }

  async start(signIn?: SignInInput): Promise<{ pairing_code?: string | null }> {
    this.stopped = false;
    const wantsCode = signIn?.method === "pairing_code" && !this.state.creds.registered;
    const phone = (signIn?.phone_number ?? "").replace(/\D/g, "");
    const pairing = wantsCode && phone
      ? new Promise<string | null>((resolve) => { this.pairing = { resolve }; })
      : null;
    this.connect(wantsCode ? phone : null);
    if (!pairing) return {};
    const code = await Promise.race([pairing, sleep(30_000).then(() => null)]);
    return { pairing_code: code };
  }

  private connect(pairingPhone: string | null) {
    void waVersion().then((version) => {
      if (!this.stopped) this.connectWith(version, pairingPhone);
    });
  }

  private connectWith(version: [number, number, number] | undefined, pairingPhone: string | null) {
    const agent = proxyAgent(this.ctx.proxy);
    const keys = this.state.keys;
    const sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: {
        creds: this.state.creds,
        keys: {
          get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
            const out: Record<string, SignalDataTypeMap[T]> = {};
            for (const id of ids) {
              let v = keys[type]?.[id] as SignalDataTypeMap[T] | undefined;
              if (v && type === "app-state-sync-key") {
                v = proto.Message.AppStateSyncKeyData.fromObject(v as object) as unknown as SignalDataTypeMap[T];
              }
              if (v) out[id] = v;
            }
            return out;
          },
          set: async (data) => {
            for (const type of Object.keys(data)) {
              keys[type] ??= {};
              const entries = (data as Record<string, Record<string, unknown>>)[type];
              for (const id of Object.keys(entries)) {
                if (entries[id] == null) delete keys[type][id];
                else keys[type][id] = entries[id];
              }
            }
            this.persist();
          },
        },
      },
      logger: quietBaileysLogger as never,
      printQRInTerminal: false,
      // WhatsApp checks the platform name when a phone links by code, and a
      // made-up one ("Outreign") makes the phone answer "Couldn't link device".
      browser: Browsers.macOS("Chrome"),
      markOnlineOnConnect: false,
      syncFullHistory: false,
      // 6.7.9 defaults this to true, and sendMessage then emits messages.upsert
      // type 'append' with fromMe. That echo has no action id and lands in the
      // inbox before the action result, which cannot attach the id afterwards.
      emitOwnEvents: false,
      agent,
      fetchAgent: agent,
    });
    this.sock = sock;

    sock.ev.on("creds.update", (update) => {
      Object.assign(this.state.creds, update);
      this.persist();
    });

    sock.ev.on("connection.update", (u) => {
      const id = this.ctx.conn.id;
      if (u.qr && pairingPhone && !askedForCode) {
        // The first QR means the socket is registered with WhatsApp's servers,
        // which is when a pairing code can be requested.
        askedForCode = true;
        void askForCode();
      }
      if (u.qr && !pairingPhone) {
        // The app shows this as an image, so it is drawn here as a small PNG
        // data URL. The raw string is the fallback if drawing ever fails.
        const raw = u.qr;
        QRCode.toDataURL(raw, { margin: 1, width: 264, errorCorrectionLevel: "L" })
          .catch(() => raw)
          .then((qr_payload) => {
            this.ctx.emit({ type: "session_status", connection_id: id, status: "awaiting_qr", qr_payload });
          });
      }
      if (u.connection === "open") {
        this.open = true;
        this.reconnects = 0;
        this.ctx.emit({
          type: "session_status",
          connection_id: id,
          status: "active",
          external_account_id: jidDigits(sock.user?.id),
          display_name: sock.user?.name ?? null,
        });
        void this.flush();
      }
      if (u.connection === "close") {
        this.open = false;
        const code = (u.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
        if (code === DisconnectReason.loggedOut) {
          this.stopped = true;
          this.ctx.emit({ type: "session_status", connection_id: id, status: "logged_out", detail: "WhatsApp signed this device out" });
          return;
        }
        if (code === DisconnectReason.forbidden) {
          this.stopped = true;
          this.ctx.emit({ type: "session_status", connection_id: id, status: "restricted", detail: "WhatsApp refused this account" });
          return;
        }
        if (this.stopped) return;
        if (pairingPhone && !this.state.creds.registered && code !== DisconnectReason.restartRequired) {
          // A new socket would need a new code, and the one on the person's
          // screen would stop working without a word. Say so instead.
          this.stopped = true;
          this.pairing?.resolve(null);
          this.pairing = null;
          this.ctx.emit({ type: "session_status", connection_id: id, status: "error", detail: "The pairing code expired. Ask for a new one and enter it within a minute." });
          return;
        }
        const delay = reconnectDelayMs(this.reconnects++);
        log.info("whatsapp reconnecting", { connection: id, attempt: this.reconnects, close_code: code ?? null });
        setTimeout(() => { if (!this.stopped) this.connect(null); }, delay);
      }
    });

    sock.ev.on("messages.upsert", ({ messages, type }) => {
      if (type !== "notify" && type !== "append") return;
      for (const m of messages) this.onMessage(m);
    });

    sock.ev.on("messages.update", (updates) => {
      for (const u of updates) {
        // proto.WebMessageInfo.Status.READ = 4
        if (u.key.fromMe && isDirectChat(u.key.remoteJid) && u.update.status === 4 && u.key.id) {
          this.ctx.emit({ type: "read_receipt", connection_id: this.ctx.conn.id, external_message_id: u.key.id });
        }
      }
    });

    let askedForCode = false;
    const askForCode = async () => {
      try {
        const code = await sock.requestPairingCode(pairingPhone!);
        this.pairing?.resolve(code);
      } catch (e) {
        log.warn("pairing code failed", { error: e });
        this.pairing?.resolve(null);
      }
      this.pairing = null;
    };
    if (pairingPhone) {
      // Fallback if no QR event arrives: ask after a few seconds anyway.
      setTimeout(() => { if (!askedForCode) { askedForCode = true; void askForCode(); } }, 6000);
    }
  }

  private onMessage(m: WAMessage) {
    const jid = m.key.remoteJid;
    if (!isDirectChat(jid) || !m.key.id) return;
    const digits = jidDigits(jid);
    if (!digits) return;
    const body = messageText(m.message);
    const attachments = attachmentsOf(m.message);
    if (!body && !attachments.length) return; // receipts, reactions, protocol messages
    const ts = Number(m.messageTimestamp ?? 0);
    const actionId = ownSendActionId(this.ownSends, m.key.fromMe, m.key.id);
    this.ctx.emit({
      type: "message",
      connection_id: this.ctx.conn.id,
      direction: m.key.fromMe ? "outbound" : "inbound",
      external_thread_id: jid,
      external_message_id: m.key.id,
      ...(actionId ? { action_id: actionId } : {}),
      sender: {
        external_id: digits,
        phone_e164: `+${digits}`,
        display_name: m.key.fromMe ? null : (m.pushName ?? null),
      },
      body_text: body,
      attachments,
      occurred_at: ts ? new Date(ts * 1000).toISOString() : new Date().toISOString(),
    });
  }

  async perform(action: ChannelActionRecord, target: ActionTarget): Promise<ActionResult> {
    const sock = this.sock;
    if (!sock || !this.open) return { ok: false, error: "WhatsApp is not connected" };
    if (action.kind !== "whatsapp_message") return { ok: false, error: `WhatsApp can't do ${action.kind}` };
    if (!target.whatsapp_jid) return { ok: false, error: "The lead has no WhatsApp number" };
    const text = (action.body_text ?? "").trim();
    if (!text) return { ok: false, error: "The message is empty" };
    try {
      const [exists] = await sock.onWhatsApp(target.whatsapp_jid);
      if (!exists?.exists) return { ok: false, error: "That number is not on WhatsApp" };
      const jid = exists.jid;
      await sock.presenceSubscribe(jid).catch(() => undefined);
      await sock.sendPresenceUpdate("composing", jid).catch(() => undefined);
      await sleep(typingDelayMs(text));
      await sock.sendPresenceUpdate("paused", jid).catch(() => undefined);
      const sent = await sock.sendMessage(jid, { text });
      const externalId = sent?.key?.id ?? null;
      // Record before yielding. A server echo of this id is tagged with the
      // action; the local append is suppressed by emitOwnEvents: false.
      rememberOwnSend(this.ownSends, externalId, action.id);
      return { ok: true, external_message_id: externalId, external_thread_id: jid };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : "Send failed" };
    }
  }

  async flush(): Promise<void> {
    this.persist.cancel();
    try {
      await this.ctx.saveSession(serializeState(this.state));
    } catch (e) {
      log.error("whatsapp session save failed", { connection: this.ctx.conn.id, error: e });
    }
  }

  async stop(reason: string): Promise<void> {
    this.stopped = true;
    await this.flush();
    try { this.sock?.end(new Error(reason)); } catch { /* already closed */ }
    this.sock = null;
    this.open = false;
  }
}

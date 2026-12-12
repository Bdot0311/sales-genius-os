import { type Keyring, keyringFrom, openWithRing, rowToSealed, seal, sealedToRow } from "./crypto.ts";
import type { ActionTarget, Channel, ChannelActionRecord, ConnectionRecord, ProxySettings } from "./adapters/types.ts";
import type { GatewayConfig } from "./config.ts";
import { log } from "./log.ts";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, sign } from "./signing.ts";
import { normalizeDigits, slugFrom } from "./targets.ts";

type SealedRow = { key_version: number; wrapped_dek: string; ciphertext: string; iv: string; auth_tag: string };

/**
 * The gateway's database access: the lease and claim RPCs, its own session
 * and proxy rows, and the lookups a send needs. Messages and results are
 * never written here; they go to channel-events-ingest as events.
 *
 * Every call goes through the channel-gateway-db function, signed with the
 * gateway secret, so the gateway never holds the service role key. Session
 * and proxy rows travel sealed and are opened here with CHANNEL_KEK, or with
 * CHANNEL_KEK_PREVIOUS for a row still wrapped by the key before a rotation.
 */
export class Db {
  private readonly ring: Keyring;

  constructor(private readonly cfg: GatewayConfig) {
    const ring = keyringFrom((name) => ({
      CHANNEL_KEK: cfg.kekBase64,
      CHANNEL_KEK_VERSION: String(cfg.kekVersion),
      CHANNEL_KEK_PREVIOUS: cfg.kekPreviousBase64 ?? "",
      CHANNEL_KEK_PREVIOUS_VERSION: cfg.kekPreviousVersion == null ? undefined : String(cfg.kekPreviousVersion),
    } as Record<string, string | undefined>)[name]);
    if (!ring) throw new Error("CHANNEL_KEK is not set");
    this.ring = ring;
  }

  private async call<T>(op: string, args: Record<string, unknown>): Promise<T> {
    const body = JSON.stringify({ op, args: { worker_id: this.cfg.workerId, ...args } });
    const { timestamp, signature } = sign(this.cfg.gatewaySecret, body);
    const res = await fetch(this.cfg.dbUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", [SIGNATURE_HEADER]: signature, [TIMESTAMP_HEADER]: timestamp },
      body,
      signal: AbortSignal.timeout(20_000),
    });
    let payload: { data?: unknown; error?: string } = {};
    try {
      payload = await res.json();
    } catch {
      // fall through to the status check
    }
    if (!res.ok) throw new Error(payload.error ?? `channel-gateway-db ${op} returned ${res.status}`);
    return payload.data as T;
  }

  async lease(channel: Channel, max: number, connectionId?: string): Promise<ConnectionRecord[]> {
    try {
      return (await this.call<ConnectionRecord[] | null>("lease", {
        pool: this.cfg.workerPool,
        channel,
        max,
        ttl_seconds: this.cfg.leaseTtlSeconds,
        connection_id: connectionId ?? null,
      })) ?? [];
    } catch (e) {
      throw new Error(`lease: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async release(connectionId: string): Promise<void> {
    try {
      await this.call("release", { connection_id: connectionId });
    } catch (e) {
      log.warn("release failed", { connection: connectionId, error: e });
    }
  }

  /**
   * Claim at most one due action for each idle connection. An empty list still
   * runs the expiry sweep, so a crashed claim is requeued while every account
   * is busy. Does not call claim_channel_actions: that one fills the limit
   * from any leased connection.
   */
  async claimFor(connectionIds: readonly string[]): Promise<ChannelActionRecord[]> {
    try {
      return (await this.call<ChannelActionRecord[] | null>("claim_for", { connection_ids: [...connectionIds] })) ?? [];
    } catch (e) {
      throw new Error(`claim: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /**
   * Put a claimed row back on the queue without burning an attempt. Rows that
   * are already 'sending' are left alone: the send may have started.
   */
  async releaseAction(actionId: string): Promise<boolean> {
    try {
      return (await this.call<boolean>("release_action", { action_id: actionId })) === true;
    } catch (e) {
      log.warn("release action failed", { action: actionId, error: e instanceof Error ? e.message : String(e) });
      return false;
    }
  }

  /** D6: the last check, after the jitter and right before the send. */
  async stillSendable(actionId: string): Promise<{ ok: boolean; reason?: string }> {
    try {
      return await this.call<{ ok: boolean; reason?: string }>("still_sendable", { action_id: actionId });
    } catch (e) {
      return { ok: false, reason: `check failed: ${e instanceof Error ? e.message : String(e)}` };
    }
  }

  /** A claimed action that must not go out: skipped with the reason, never sent. */
  async skip(actionId: string, reason: string): Promise<void> {
    try {
      await this.call("skip", { action_id: actionId, reason: reason.slice(0, 300) });
    } catch (e) {
      log.warn("skip failed", { action: actionId, error: e });
    }
  }

  async loadSession(connectionId: string): Promise<string | null> {
    let row: SealedRow | null;
    try {
      row = await this.call<SealedRow | null>("load_session", { connection_id: connectionId });
    } catch (e) {
      throw new Error(`session read: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (!row) return null;
    return await openWithRing(rowToSealed(row), this.ring, connectionId);
  }

  async saveSession(connectionId: string, plaintext: string): Promise<void> {
    const sealed = await seal(plaintext, this.ring.current.kek, this.ring.current.version, connectionId);
    try {
      // The function skips the write if the connection was disconnected.
      await this.call("save_session", { connection_id: connectionId, sealed: sealedToRow(sealed) });
    } catch (e) {
      throw new Error(`session write: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async loadProxy(proxyId: string | null): Promise<ProxySettings | null> {
    if (!proxyId) return null;
    let row: SealedRow | null;
    try {
      row = await this.call<SealedRow | null>("load_proxy", { proxy_id: proxyId });
    } catch (e) {
      throw new Error(`proxy read: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (!row) return null;
    return JSON.parse(await openWithRing(rowToSealed(row), this.ring, proxyId)) as ProxySettings;
  }

  async connection(connectionId: string): Promise<ConnectionRecord | null> {
    try {
      return (await this.call<ConnectionRecord | null>("connection", { connection_id: connectionId })) ?? null;
    } catch {
      return null;
    }
  }

  /** The lead's WhatsApp number or LinkedIn profile for a send. */
  async target(action: ChannelActionRecord): Promise<ActionTarget> {
    const channel: Channel = action.kind === "whatsapp_message" ? "whatsapp" : "linkedin";
    const { identity, lead } = await this.call<{
      identity: { external_id: string | null; linkedin_slug: string | null } | null;
      lead: { contact_phone: string | null; country: string | null; linkedin_url: string | null; contact_name?: string | null } | null;
    }>("target", { user_id: action.user_id, lead_id: action.lead_id, channel });
    if (channel === "whatsapp") {
      const digits = identity?.external_id && /^\d{8,15}$/.test(identity.external_id)
        ? identity.external_id
        : normalizeDigits(lead?.contact_phone ?? null, lead?.country ?? null);
      return digits ? { whatsapp_jid: `${digits}@s.whatsapp.net`, first_name: lead?.contact_name?.trim().split(/\s+/)[0] || null } : {};
    }
    const slug = identity?.linkedin_slug ?? slugFrom(lead?.linkedin_url ?? null);
    return slug ? { linkedin_url: `https://www.linkedin.com/in/${encodeURIComponent(slug)}/` } : {};
  }
}

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { decodeKek, open, rowToSealed, seal, sealedToRow } from "./crypto.ts";
import type { ActionTarget, Channel, ChannelActionRecord, ConnectionRecord, ProxySettings } from "./adapters/types.ts";
import type { GatewayConfig } from "./config.ts";
import { log } from "./log.ts";
import { normalizeDigits, slugFrom } from "./targets.ts";

/**
 * The gateway's database access: the lease and claim RPCs, its own session
 * and proxy rows, and the lookups a send needs. Messages and results are
 * never written here; they go to channel-events-ingest as events.
 */
export class Db {
  readonly client: SupabaseClient;
  private readonly kek: Uint8Array;

  constructor(private readonly cfg: GatewayConfig) {
    this.client = createClient(cfg.supabaseUrl, cfg.serviceRoleKey, { auth: { persistSession: false } });
    this.kek = decodeKek(cfg.kekBase64);
  }

  async lease(channel: Channel, max: number, connectionId?: string): Promise<ConnectionRecord[]> {
    const { data, error } = await this.client.rpc("lease_channel_connections", {
      p_worker_id: this.cfg.workerId,
      p_pool: this.cfg.workerPool,
      p_channel: channel,
      p_max: max,
      p_ttl_seconds: this.cfg.leaseTtlSeconds,
      p_connection_id: connectionId ?? null,
    });
    if (error) throw new Error(`lease: ${error.message}`);
    return (data ?? []) as ConnectionRecord[];
  }

  async release(connectionId: string): Promise<void> {
    await this.client.rpc("release_channel_connection", { p_connection_id: connectionId, p_worker_id: this.cfg.workerId });
  }

  /**
   * Claim at most one due action for each idle connection. An empty list still
   * runs the expiry sweep, so a crashed claim is requeued while every account
   * is busy. Does not call claim_channel_actions: that one fills the limit
   * from any leased connection.
   */
  async claimFor(connectionIds: readonly string[]): Promise<ChannelActionRecord[]> {
    const { data, error } = await this.client.rpc("claim_channel_actions_for_connections", {
      p_worker_id: this.cfg.workerId,
      p_connection_ids: [...connectionIds],
      p_limit: connectionIds.length,
    });
    if (error) throw new Error(`claim: ${error.message}`);
    return (data ?? []) as ChannelActionRecord[];
  }

  /**
   * Put a claimed row back on the queue without burning an attempt. Rows that
   * are already 'sending' are left alone: the send may have started.
   */
  async releaseAction(actionId: string): Promise<boolean> {
    const { data, error } = await this.client.rpc("release_channel_action", {
      p_action_id: actionId,
      p_worker_id: this.cfg.workerId,
    });
    if (error) {
      log.warn("release action failed", { action: actionId, error: error.message });
      return false;
    }
    return data === true;
  }

  /** D6: the last check, after the jitter and right before the send. */
  async stillSendable(actionId: string): Promise<{ ok: boolean; reason?: string }> {
    const { data, error } = await this.client.rpc("channel_action_still_sendable", {
      p_action_id: actionId,
      p_worker_id: this.cfg.workerId,
    });
    if (error) return { ok: false, reason: `check failed: ${error.message}` };
    return data as { ok: boolean; reason?: string };
  }

  /** A claimed action that must not go out: skipped with the reason, never sent. */
  async skip(actionId: string, reason: string): Promise<void> {
    await this.client.from("channel_actions")
      .update({ status: "skipped", completed_at: new Date().toISOString(), error_message: reason.slice(0, 300) })
      .eq("id", actionId)
      .eq("claimed_by", this.cfg.workerId)
      .in("status", ["claimed", "sending"]);
  }

  async loadSession(connectionId: string): Promise<string | null> {
    const { data, error } = await this.client.from("channel_sessions")
      .select("key_version, wrapped_dek, ciphertext, iv, auth_tag").eq("connection_id", connectionId).maybeSingle();
    if (error) throw new Error(`session read: ${error.message}`);
    if (!data) return null;
    return await open(rowToSealed(data), this.kek, connectionId);
  }

  async saveSession(connectionId: string, plaintext: string): Promise<void> {
    // Disconnect deletes the session; a late flush must not write it back.
    const { data: conn } = await this.client.from("channel_connections").select("status").eq("id", connectionId).maybeSingle();
    if (!conn || conn.status === "disconnected") return;
    const sealed = await seal(plaintext, this.kek, this.cfg.kekVersion, connectionId);
    const { error } = await this.client.from("channel_sessions")
      .upsert({ connection_id: connectionId, ...sealedToRow(sealed), updated_at: new Date().toISOString() });
    if (error) throw new Error(`session write: ${error.message}`);
  }

  async loadProxy(proxyId: string | null): Promise<ProxySettings | null> {
    if (!proxyId) return null;
    const { data, error } = await this.client.from("channel_proxies")
      .select("key_version, wrapped_dek, ciphertext, iv, auth_tag").eq("id", proxyId).maybeSingle();
    if (error) throw new Error(`proxy read: ${error.message}`);
    if (!data) return null;
    return JSON.parse(await open(rowToSealed(data), this.kek, proxyId)) as ProxySettings;
  }

  async connection(connectionId: string): Promise<ConnectionRecord | null> {
    const { data } = await this.client.from("channel_connections")
      .select("id, user_id, channel, provider, status, sign_in_method, external_account_id, display_name, proxy_id, timezone, worker_id")
      .eq("id", connectionId).maybeSingle();
    return (data as ConnectionRecord | null) ?? null;
  }

  /** The lead's WhatsApp number or LinkedIn profile for a send. */
  async target(action: ChannelActionRecord): Promise<ActionTarget> {
    const channel: Channel = action.kind === "whatsapp_message" ? "whatsapp" : "linkedin";
    const [{ data: identity }, { data: lead }] = await Promise.all([
      this.client.from("lead_channel_identities").select("external_id, linkedin_slug")
        .eq("user_id", action.user_id).eq("lead_id", action.lead_id).eq("channel", channel)
        .order("created_at", { ascending: true }).limit(1).maybeSingle(),
      this.client.from("leads").select("contact_phone, country, linkedin_url")
        .eq("id", action.lead_id).eq("user_id", action.user_id).maybeSingle(),
    ]);
    if (channel === "whatsapp") {
      const digits = identity?.external_id && /^\d{8,15}$/.test(identity.external_id)
        ? identity.external_id
        : normalizeDigits(lead?.contact_phone ?? null, lead?.country ?? null);
      return digits ? { whatsapp_jid: `${digits}@s.whatsapp.net` } : {};
    }
    const slug = identity?.linkedin_slug ?? slugFrom(lead?.linkedin_url ?? null);
    return slug ? { linkedin_url: `https://www.linkedin.com/in/${encodeURIComponent(slug)}/` } : {};
  }
}

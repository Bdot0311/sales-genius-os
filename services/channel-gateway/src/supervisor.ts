import { chromium, type Browser } from "playwright";
import type { GatewayConfig } from "./config.ts";
import { Db } from "./db.ts";
import { EventSink } from "./events.ts";
import { log } from "./log.ts";
import { claimFate, idleClaimConnectionIds, partitionClaims, pendingClaimIds } from "./claims.ts";
import { nextSendAt, randomBetween, sleep } from "./timing.ts";
import { BaileysAdapter } from "./whatsapp/baileys.ts";
import { CloudApiAdapter } from "./whatsapp/cloud.ts";
import { CHROMIUM_ARGS, PlaywrightAdapter } from "./linkedin/playwright.ts";
import type {
  Channel, ChannelActionRecord, ChannelAdapter, ConnectionRecord, NormalizedChannelEvent, SignInInput,
} from "./adapters/types.ts";

const LEASE_EVERY_MS = 30_000;
const CLAIM_EVERY_MS = 15_000;
const STOPPING_STATUSES = new Set(["logged_out", "restricted", "error"]);

interface Held {
  conn: ConnectionRecord;
  adapter: ChannelAdapter;
  lastSendAt: number | null;
  queue: ChannelActionRecord[];
  /** Shifted off the queue and not yet handed to the channel. */
  waiting: ChannelActionRecord | null;
  sending: boolean;
}

export class Supervisor {
  private readonly db: Db;
  private readonly sink: EventSink;
  private readonly held = new Map<string, Held>();
  private readonly starting = new Set<string>();
  private browser: Browser | null = null;
  private timers: NodeJS.Timeout[] = [];
  private shuttingDown = false;

  constructor(private readonly cfg: GatewayConfig) {
    this.db = new Db(cfg);
    this.sink = new EventSink(cfg);
  }

  get stats() {
    let whatsapp = 0, linkedin = 0;
    for (const h of this.held.values()) h.conn.channel === "whatsapp" ? whatsapp++ : linkedin++;
    return { worker: this.cfg.workerId, pool: this.cfg.workerPool, whatsapp, linkedin, shutting_down: this.shuttingDown };
  }

  start() {
    void this.leaseTick();
    this.timers.push(setInterval(() => void this.leaseTick(), LEASE_EVERY_MS));
    this.timers.push(setInterval(() => void this.claimTick(), CLAIM_EVERY_MS));
  }

  private max(channel: Channel) {
    return channel === "whatsapp" ? this.cfg.maxWhatsAppSessions : this.cfg.maxLinkedInContexts;
  }

  private async getBrowser(): Promise<Browser> {
    if (this.browser?.isConnected()) return this.browser;
    this.browser = await chromium.launch({ headless: true, args: CHROMIUM_ARGS });
    return this.browser;
  }

  private emitFor(connId: string) {
    return (event: NormalizedChannelEvent) => {
      this.sink.emit(event);
      if (event.type === "session_status") {
        const h = this.held.get(connId);
        if (h) h.conn.status = String(event.status);
        if (STOPPING_STATUSES.has(String(event.status))) {
          // Give the account back: the owner has to act before it runs again.
          setTimeout(() => void this.drop(connId, `status ${event.status}`, true), 1000);
        }
      }
    };
  }

  private async makeAdapter(conn: ConnectionRecord): Promise<ChannelAdapter> {
    const [session, proxy] = await Promise.all([this.db.loadSession(conn.id), this.db.loadProxy(conn.proxy_id)]);
    const ctx = {
      conn,
      proxy,
      session,
      saveSession: (plaintext: string) => this.db.saveSession(conn.id, plaintext),
      emit: this.emitFor(conn.id),
    };
    if (conn.provider === "whatsapp_cloud") return new CloudApiAdapter(ctx);
    if (conn.channel === "whatsapp") return new BaileysAdapter(ctx, this.cfg.waFlushDebounceMs);
    return new PlaywrightAdapter(ctx, await this.getBrowser());
  }

  /** Renew our leases, start accounts we newly hold, and stop the ones we lost. */
  private async leaseTick() {
    if (this.shuttingDown) return;
    for (const channel of ["whatsapp", "linkedin"] as const) {
      let rows: ConnectionRecord[];
      try {
        rows = await this.db.lease(channel, this.max(channel));
      } catch (e) {
        log.error("lease failed", { channel, error: e });
        continue;
      }
      const ids = new Set(rows.map((r) => r.id));
      for (const [id, h] of this.held) {
        if (h.conn.channel === channel && !ids.has(id) && !this.starting.has(id)) {
          void this.drop(id, "lease lost", false);
        }
      }
      for (const conn of rows) {
        if (this.held.has(conn.id) || this.starting.has(conn.id)) continue;
        if (conn.status === "active") {
          void this.resume(conn);
        } else {
          // A sign-in that was running on a replica that went away. The QR,
          // code or password prompt is gone with it, so the owner starts again.
          this.sink.emit({
            type: "session_status", connection_id: conn.id, status: "error",
            detail: "The sign-in was interrupted. Connect the account again.",
          });
          void this.db.release(conn.id);
        }
      }
    }
  }

  private async resume(conn: ConnectionRecord) {
    this.starting.add(conn.id);
    try {
      const adapter = await this.makeAdapter(conn);
      this.held.set(conn.id, { conn, adapter, lastSendAt: null, queue: [], waiting: null, sending: false });
      await adapter.start();
      log.info("resumed", { connection: conn.id, channel: conn.channel });
    } catch (e) {
      log.error("resume failed", { connection: conn.id, error: e });
      this.held.delete(conn.id);
      void this.db.release(conn.id);
    } finally {
      this.starting.delete(conn.id);
    }
  }

  /** /connect: take this account now and start a sign-in. */
  async connect(channel: Channel, connectionId: string, signIn: SignInInput): Promise<{ pairing_code?: string | null }> {
    if (this.shuttingDown) throw new HttpError(503, "The gateway is restarting. Try again in a minute.");
    const existing = this.held.get(connectionId);
    if (existing) await this.drop(connectionId, "new sign-in", false);
    this.starting.add(connectionId);
    try {
      // The lease call also renews what we hold, so pick our row out of the result.
      const conn = (await this.db.lease(channel, this.max(channel) + 1, connectionId)).find((r) => r.id === connectionId);
      if (!conn) throw new HttpError(409, "Another gateway replica holds this account, or it is not waiting to connect.");
      if (conn.channel !== channel) throw new HttpError(400, "Wrong channel for this account.");
      const adapter = await this.makeAdapter(conn);
      this.held.set(conn.id, { conn, adapter, lastSendAt: null, queue: [], waiting: null, sending: false });
      return await adapter.start(signIn);
    } catch (e) {
      this.held.delete(connectionId);
      void this.db.release(connectionId);
      throw e;
    } finally {
      this.starting.delete(connectionId);
    }
  }

  async verification(connectionId: string, code: string) {
    const h = this.held.get(connectionId);
    if (!h || !h.adapter.submitVerification) throw new HttpError(409, "No sign-in is waiting for a code on this account. Connect it again.");
    await h.adapter.submitVerification(code);
  }

  async stopConnection(connectionId: string, reason: string) {
    if (!this.held.has(connectionId)) return false;
    await this.drop(connectionId, reason, true);
    return true;
  }

  private async drop(connectionId: string, reason: string, release: boolean) {
    const h = this.held.get(connectionId);
    // Delete before releasing, so a drain sleeping on this object sees it is gone.
    this.held.delete(connectionId);
    const pending = h ? this.detachPending(h) : [];
    await this.handBack(pending);
    if (h) {
      try { await h.adapter.stop(reason); } catch (e) { log.warn("stop failed", { connection: connectionId, error: e }); }
    }
    if (release) await this.db.release(connectionId).catch(() => undefined);
  }

  /** Claimed rows this Held will not send. Cleared off the object so a stale drain cannot send them. */
  private detachPending(h: Held): ChannelActionRecord[] {
    const byId = new Map(h.queue.map((a) => [a.id, a] as const));
    if (h.waiting) byId.set(h.waiting.id, h.waiting);
    const ids = pendingClaimIds(h.waiting?.id ?? null, h.queue.map((a) => a.id));
    h.queue = [];
    h.waiting = null;
    return ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [row] : [];
    });
  }

  private async handBack(actions: readonly ChannelActionRecord[]) {
    for (const action of actions) await this.db.releaseAction(action.id);
  }

  /**
   * Claim one due action per idle account. Busy accounts are not in the list,
   * so a backlog on an account that is sending cannot fill the claim. The
   * call still runs when nothing is idle, which is what reaps a crashed claim.
   */
  private async claimTick() {
    if (this.shuttingDown) return;
    const now = Date.now();
    const idleIds = idleClaimConnectionIds(
      [...this.held.values()].map((h) => ({
        id: h.conn.id,
        ready: h.adapter.ready && h.conn.status === "active",
        busy: h.sending || h.queue.length > 0 || h.waiting != null,
        lastSendAt: h.lastSendAt,
      })),
      now,
    );
    let actions: ChannelActionRecord[];
    try {
      actions = await this.db.claimFor(idleIds);
    } catch (e) {
      log.error("claim failed", { error: e });
      return;
    }
    if (this.shuttingDown) {
      await this.handBack(actions);
      return;
    }
    const { queue, release } = partitionClaims(
      actions,
      new Set(idleIds),
      new Set(this.held.keys()),
    );
    await this.handBack(release);
    for (const a of queue) {
      const h = this.held.get(a.connection_id);
      if (!h || h.sending || h.queue.length || h.waiting) {
        await this.db.releaseAction(a.id);
        continue;
      }
      h.queue.push({ ...a, claimed_at: a.claimed_at ?? new Date().toISOString() });
      void this.drain(h);
    }
  }

  private async drain(h: Held) {
    if (h.sending) return;
    h.sending = true;
    try {
      while (h.queue.length) {
        if (this.shuttingDown || this.held.get(h.conn.id) !== h) {
          await this.handBack(this.detachPending(h));
          return;
        }
        const action = h.queue.shift()!;
        h.waiting = action;
        const now = Date.now();
        const wait = Math.max(0, nextSendAt(h.lastSendAt, now) - now);
        const claimedAt = Date.parse(action.claimed_at ?? "") || now;
        if (claimFate({
          claimedAtMs: claimedAt,
          now,
          waitMs: wait,
          shuttingDown: this.shuttingDown,
          sameHeld: this.held.get(h.conn.id) === h,
        }) === "release") {
          h.waiting = null;
          await this.db.releaseAction(action.id);
          continue;
        }
        await sleep(wait);
        // A drop deletes this object from the map and may put a new Held under
        // the same connection id. `has` would still be true; identity is not.
        if (claimFate({
          claimedAtMs: claimedAt,
          now: Date.now(),
          waitMs: 0,
          shuttingDown: this.shuttingDown,
          sameHeld: this.held.get(h.conn.id) === h && h.waiting === action,
        }) === "release") {
          await this.handBack(this.detachPending(h));
          return;
        }
        await this.send(h, action);
      }
    } finally {
      h.sending = false;
    }
  }

  private async send(h: Held, action: ChannelActionRecord) {
    if (this.shuttingDown || this.held.get(h.conn.id) !== h) {
      await this.handBack(this.detachPending(h));
      return;
    }
    // D6: the last check, after the jitter and right before the send.
    const check = await this.db.stillSendable(action.id);
    if (h.waiting === action) h.waiting = null;
    if (!check.ok) {
      // Released back to queued (or already finished) while we were checking.
      // skip() only matches claimed and sending, and must not run on a row we
      // just handed back.
      if (check.reason?.startsWith("Action is ")) {
        log.info("action no longer claimed", { action: action.id, reason: check.reason });
        return;
      }
      await this.db.skip(action.id, check.reason ?? "No longer sendable");
      log.info("action skipped at send time", { action: action.id, reason: check.reason });
      return;
    }
    if (this.shuttingDown || this.held.get(h.conn.id) !== h) {
      // stillSendable moved the row to 'sending'. That is not put back on the
      // queue: the sweep fails it for a person to confirm. Do not perform on
      // an adapter this process has already stopped.
      log.warn("send aborted after the account was dropped", { action: action.id });
      return;
    }
    const target = await this.db.target(action);
    const result = await h.adapter.perform(action, target);
    h.lastSendAt = Date.now();
    this.sink.emit({
      type: "action_result",
      connection_id: h.conn.id,
      action_id: action.id,
      ok: result.ok,
      error: result.ok ? null : result.error,
      external_message_id: result.ok ? result.external_message_id ?? null : null,
      external_thread_id: result.ok ? result.external_thread_id ?? null : null,
      occurred_at: new Date().toISOString(),
    });
    if (!result.ok && result.restricted) {
      this.sink.emit({ type: "session_status", connection_id: h.conn.id, status: "restricted", detail: "LinkedIn restricted this account" });
    }
    // A short pause so two kinds on one account never fire back to back.
    await sleep(randomBetween(1500, 5000));
  }

  /** SIGTERM: hand back unsent claims, flush every session, then give the leases back. */
  async shutdown(deadlineMs = 10_000) {
    if (this.shuttingDown) return;
    this.shuttingDown = true;
    for (const t of this.timers) clearInterval(t);
    const held = [...this.held.values()];
    await Promise.all(held.map(async (h) => {
      await this.handBack(this.detachPending(h));
    }));
    const ids = [...this.held.keys()];
    const work = Promise.allSettled(ids.map(async (id) => {
      const h = this.held.get(id);
      await h?.adapter.flush();
      await h?.adapter.stop("shutdown");
      await this.db.release(id);
    }));
    await Promise.race([work, sleep(deadlineMs - 2000)]);
    await this.sink.flush(1500);
    await this.browser?.close().catch(() => undefined);
    log.info("shutdown complete", { released: ids.length });
  }
}

export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

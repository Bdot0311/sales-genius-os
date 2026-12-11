import { sign, SIGNATURE_HEADER, TIMESTAMP_HEADER } from "./signing.ts";
import { log } from "./log.ts";
import type { NormalizedChannelEvent } from "./adapters/types.ts";
import type { GatewayConfig } from "./config.ts";
import { sleep } from "./timing.ts";

/**
 * Signs and posts events to channel-events-ingest, in small batches. A failed
 * batch is retried with backoff; ingest is idempotent on external ids, so a
 * repeat is harmless. Events are kept in memory only: on a crash the adapter
 * re-reads the inbox when it restarts.
 */
export class EventSink {
  private queue: NormalizedChannelEvent[] = [];
  private running = false;

  constructor(private readonly cfg: GatewayConfig) {}

  emit(event: NormalizedChannelEvent) {
    this.queue.push(event);
    if (this.queue.length > 5000) this.queue.splice(0, this.queue.length - 5000);
    void this.drain();
  }

  /** Send everything queued now (shutdown). */
  async flush(deadlineMs = 8000) {
    const until = Date.now() + deadlineMs;
    while (this.queue.length && Date.now() < until) {
      if (!this.running) await this.drain();
      else await sleep(100);
    }
  }

  private async drain() {
    if (this.running) return;
    this.running = true;
    let attempt = 0;
    try {
      while (this.queue.length) {
        const batch = this.queue.slice(0, 50);
        const ok = await this.post(batch);
        if (ok) {
          this.queue.splice(0, batch.length);
          attempt = 0;
        } else {
          attempt++;
          await sleep(Math.min(60_000, 1000 * 2 ** attempt));
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async post(events: NormalizedChannelEvent[]): Promise<boolean> {
    const body = JSON.stringify({ events });
    const { timestamp, signature } = sign(this.cfg.gatewaySecret, body);
    try {
      const res = await fetch(this.cfg.ingestUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", [SIGNATURE_HEADER]: signature, [TIMESTAMP_HEADER]: timestamp },
        body,
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) return true;
      if (res.status === 401 || res.status === 400 || res.status === 413) {
        // Not retryable: drop it rather than block the queue forever.
        log.error("ingest refused a batch", { status: res.status, count: events.length });
        return true;
      }
      log.warn("ingest failed, will retry", { status: res.status });
      return false;
    } catch (e) {
      log.warn("ingest unreachable, will retry", { error: e });
      return false;
    }
  }
}

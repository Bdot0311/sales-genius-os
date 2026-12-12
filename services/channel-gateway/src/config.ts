import { hostname } from "node:os";

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

export interface GatewayConfig {
  port: number;
  supabaseUrl: string;
  gatewaySecret: string;
  kekBase64: string;
  kekVersion: number;
  /** During a KEK rotation: the key before it, to open rows not yet re-wrapped. */
  kekPreviousBase64?: string;
  kekPreviousVersion?: number;
  ingestUrl: string;
  dbUrl: string;
  workerId: string;
  workerPool: string;
  maxLinkedInContexts: number;
  maxWhatsAppSessions: number;
  waFlushDebounceMs: number;
  leaseTtlSeconds: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): GatewayConfig {
  const supabaseUrl = required("SUPABASE_URL").replace(/\/+$/, "");
  return {
    port: num(env.PORT, 8080),
    supabaseUrl,
    gatewaySecret: required("CHANNEL_GATEWAY_SECRET"),
    kekBase64: required("CHANNEL_KEK"),
    kekVersion: num(env.CHANNEL_KEK_VERSION, 1),
    kekPreviousBase64: env.CHANNEL_KEK_PREVIOUS || undefined,
    kekPreviousVersion: env.CHANNEL_KEK_PREVIOUS_VERSION ? num(env.CHANNEL_KEK_PREVIOUS_VERSION, 0) : undefined,
    ingestUrl: env.CHANNEL_INGEST_URL || `${supabaseUrl}/functions/v1/channel-events-ingest`,
    // All database access goes through this signed function; no service role key here.
    dbUrl: env.CHANNEL_DB_URL || `${supabaseUrl}/functions/v1/channel-gateway-db`,
    // Railway gives each replica its own id; the hostname is the fallback.
    workerId: env.RAILWAY_REPLICA_ID || env.WORKER_ID || hostname(),
    workerPool: env.WORKER_POOL || "shared",
    // D6: 10 to 15 Chromium contexts per worker, 12 by default.
    maxLinkedInContexts: clampLinkedInContexts(env.MAX_LINKEDIN_CONTEXTS),
    maxWhatsAppSessions: clamp(num(env.MAX_WHATSAPP_SESSIONS, 50), 1, 200),
    // D6: Baileys credential writes are debounced 2 to 5 s, 3 s by default.
    waFlushDebounceMs: clampFlushDebounce(env.WA_FLUSH_DEBOUNCE_MS),
    leaseTtlSeconds: 90,
  };
}

export function clampLinkedInContexts(v: string | undefined): number {
  return clamp(Math.round(num(v, 12)), 10, 15);
}

export function clampFlushDebounce(v: string | undefined): number {
  return clamp(Math.round(num(v, 3000)), 2000, 5000);
}

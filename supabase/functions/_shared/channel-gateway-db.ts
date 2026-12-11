/**
 * The fixed list of database operations the Channel Gateway may ask
 * channel-gateway-db for, and the checks on their arguments. Shared with the
 * tests; Web standard only.
 */
export const GATEWAY_DB_OPS = [
  "lease", "release", "claim_for", "release_action", "still_sendable", "skip",
  "load_session", "save_session", "load_proxy", "connection", "target",
] as const;
export type GatewayDbOp = typeof GATEWAY_DB_OPS[number];
export type GatewayDbRequest = { op: GatewayDbOp; args: Record<string, unknown> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHANNELS = ["whatsapp", "linkedin"];
const SEALED_FIELDS = ["key_version", "wrapped_dek", "ciphertext", "iv", "auth_tag"];

const isUuid = (v: unknown) => typeof v === "string" && UUID.test(v);
const isText = (v: unknown, max = 200) => typeof v === "string" && v.length > 0 && v.length <= max;

const NEEDS_WORKER: GatewayDbOp[] = ["lease", "release", "claim_for", "release_action", "still_sendable", "skip"];

/** Every argument an op needs, checked; anything else in args is ignored. */
export function parseGatewayDbRequest(payload: unknown): { ok: true; request: GatewayDbRequest } | { ok: false; error: string } {
  if (!payload || typeof payload !== "object") return { ok: false, error: "Body must be an object" };
  const { op, args } = payload as { op?: unknown; args?: unknown };
  if (typeof op !== "string" || !(GATEWAY_DB_OPS as readonly string[]).includes(op)) {
    return { ok: false, error: "Unknown op" };
  }
  const a = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
  const bad = (field: string) => ({ ok: false as const, error: `${op}: bad or missing ${field}` });
  const o = op as GatewayDbOp;

  if (NEEDS_WORKER.includes(o) && !isText(a.worker_id)) return bad("worker_id");

  switch (o) {
    case "lease":
      if (!CHANNELS.includes(a.channel as string)) return bad("channel");
      if (!isText(a.pool, 64)) return bad("pool");
      if (!Number.isInteger(a.max) || (a.max as number) < 1 || (a.max as number) > 200) return bad("max");
      if (!Number.isInteger(a.ttl_seconds) || (a.ttl_seconds as number) < 10 || (a.ttl_seconds as number) > 3600) return bad("ttl_seconds");
      if (a.connection_id != null && !isUuid(a.connection_id)) return bad("connection_id");
      break;
    case "release":
    case "load_session":
    case "connection":
      if (!isUuid(a.connection_id)) return bad("connection_id");
      break;
    case "claim_for":
      if (!Array.isArray(a.connection_ids) || a.connection_ids.length > 200 || !a.connection_ids.every(isUuid)) {
        return bad("connection_ids");
      }
      break;
    case "release_action":
    case "still_sendable":
      if (!isUuid(a.action_id)) return bad("action_id");
      break;
    case "skip":
      if (!isUuid(a.action_id)) return bad("action_id");
      if (!isText(a.reason, 2000)) return bad("reason");
      break;
    case "save_session": {
      if (!isUuid(a.connection_id)) return bad("connection_id");
      const s = a.sealed as Record<string, unknown> | undefined;
      if (!s || typeof s !== "object" || !SEALED_FIELDS.every((f) => s[f] != null)) return bad("sealed");
      break;
    }
    case "load_proxy":
      if (!isUuid(a.proxy_id)) return bad("proxy_id");
      break;
    case "target":
      if (!isUuid(a.user_id)) return bad("user_id");
      if (!isUuid(a.lead_id)) return bad("lead_id");
      if (!CHANNELS.includes(a.channel as string)) return bad("channel");
      break;
  }
  return { ok: true, request: { op: o, args: a } };
}

import { describe, expect, it } from "vitest";
import { GATEWAY_DB_OPS, parseGatewayDbRequest } from "../../supabase/functions/_shared/channel-gateway-db.ts";

const U = "6b1f3a52-8c4e-4d1a-9f2b-0a1b2c3d4e5f";
const W = "replica-1";

describe("channel-gateway-db request checks", () => {
  it("refuses unknown ops and non-objects", () => {
    expect(parseGatewayDbRequest(null).ok).toBe(false);
    expect(parseGatewayDbRequest({ op: "drop_table", args: {} }).ok).toBe(false);
    expect(parseGatewayDbRequest({ op: "select", args: { table: "profiles" } }).ok).toBe(false);
  });

  it("needs a worker id for lease and claim ops", () => {
    expect(parseGatewayDbRequest({ op: "release", args: { connection_id: U } }).ok).toBe(false);
    expect(parseGatewayDbRequest({ op: "release", args: { connection_id: U, worker_id: W } }).ok).toBe(true);
  });

  it("checks lease arguments", () => {
    const base = { worker_id: W, pool: "shared", channel: "whatsapp", max: 10, ttl_seconds: 90 };
    expect(parseGatewayDbRequest({ op: "lease", args: base }).ok).toBe(true);
    expect(parseGatewayDbRequest({ op: "lease", args: { ...base, channel: "email" } }).ok).toBe(false);
    expect(parseGatewayDbRequest({ op: "lease", args: { ...base, max: 0 } }).ok).toBe(false);
    expect(parseGatewayDbRequest({ op: "lease", args: { ...base, connection_id: "x" } }).ok).toBe(false);
    expect(parseGatewayDbRequest({ op: "lease", args: { ...base, connection_id: U } }).ok).toBe(true);
  });

  it("accepts an empty claim list (the expiry sweep) but not bad ids", () => {
    expect(parseGatewayDbRequest({ op: "claim_for", args: { worker_id: W, connection_ids: [] } }).ok).toBe(true);
    expect(parseGatewayDbRequest({ op: "claim_for", args: { worker_id: W, connection_ids: ["nope"] } }).ok).toBe(false);
  });

  it("needs every sealed field to save a session", () => {
    const sealed = { key_version: 1, wrapped_dek: "\\x00", ciphertext: "\\x01", iv: "\\x02", auth_tag: "\\x03" };
    expect(parseGatewayDbRequest({ op: "save_session", args: { connection_id: U, sealed } }).ok).toBe(true);
    const { auth_tag: _drop, ...partial } = sealed;
    expect(parseGatewayDbRequest({ op: "save_session", args: { connection_id: U, sealed: partial } }).ok).toBe(false);
  });

  it("checks a send's target lookup", () => {
    expect(parseGatewayDbRequest({ op: "target", args: { user_id: U, lead_id: U, channel: "linkedin" } }).ok).toBe(true);
    expect(parseGatewayDbRequest({ op: "target", args: { user_id: U, lead_id: "x", channel: "linkedin" } }).ok).toBe(false);
  });

  it("covers every op the gateway's Db class calls", () => {
    expect([...GATEWAY_DB_OPS].sort()).toEqual([
      "claim_for", "connection", "lease", "load_proxy", "load_session", "release",
      "release_action", "save_session", "skip", "still_sendable", "target",
    ]);
  });
});

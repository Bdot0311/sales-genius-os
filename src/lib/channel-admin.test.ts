import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  kekFor,
  keyringFrom,
  open,
  openWithRing,
  rewrap,
  seal,
} from "../../supabase/functions/_shared/channel-crypto.ts";
import { normalizePool, rotationStatus, suggestedPool } from "../../supabase/functions/_shared/channel-admin.ts";

const key = (fill: number) => btoa(String.fromCharCode(...new Uint8Array(32).fill(fill)));
const OLD = key(1);
const NEW = key(2);
const env = (vars: Record<string, string>) => (name: string) => vars[name];
const MIGRATION = readFileSync("drizzle/migrations/0157_channel_worker_pools.sql", "utf8");

describe("KEK rotation", () => {
  it("re-wraps the data key without touching the ciphertext", async () => {
    const oldRing = keyringFrom(env({ CHANNEL_KEK: OLD, CHANNEL_KEK_VERSION: "1" }))!;
    const sealed = await seal("session-blob", oldRing.current.kek, 1, "conn-1");
    const newRing = keyringFrom(env({
      CHANNEL_KEK: NEW, CHANNEL_KEK_VERSION: "2", CHANNEL_KEK_PREVIOUS: OLD, CHANNEL_KEK_PREVIOUS_VERSION: "1",
    }))!;
    const next = await rewrap(sealed, kekFor(newRing, 1), newRing.current.kek, 2, "conn-1");
    expect(next.key_version).toBe(2);
    expect(next.ciphertext).toEqual(sealed.ciphertext);
    expect(next.iv).toEqual(sealed.iv);
    expect(next.auth_tag).toEqual(sealed.auth_tag);
    expect(next.wrapped_dek).not.toEqual(sealed.wrapped_dek);
    expect(await open(next, newRing.current.kek, "conn-1")).toBe("session-blob");
    await expect(open(next, oldRing.current.kek, "conn-1")).rejects.toThrow();
  });

  it("opens rows under either key during a rotation", async () => {
    const ring = keyringFrom(env({
      CHANNEL_KEK: NEW, CHANNEL_KEK_VERSION: "2", CHANNEL_KEK_PREVIOUS: OLD, CHANNEL_KEK_PREVIOUS_VERSION: "1",
    }))!;
    const oldRow = await seal("a", ring.previous!.kek, 1, "x");
    const newRow = await seal("b", ring.current.kek, 2, "y");
    expect(await openWithRing(oldRow, ring, "x")).toBe("a");
    expect(await openWithRing(newRow, ring, "y")).toBe("b");
    expect(() => kekFor(ring, 7)).toThrow(/key version 7/);
  });

  it("keeps a re-wrapped row bound to its own id", async () => {
    const ring = keyringFrom(env({ CHANNEL_KEK: NEW, CHANNEL_KEK_VERSION: "2", CHANNEL_KEK_PREVIOUS: OLD }))!;
    expect(ring.previous?.version).toBe(1);
    const sealed = await seal("s", ring.previous!.kek, 1, "conn-a");
    await expect(rewrap(sealed, ring.previous!.kek, ring.current.kek, 2, "conn-b")).rejects.toThrow();
  });

  it("refuses two keys with the same version and works without a key", () => {
    expect(() => keyringFrom(env({ CHANNEL_KEK: NEW, CHANNEL_KEK_VERSION: "2", CHANNEL_KEK_PREVIOUS: OLD, CHANNEL_KEK_PREVIOUS_VERSION: "2" })))
      .toThrow(/must differ/);
    expect(keyringFrom(env({}))).toBeNull();
  });

  it("counts where a rotation stands", () => {
    expect(rotationStatus([
      { table: "channel_sessions", key_version: 2, rows: 3 },
      { table: "channel_sessions", key_version: 1, rows: 4 },
      { table: "channel_proxies", key_version: 1, rows: 1 },
      { table: "channel_proxies", key_version: 0, rows: 2 },
    ], 2, 1)).toEqual({ current: 3, rewrappable: 5, unreadable: 2 });
  });
});

describe("dedicated gateway pools", () => {
  it("checks pool names and treats blank or shared as the shared pool", () => {
    expect(normalizePool(" Agency-ACME ")).toEqual({ pool: "agency-acme" });
    expect(normalizePool("")).toEqual({ pool: null });
    expect(normalizePool("shared")).toEqual({ pool: null });
    expect("error" in normalizePool("a b")).toBe(true);
    expect("error" in normalizePool("-x1")).toBe(true);
    expect(suggestedPool("ABCDEF12-3456-7890-abcd-ef1234567890")).toBe("dedicated-abcdef12");
    expect(normalizePool(suggestedPool("abcdef12-0000"))).toEqual({ pool: "dedicated-abcdef12" });
  });

  it("puts new accounts in their workspace's pool and stops renewing moved ones", () => {
    expect(MIGRATION).toMatch(/CREATE TABLE IF NOT EXISTS public\.channel_worker_pools/);
    expect(MIGRATION).toMatch(/BEFORE INSERT ON public\.channel_connections/);
    // Agency workspaces get the agency pool with no grant, and follow plan changes.
    expect(MIGRATION).toMatch(/SELECT 'agency' FROM public\.subscriptions/);
    expect(MIGRATION).toMatch(/AFTER INSERT OR UPDATE OF plan, status, account_status ON public\.subscriptions/);
    expect(MIGRATION).toMatch(/REVOKE ALL ON public\.channel_worker_pools FROM PUBLIC, anon, authenticated/);
    // Renewal and the held count both require the pool to match.
    const renew = MIGRATION.slice(MIGRATION.indexOf("WITH renewed AS"), MIGRATION.indexOf("SELECT * FROM renewed"));
    expect(renew).toMatch(/c\.worker_pool = coalesce\(p_pool, 'shared'\)/);
    const held = MIGRATION.slice(MIGRATION.indexOf("SELECT count(*) INTO v_held"), MIGRATION.indexOf("v_room :="));
    expect(held).toMatch(/c\.worker_pool = coalesce\(p_pool, 'shared'\)/);
    expect(MIGRATION).toMatch(/''channel_worker_pools''\)'/);
  });

  it("is in the drizzle journal", () => {
    const journal = JSON.parse(readFileSync("drizzle/migrations/meta/_journal.json", "utf8"));
    expect(journal.entries.map((e: { tag: string }) => e.tag)).toContain("0157_channel_worker_pools");
  });
});

describe("gateway address per pool", async () => {
  const { gatewayUrlVar } = await import("../../supabase/functions/_shared/channel-gateway.ts");
  it("sends shared accounts to CHANNEL_GATEWAY_URL and pooled ones to their own", () => {
    expect(gatewayUrlVar("shared")).toBe("CHANNEL_GATEWAY_URL");
    expect(gatewayUrlVar(null)).toBe("CHANNEL_GATEWAY_URL");
    expect(gatewayUrlVar("agency")).toBe("CHANNEL_GATEWAY_URL_AGENCY");
    expect(gatewayUrlVar("dedicated-ab12cd34")).toBe("CHANNEL_GATEWAY_URL_DEDICATED_AB12CD34");
  });
});

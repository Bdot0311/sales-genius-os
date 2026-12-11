import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { signGatewayBody, verifyGatewaySignature } from "../../supabase/functions/_shared/channel-gateway.ts";
import { sign, verify } from "../../services/channel-gateway/src/signing.ts";
import { scrub } from "../../services/channel-gateway/src/log.ts";
import {
  debounce, inboxPollDelayMs, nextSendAt, reconnectDelayMs, SEND_SPACING_MS, typingDelayMs,
} from "../../services/channel-gateway/src/timing.ts";
import { clampFlushDebounce, clampLinkedInContexts } from "../../services/channel-gateway/src/config.ts";
import { isDirectChat, jidDigits } from "../../services/channel-gateway/src/whatsapp/jid.ts";
import { parseStored, slugOf, verdictFromUrl } from "../../services/channel-gateway/src/linkedin/verdict.ts";
import { normalizeDigits, slugFrom } from "../../services/channel-gateway/src/targets.ts";
import { decodeKek, open, seal } from "../../services/channel-gateway/src/crypto.ts";
import {
  CLAIM_SEND_WINDOW_MS, claimFate, idleClaimConnectionIds, partitionClaims, pendingClaimIds,
} from "../../services/channel-gateway/src/claims.ts";
import { parseJsonBody } from "../../services/channel-gateway/src/body.ts";
import { ownSendActionId, rememberOwnSend } from "../../services/channel-gateway/src/whatsapp/own-send.ts";
import * as edgeCrypto from "../../supabase/functions/_shared/channel-crypto.ts";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

describe("gateway crypto is the edge functions' crypto", () => {
  it("the copy matches the original apart from its header", () => {
    const original = read("supabase/functions/_shared/channel-crypto.ts");
    const copy = read("services/channel-gateway/src/crypto.ts");
    const body = copy.slice(copy.indexOf("/**"));
    expect(body).toBe(original);
  });

  it("a secret sealed by an edge function opens in the gateway, and the other way round", async () => {
    const kekB64 = Buffer.from(new Uint8Array(32).map((_, i) => i + 1)).toString("base64");
    const kek = decodeKek(kekB64);
    const id = "8b0a3e0e-6f53-4f59-9c4b-2d7a0e7c1a11";
    const fromEdge = await edgeCrypto.seal('{"li_at":"x"}', edgeCrypto.decodeKek(kekB64), 1, id);
    expect(await open(fromEdge, kek, id)).toBe('{"li_at":"x"}');
    const fromGateway = await seal("session", kek, 1, id);
    expect(await edgeCrypto.open(fromGateway, edgeCrypto.decodeKek(kekB64), id)).toBe("session");
    // Bound to the row: another id can't open it.
    await expect(open(fromGateway, kek, "00000000-0000-0000-0000-000000000000")).rejects.toThrow();
  });
});

describe("gateway signing", () => {
  const secret = "s3cret";
  const body = JSON.stringify({ connection_id: "x" });

  it("the gateway accepts what the edge functions sign", async () => {
    const { timestamp, signature } = await signGatewayBody(secret, body);
    expect(verify(secret, body, timestamp, signature)).toBe(true);
  });

  it("the edge functions accept what the gateway signs", async () => {
    const { timestamp, signature } = sign(secret, body);
    const check = await verifyGatewaySignature(secret, body, timestamp, signature);
    expect(check.ok).toBe(true);
  });

  it("refuses a changed body, a wrong secret and an old timestamp", () => {
    const now = Date.now();
    const { timestamp, signature } = sign(secret, body, now);
    expect(verify(secret, body + " ", timestamp, signature, now)).toBe(false);
    expect(verify("other", body, timestamp, signature, now)).toBe(false);
    expect(verify(secret, body, timestamp, signature, now + 6 * 60_000)).toBe(false);
    expect(verify(secret, body, undefined, signature, now)).toBe(false);
  });
});

describe("logs never carry secrets", () => {
  it("drops secret-looking fields and masks credentials in URLs", () => {
    const out = scrub({
      password: "hunter2", li_at: "AQED", proxy: "http://u:p@h:1", note: "via socks5://user:pw@1.2.3.4:1080",
      nested: { storage_state: {}, authorization: "Bearer x", ok: 1 },
    }) as Record<string, unknown>;
    const text = JSON.stringify(out);
    expect(text).not.toContain("hunter2");
    expect(text).not.toContain("AQED");
    expect(text).not.toContain("user:pw");
    expect(text).not.toContain("Bearer");
    expect((out.nested as Record<string, unknown>).ok).toBe(1);
  });
});

describe("D6 timing and limits", () => {
  it("spaces sends 2 to 9 minutes apart, and the first by 15 to 60 s", () => {
    const now = 1_000_000;
    expect(nextSendAt(null, now, () => 0)).toBe(now + 15_000);
    expect(nextSendAt(null, now, () => 1)).toBe(now + 60_000);
    expect(nextSendAt(now, now, () => 0)).toBe(now + SEND_SPACING_MS.min);
    expect(nextSendAt(now, now, () => 1)).toBe(now + SEND_SPACING_MS.max);
    expect(nextSendAt(now - 3_600_000, now, () => 0.5)).toBe(now);
  });

  it("types like a person, polls every 2 to 4 minutes, backs off to 5 minutes", () => {
    expect(typingDelayMs("")).toBe(2000);
    expect(typingDelayMs("x".repeat(10_000), () => 1)).toBe(25_000);
    expect(inboxPollDelayMs(() => 0)).toBe(120_000);
    expect(inboxPollDelayMs(() => 1)).toBe(240_000);
    expect(reconnectDelayMs(0)).toBe(2000);
    expect(reconnectDelayMs(20)).toBe(300_000);
  });

  it("keeps 10 to 15 Chromium contexts and a 2 to 5 s creds flush", () => {
    expect(clampLinkedInContexts(undefined)).toBe(12);
    expect(clampLinkedInContexts("40")).toBe(15);
    expect(clampLinkedInContexts("2")).toBe(10);
    expect(clampFlushDebounce(undefined)).toBe(3000);
    expect(clampFlushDebounce("100")).toBe(2000);
    expect(clampFlushDebounce("9000")).toBe(5000);
  });

  it("debounces creds writes into one flush", () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const d = debounce(fn, 3000);
    d(); d(); d();
    vi.advanceTimersByTime(2999);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    d(); d.cancel();
    vi.advanceTimersByTime(5000);
    expect(fn).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});

describe("WhatsApp chats", () => {
  it("takes only one-to-one chats and reads the number", () => {
    expect(jidDigits("15551234567:12@s.whatsapp.net")).toBe("15551234567");
    expect(jidDigits("15551234567@s.whatsapp.net")).toBe("15551234567");
    expect(isDirectChat("15551234567@s.whatsapp.net")).toBe(true);
    expect(isDirectChat("120363000000000000@g.us")).toBe(false);
    expect(isDirectChat("status@broadcast")).toBe(false);
  });

  it("sends only to numbers in international form", () => {
    expect(normalizeDigits("+44 7700 900123", null)).toBe("447700900123");
    expect(normalizeDigits("0044 7700 900123", null)).toBe("447700900123");
    expect(normalizeDigits("(555) 123-4567", "US")).toBe("15551234567");
    expect(normalizeDigits("07700 900123", "UK")).toBeNull();
    expect(normalizeDigits(null, null)).toBeNull();
  });
});

describe("LinkedIn pages", () => {
  it("reads where a sign-in landed", () => {
    expect(verdictFromUrl("https://www.linkedin.com/feed/")).toEqual({ status: "active" });
    expect(verdictFromUrl("https://www.linkedin.com/checkpoint/challenge/AgF", true)).toEqual({
      status: "pending_verification", verification_kind: "email_pin",
    });
    expect(verdictFromUrl("https://www.linkedin.com/checkpoint/challenge/x", false, true).status).toBe("pending_verification");
    expect(verdictFromUrl("https://www.linkedin.com/checkpoint/challenge/x")).toEqual({
      status: "pending_verification", verification_kind: "app_approval",
    });
    expect(verdictFromUrl("https://www.linkedin.com/login?session_redirect=x").status).toBe("logged_out");
    expect(verdictFromUrl("https://www.linkedin.com/checkpoint/rm/restricted").status).toBe("restricted");
  });

  it("reads the stored session and profile slugs", () => {
    expect(parseStored(JSON.stringify({ kind: "li_at", li_at: "AQ" }))).toEqual({ kind: "li_at", li_at: "AQ" });
    expect(parseStored("not json")).toBeNull();
    expect(slugOf("https://www.linkedin.com/in/Jane-Doe/?x=1")).toBe("jane-doe");
    expect(slugFrom("linkedin.com/in/john%20smith")).toBe("john smith");
  });
});

describe("migration 0149 leases", () => {
  const sql = read("drizzle/migrations/0149_channel_gateway_leases.sql");
  const journal = JSON.parse(read("drizzle/migrations/meta/_journal.json")) as { entries: { idx: number; tag: string }[] };

  it("is in the journal", () => {
    expect(journal.entries.some((e) => e.tag === "0149_channel_gateway_leases")).toBe(true);
  });

  it("is service-role only and takes a sign-in in progress only by id", () => {
    expect(sql).toMatch(/auth\.role\(\) <> 'service_role'/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.lease_channel_connections[\s\S]*FROM PUBLIC, anon, authenticated/);
    expect(sql).toMatch(/c\.status = 'active' OR p_connection_id IS NOT NULL/);
    expect(sql).toMatch(/FOR UPDATE SKIP LOCKED/);
  });
});

describe("gateway service files", () => {
  it("uses only MIT or Apache 2.0 runtime dependencies we listed", () => {
    const pkg = JSON.parse(read("services/channel-gateway/package.json")) as { dependencies: Record<string, string> };
    expect(Object.keys(pkg.dependencies).sort()).toEqual([
      "@hono/node-server", "@supabase/supabase-js", "@whiskeysockets/baileys", "hono",
      "https-proxy-agent", "pino", "playwright", "qrcode", "socks-proxy-agent", "tsx",
    ]);
  });

  it("rechecks every action right before the send and skips what may no longer go", () => {
    const sup = read("services/channel-gateway/src/supervisor.ts");
    const check = sup.indexOf("stillSendable(action.id)");
    const perform = sup.indexOf("adapter.perform(action");
    expect(check).toBeGreaterThan(0);
    expect(perform).toBeGreaterThan(check);
    expect(sup).toMatch(/this\.db\.skip\(action\.id/);
  });

  it("flushes sessions on SIGTERM", () => {
    expect(read("services/channel-gateway/src/index.ts")).toMatch(/SIGTERM[\s\S]*supervisor\.shutdown\(10_000\)/);
  });

  it("claims only the idle connections it names, and can hand a claim back", () => {
    // The gateway reaches the database only through channel-gateway-db.
    const db = read("supabase/functions/channel-gateway-db/index.ts");
    expect(db).toMatch(/"claim_channel_actions_for_connections"/);
    expect(db).not.toMatch(/"claim_channel_actions"/);
    expect(db).toMatch(/"release_channel_action"/);
    const gw = read("services/channel-gateway/src/db.ts");
    expect(gw).toMatch(/call<ChannelActionRecord\[\] \| null>\("claim_for"/);
    expect(gw).toMatch(/"release_action"/);
    expect(gw).not.toMatch(/createClient|serviceRoleKey/);
    const sup = read("services/channel-gateway/src/supervisor.ts");
    expect(sup).toMatch(/this\.held\.get\(h\.conn\.id\) !== h/);
    expect(sup).toMatch(/releaseAction\(/);
    expect(sup).not.toMatch(/leave it; it goes back to the queue/);
  });

  it("returns 400 for a signed body that is not JSON", () => {
    expect(parseJsonBody("{")).toEqual({ ok: false, status: 400, error: "Body is not JSON" });
    expect(parseJsonBody("")).toEqual({ ok: true, value: {} });
    expect(parseJsonBody('{"connection_id":"x"}')).toEqual({ ok: true, value: { connection_id: "x" } });
    const index = read("services/channel-gateway/src/index.ts");
    expect(index).toMatch(/parseJsonBody\(body\)/);
    expect(index).not.toMatch(/JSON\.parse\(body\)/);
  });
});

describe("who gets a claim", () => {
  const now = 1_000_000;

  it("gives busy accounts nothing, and at most one action to each idle account", () => {
    const accounts = [
      { id: "idle-a", ready: true, busy: false, lastSendAt: null },
      { id: "idle-b", ready: true, busy: false, lastSendAt: now - SEND_SPACING_MS.min },
      { id: "sending", ready: true, busy: true, lastSendAt: now - 3_600_000 },
      { id: "has-queue", ready: true, busy: true, lastSendAt: null },
      { id: "spacing", ready: true, busy: false, lastSendAt: now - 60_000 },
      { id: "offline", ready: false, busy: false, lastSendAt: null },
    ];
    const idle = idleClaimConnectionIds(accounts, now);
    expect(idle).toEqual(["idle-a", "idle-b"]);

    const backlog = Array.from({ length: 10 }, (_, i) => ({ id: `busy-${i}`, connection_id: "sending" }));
    const actions = [
      ...backlog,
      { id: "a1", connection_id: "idle-a" },
      { id: "a2", connection_id: "idle-a" },
      { id: "b1", connection_id: "idle-b" },
      { id: "gone", connection_id: "not-held" },
    ];
    const { queue, release } = partitionClaims(actions, new Set(idle), new Set(["idle-a", "idle-b", "sending"]));
    expect(queue.map((a) => a.id)).toEqual(["a1", "b1"]);
    expect(release.map((a) => a.id)).toEqual([...backlog.map((a) => a.id), "a2", "gone"]);
  });

  it("releases a claim that would start after the send window, or whose session was replaced", () => {
    expect(claimFate({
      claimedAtMs: 0,
      now: 0,
      waitMs: CLAIM_SEND_WINDOW_MS,
      shuttingDown: false,
      sameHeld: true,
    })).toBe("send");
    expect(claimFate({
      claimedAtMs: 0,
      now: 0,
      waitMs: CLAIM_SEND_WINDOW_MS + 1,
      shuttingDown: false,
      sameHeld: true,
    })).toBe("release");
    expect(claimFate({
      claimedAtMs: 0,
      now: 1_000,
      waitMs: 0,
      shuttingDown: true,
      sameHeld: true,
    })).toBe("release");

    const previous = { stopped: true };
    const replacement = { stopped: false };
    const held = new Map<string, typeof replacement>([["acct", replacement]]);
    expect(held.get("acct") === previous).toBe(false);
    expect(claimFate({
      claimedAtMs: 0,
      now: 1_000,
      waitMs: 0,
      shuttingDown: false,
      sameHeld: held.get("acct") === previous,
    })).toBe("release");
    expect(claimFate({
      claimedAtMs: 0,
      now: 1_000,
      waitMs: 0,
      shuttingDown: false,
      sameHeld: held.get("acct") === replacement,
    })).toBe("send");
  });

  it("hands back the queued claim and the one waiting out its spacing", () => {
    expect(pendingClaimIds("waiting", ["queued"])).toEqual(["queued", "waiting"]);
    expect(pendingClaimIds("queued", ["queued"])).toEqual(["queued"]);
    expect(pendingClaimIds(null, [])).toEqual([]);
  });
});

describe("WhatsApp own-send echo", () => {
  const actionId = "8b0a3e0e-6f53-4f59-9c4b-2d7a0e7c1a11";

  it("tags the echo of an id this adapter just sent, and leaves a phone send alone", () => {
    const sent = new Map<string, string>();
    rememberOwnSend(sent, "BAE5OWN", actionId);
    expect(ownSendActionId(sent, true, "BAE5OWN")).toBe(actionId);
    expect(ownSendActionId(sent, false, "BAE5OWN")).toBeNull();
    expect(ownSendActionId(sent, true, "PHONE1")).toBeNull();
    expect(ownSendActionId(sent, null, "BAE5OWN")).toBeNull();
  });

  it("does not ask Baileys to emit the local append, and ingest fills a missing action id", () => {
    const adapter = read("services/channel-gateway/src/whatsapp/baileys.ts");
    expect(adapter).toMatch(/emitOwnEvents: false/);
    expect(adapter).toMatch(/rememberOwnSend\(this\.ownSends/);
    expect(adapter).toMatch(/ownSendActionId\(this\.ownSends/);
    const ingest = read("supabase/functions/channel-events-ingest/index.ts");
    const upsert = ingest.indexOf('ignoreDuplicates: true');
    const link = ingest.indexOf('.is("action_id", null)');
    expect(upsert).toBeGreaterThan(0);
    expect(link).toBeGreaterThan(upsert);
  });
});

describe("migration 0150 releases a claim", () => {
  const sql = read("drizzle/migrations/0150_release_channel_action.sql");
  const journal = JSON.parse(read("drizzle/migrations/meta/_journal.json")) as { entries: { idx: number; tag: string }[] };

  it("is in the journal at idx 150 and does not replace the existing claim functions", () => {
    const entry = journal.entries.find((e) => e.tag === "0150_release_channel_action");
    expect(entry?.idx).toBe(150);
    expect(sql).not.toMatch(/FUNCTION public\.claim_channel_actions\(/);
    expect(sql).not.toMatch(/FUNCTION public\.channel_action_still_sendable\(/);
    // 0147 owns the idempotency column and indexes. 0149 owns the lease functions.
    expect(sql).not.toMatch(/idempotency_key/);
    expect(sql).not.toMatch(/FUNCTION public\.lease_channel_connections/);
    expect(sql).not.toMatch(/FUNCTION public\.release_channel_connection/);
  });

  it("is service-role only and never returns a sending row to the queue", () => {
    const release = sql.slice(sql.indexOf("FUNCTION public.release_channel_action"));
    const body = release.slice(0, release.indexOf("$$;"));
    expect(body).toMatch(/auth\.role\(\) <> 'service_role'/);
    expect(body).toMatch(/status = 'claimed'/);
    expect(body).toMatch(/claimed_by = p_worker_id/);
    expect(body).toMatch(/GREATEST\(attempts - 1, 0\)/);
    expect(body).not.toMatch(/status = 'sending'/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.release_channel_action\(uuid, text\) FROM PUBLIC, anon, authenticated/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.release_channel_action\(uuid, text\) TO service_role/);
    const claim = sql.slice(sql.indexOf("FUNCTION public.claim_channel_actions_for_connections"));
    expect(claim).toMatch(/DISTINCT ON \(connection_id\)/);
    expect(claim).toMatch(/a\.status = 'sending'/);
    expect(claim).toMatch(/confirm whether it went out/);
  });
});

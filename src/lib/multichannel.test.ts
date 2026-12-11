import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CHANNEL_CONNECTION_LIMITS,
  channelConnectionLimit,
} from "../../supabase/functions/_shared/plan-limits";
import {
  CHANNEL_ACTION_KINDS,
  CHANNEL_ACTION_LIMITS,
  clampDailyLimits,
  effectiveDailyLimit,
} from "../../supabase/functions/_shared/channel-limits";
import {
  autoCreatedLead,
  countryCode,
  linkedinSlug,
  normalizePhone,
  pickLead,
} from "../../supabase/functions/_shared/channel-identity";
import {
  decodeKek,
  fromBytea,
  open,
  redact,
  rowToSealed,
  seal,
  sealedToRow,
  toBytea,
} from "../../supabase/functions/_shared/channel-crypto";
import {
  lastInboundChannel,
  renderConversationForPrompt,
  stripQuoted,
  toConversation,
} from "../../supabase/functions/_shared/lead-conversation";
import {
  STEP_CHANNELS,
  actionKindForStepChannel,
  isStepChannel,
  isStepType,
} from "../../supabase/functions/_shared/sequence-steps";

const MIGRATION = readFileSync("drizzle/migrations/0145_multichannel_foundation.sql", "utf8");
const JOURNAL = JSON.parse(readFileSync("drizzle/migrations/meta/_journal.json", "utf8"));

describe("multichannel migration", () => {
  it("is in the Drizzle journal, so Publish applies it", () => {
    expect(JOURNAL.entries.some((e: { tag: string }) => e.tag === "0145_multichannel_foundation")).toBe(true);
  });

  it("plan limits in SQL match plan-limits.ts (Explore is email only)", () => {
    const fn = MIGRATION.slice(MIGRATION.indexOf("FUNCTION public.channel_connection_limit"));
    const sql = Object.fromEntries(
      [...fn.slice(0, fn.indexOf("$$;")).matchAll(/WHEN '(\w+)'\s+THEN (\d+)/g)].map((m) => [m[1], Number(m[2])]),
    );
    expect(sql).toMatchObject({
      starter: CHANNEL_CONNECTION_LIMITS.starter,
      growth: CHANNEL_CONNECTION_LIMITS.growth,
      pro: CHANNEL_CONNECTION_LIMITS.pro,
      agency: CHANNEL_CONNECTION_LIMITS.agency,
      elite: CHANNEL_CONNECTION_LIMITS.pro,
    });
    expect(fn).toMatch(/ELSE 0/);
    expect(CHANNEL_CONNECTION_LIMITS.free).toBe(0);
  });

  it("action caps in SQL match channel-limits.ts", () => {
    for (const kind of CHANNEL_ACTION_KINDS) {
      const { default: d, max } = CHANNEL_ACTION_LIMITS[kind];
      expect(MIGRATION).toContain(`('${kind}', ${d}, ${max})`);
    }
  });

  it("step channels in SQL match STEP_CHANNELS, and the channel never becomes a step_type", () => {
    const check = MIGRATION.match(/sequence_steps_channel_check\s+CHECK \(channel IN \(([^)]*)\)\)/)?.[1] ?? "";
    const fromSql = check.split(",").map((s) => s.trim().replace(/'/g, "")).filter(Boolean);
    expect(fromSql.sort()).toEqual([...STEP_CHANNELS].sort());
    for (const c of STEP_CHANNELS) expect(isStepType(c)).toBe(false);
  });

  it("every WhatsApp and LinkedIn message carries a lead", () => {
    const table = MIGRATION.slice(MIGRATION.indexOf("CREATE TABLE IF NOT EXISTS public.channel_messages"));
    expect(table.slice(0, table.indexOf(");"))).toMatch(/lead_id uuid NOT NULL REFERENCES public\.leads/);
  });

  it("a reply on any channel cancels queued channel actions with the queued email", () => {
    const fn = MIGRATION.slice(MIGRATION.indexOf("FUNCTION public.cancel_queued_sequence_mail"));
    const body = fn.slice(0, fn.indexOf("$$;"));
    expect(body).toMatch(/UPDATE public\.sent_emails/);
    expect(body).toMatch(/UPDATE public\.channel_actions[\s\S]*status IN \('queued', 'draft', 'claimed'\)/);
    expect(body).toMatch(/'sending' is left alone/);
  });

  it("gates sequence WhatsApp on consent but lets inbox replies through (D1)", () => {
    const fn = MIGRATION.slice(MIGRATION.indexOf("FUNCTION public.channel_action_has_consent"));
    const body = fn.slice(0, fn.indexOf("$$;"));
    expect(body).toMatch(/p_source IN \('inbox_reply', 'manual'\)/);
    expect(body).toMatch(/consent_source IS NOT NULL/);
    const claim = MIGRATION.slice(MIGRATION.indexOf("FUNCTION public.claim_channel_actions"));
    expect(claim.slice(0, claim.indexOf("$$;"))).toContain("channel_action_has_consent");
    const last = MIGRATION.slice(MIGRATION.indexOf("FUNCTION public.channel_action_still_sendable"));
    expect(last.slice(0, last.indexOf("$$;"))).toContain("channel_action_has_consent");
  });

  it("requires the LinkedIn risk acknowledgment and keeps proxy_source extensible (D2, D3)", () => {
    expect(MIGRATION).toMatch(/channel <> 'linkedin' OR risk_accepted_at IS NOT NULL/);
    expect(MIGRATION).toMatch(/proxy_source text CHECK \(proxy_source IN \('byop', 'managed'\)\)/);
    expect(MIGRATION).toMatch(/worker_pool text NOT NULL DEFAULT 'shared'/);
  });

  it("keeps sessions and proxies away from customers", () => {
    expect(MIGRATION).toMatch(/REVOKE ALL ON public\.channel_sessions, public\.channel_proxies FROM anon, authenticated/);
    expect(MIGRATION).not.toMatch(/POLICY[^;]*ON public\.channel_(sessions|proxies)/);
    // The column grant for connections must not expose lease or proxy ids.
    const grant = MIGRATION.match(/GRANT SELECT \(([^)]*)\)\s+ON public\.channel_connections/)?.[1] ?? "";
    expect(grant).not.toMatch(/proxy_id|worker_id|lease_expires_at/);
  });

  it("adds a new agent event kind instead of reusing reply_received", () => {
    expect(MIGRATION).toMatch(/'channel_reply_received'\)\)/);
    expect(MIGRATION).toMatch(/VALUES \(NEW\.user_id, 'channel_reply_received', NEW\.id/);
  });

  it("treats a non-current subscription as free and locks the owner while counting", () => {
    const limit = MIGRATION.slice(MIGRATION.indexOf("FUNCTION public.channel_connection_limit"));
    const limitBody = limit.slice(0, limit.indexOf("$$;"));
    expect(limitBody).toMatch(/account_status/);
    expect(limitBody).toMatch(/'locked', 'paused', 'cancelled'/);
    expect(limitBody).toMatch(/'cancelled', 'canceled', 'unpaid', 'incomplete_expired'/);
    const trigger = MIGRATION.slice(MIGRATION.indexOf("FUNCTION public.channel_connections_enforce_limit"));
    expect(trigger.slice(0, trigger.indexOf("$$;"))).toContain(
      "pg_advisory_xact_lock(hashtextextended('channel-connections:'",
    );
  });

  it("counts claimed and sending rows against the cap, and will not requeue a send that may have happened", () => {
    const claim = MIGRATION.slice(MIGRATION.indexOf("FUNCTION public.claim_channel_actions"));
    const body = claim.slice(0, claim.indexOf("$$;"));
    expect(body).toContain("FOR UPDATE");
    expect(body).toContain("room AS MATERIALIZED");
    expect(body).toContain("SELECT DISTINCT connection_id, kind FROM due");
    expect(body).toContain("channel_actions_remaining");
    expect(body).toMatch(/attempts >= 3/);
    const remaining = MIGRATION.slice(MIGRATION.indexOf("FUNCTION public.channel_actions_remaining"));
    const remainingBody = remaining.slice(0, remaining.indexOf("$$;"));
    expect(remainingBody).toMatch(/interval '8 days'/);
    expect(remainingBody).toMatch(/a\.completed_at >= v_since/);
    expect(remainingBody).toMatch(/a\.status IN \('claimed', 'sending'\)/);
    expect(MIGRATION).toContain("CREATE INDEX IF NOT EXISTS channel_actions_cap_idx");
    expect(body).toMatch(/status = 'sending'/);
    expect(body).toMatch(/a\.status = 'sending'/);
    const last = MIGRATION.slice(MIGRATION.indexOf("FUNCTION public.channel_action_still_sendable"));
    const lastBody = last.slice(0, last.indexOf("$$;"));
    expect(lastBody).toContain("lease_expires_at");
    expect(lastBody).toMatch(/c\.worker_id IS DISTINCT FROM p_worker_id/);
    expect(lastBody).toMatch(/SET status = 'sending'/);
  });

  it("never fails Publish over the health allowlist", () => {
    const block = MIGRATION.slice(MIGRATION.indexOf("DO $health$"));
    expect(block.slice(0, block.indexOf("$health$;"))).not.toMatch(/RAISE EXCEPTION/);
  });
});

describe("plan gating (D4)", () => {
  it("maps every plan, including legacy elite and unknown ids", () => {
    expect(channelConnectionLimit("free")).toBe(0);
    expect(channelConnectionLimit("starter")).toBe(1);
    expect(channelConnectionLimit("growth")).toBe(3);
    expect(channelConnectionLimit("pro")).toBe(3);
    expect(channelConnectionLimit("elite")).toBe(3);
    expect(channelConnectionLimit("agency")).toBe(10);
    expect(channelConnectionLimit(null)).toBe(0);
    expect(channelConnectionLimit("something-new")).toBe(0);
  });
});

describe("daily caps", () => {
  it("clamps what a user asks for and drops unknown keys", () => {
    expect(clampDailyLimits({ linkedin_connect: 500, linkedin_dm: -3, whatsapp_message: "12", nope: 9 }))
      .toEqual({ linkedin_connect: 25, linkedin_dm: 0, whatsapp_message: 12 });
    expect(clampDailyLimits(null)).toEqual({});
  });

  it("warms up from 30% to full over a week", () => {
    const start = new Date("2026-12-01T00:00:00Z");
    const at = (d: number) => new Date(start.getTime() + d * 86_400_000);
    expect(effectiveDailyLimit("linkedin_connect", undefined, start, at(0))).toBe(4);
    expect(effectiveDailyLimit("linkedin_connect", undefined, start, at(3))).toBe(9);
    expect(effectiveDailyLimit("linkedin_connect", undefined, start, at(7))).toBe(15);
    expect(effectiveDailyLimit("linkedin_connect", 999, start, at(30))).toBe(25);
  });

  it("keeps an explicit 0 at 0, and only floors a positive allowance up to 1", () => {
    const start = new Date("2026-12-01T00:00:00Z");
    const later = new Date(start.getTime() + 30 * 86_400_000);
    expect(effectiveDailyLimit("linkedin_connect", 0, start, start)).toBe(0);
    expect(effectiveDailyLimit("whatsapp_message", 0, start, later)).toBe(0);
    expect(effectiveDailyLimit("linkedin_dm", 1, start, start)).toBe(1);
    const fn = MIGRATION.slice(MIGRATION.indexOf("FUNCTION public.channel_action_limit"));
    const body = fn.slice(0, fn.indexOf("$$;"));
    expect(body).toMatch(/IF v_wanted <= 0 THEN/);
    expect(body).toMatch(/RETURN 0;/);
    expect(body).toMatch(/greatest\(1, floor\(v_wanted \* v_ramp\)\)/);
  });
});

describe("linking senders to leads", () => {
  it("normalises phone numbers to WhatsApp's id", () => {
    expect(normalizePhone("+1 (917) 555-0100")).toBe("19175550100");
    expect(normalizePhone("00 44 20 7946 0958")).toBe("442079460958");
    expect(normalizePhone("(917) 555-0100", "US")).toBe("19175550100");
    expect(normalizePhone("1-917-555-0100", "United States")).toBe("19175550100");
    expect(normalizePhone("020 7946 0958", "GB")).toBe("442079460958");
    expect(normalizePhone("020 7946 0958", "UK")).toBe("442079460958");
    expect(normalizePhone("19175550100@s.whatsapp.net")).toBe("19175550100");
    expect(normalizePhone("19175550100:12@s.whatsapp.net")).toBe("19175550100");
  });

  it("refuses to guess a national number with no country", () => {
    expect(normalizePhone("(917) 555-0100")).toBeNull();
    expect(normalizePhone("12")).toBeNull();
    expect(normalizePhone(null)).toBeNull();
  });

  it("reads LinkedIn profile slugs", () => {
    expect(linkedinSlug("https://www.linkedin.com/in/Brandon-Yakubov/?utm=x")).toBe("brandon-yakubov");
    expect(linkedinSlug("linkedin.com/in/jos%C3%A9-ortiz")).toBe("josé-ortiz");
    expect(linkedinSlug("https://linkedin.com/company/outreign")).toBeNull();
  });

  it("reads lead countries", () => {
    expect(countryCode("us")).toBe("US");
    expect(countryCode("United Kingdom")).toBe("GB");
    expect(countryCode("Atlantis")).toBeNull();
  });

  it("picks the lead we last contacted when several match", () => {
    const picked = pickLead([
      { id: "old", last_touch_at: "2026-11-01T00:00:00Z", created_at: "2026-10-01T00:00:00Z" },
      { id: "recent", last_touch_at: "2026-12-09T00:00:00Z", created_at: "2026-09-01T00:00:00Z" },
      { id: "never", last_touch_at: null, created_at: "2026-12-10T00:00:00Z" },
    ]);
    expect(picked?.id).toBe("recent");
    expect(pickLead([])).toBeNull();
  });

  it("creates an inbound lead without spending credits", () => {
    const lead = autoCreatedLead("whatsapp", "owner", { external_id: "19175550100", display_name: "Sam" });
    expect(lead).toMatchObject({
      user_id: "owner", contact_name: "Sam", contact_phone: "+19175550100",
      source: "whatsapp_inbound", pipeline_stage: "new",
    });
  });
});

describe("encryption (D2)", () => {
  const kek = new Uint8Array(32).map((_, i) => i + 1);

  it("round-trips a secret bound to its row", async () => {
    const sealed = await seal("http://user:pa55@gate.example.com:7000", kek, 1, "proxy:abc");
    const row = sealedToRow(sealed);
    expect(row.ciphertext.startsWith("\\x")).toBe(true);
    expect(row.ciphertext).not.toContain("pa55");
    expect(await open(rowToSealed(row), kek, "proxy:abc")).toBe("http://user:pa55@gate.example.com:7000");
  });

  it("will not open a blob copied onto another row, or with the wrong key", async () => {
    const sealed = await seal("secret", kek, 1, "connection:1");
    await expect(open(sealed, kek, "connection:2")).rejects.toBeTruthy();
    await expect(open(sealed, new Uint8Array(32), "connection:1")).rejects.toBeTruthy();
  });

  it("round-trips bytea and validates the KEK", () => {
    expect([...fromBytea(toBytea(new Uint8Array([0, 15, 255])))]).toEqual([0, 15, 255]);
    expect(() => decodeKek(btoa("short"))).toThrow();
  });

  it("keeps passwords, cookies and proxy credentials out of logs", () => {
    const out = JSON.stringify(redact({
      email: "a@b.co", password: "hunter2", li_at: "AQED...", proxy: "socks5://u:p@h:1",
      nested: { note: "via http://bob:secret@proxy.io:8080 ok", authorization: "Bearer x" },
    }));
    for (const s of ["hunter2", "AQED", "u:p@", "bob:secret", "Bearer x"]) expect(out).not.toContain(s);
    expect(out).toContain("a@b.co");
    expect(out).toContain("http://[redacted]@proxy.io:8080");
  });
});

describe("one conversation across channels for the AI", () => {
  const rows = [
    { channel: "whatsapp", direction: "inbound", kind: "message", occurred_at: "2026-12-10T15:00:00Z",
      subject: null, body_text: "Saw your email, can we talk Friday?" },
    { channel: "email", direction: "outbound", kind: "message", occurred_at: "2026-12-08T14:00:00Z",
      subject: "Your SDR hire", body_text: "Hi Sam,\nSaw the founding SDR post.\n\nOn Mon, Dec 7 Sam wrote:\n> old" },
    { channel: "linkedin", direction: "inbound", kind: "connection_accepted", occurred_at: "2026-12-09T10:00:00Z",
      subject: null, body_text: null },
  ];

  it("orders events in time and strips quoted email history", () => {
    const events = toConversation(rows);
    expect(events.map((e) => e.channel)).toEqual(["email", "linkedin", "whatsapp"]);
    expect(events[0].text).toBe("Hi Sam,\nSaw the founding SDR post.");
    expect(lastInboundChannel(events)).toBe("whatsapp");
  });

  it("renders a prompt the reply engine can read", () => {
    const text = renderConversationForPrompt(toConversation(rows));
    expect(text.split("\n")).toEqual([
      '2026-12-08 Email, we wrote (subject "Your SDR hire"): Hi Sam, Saw the founding SDR post.',
      "2026-12-09 LinkedIn, they accepted our connection request",
      "2026-12-10 WhatsApp, they wrote: Saw your email, can we talk Friday?",
    ]);
  });

  it("strips quoted replies only at the quote", () => {
    expect(stripQuoted("Yes please.\n\nOn Tue, Dec 8, 2026 at 9:00 AM Brandon wrote:\n> hi")).toBe("Yes please.");
    expect(stripQuoted("No quote here")).toBe("No quote here");
  });
});

describe("step channels", () => {
  it("maps each non-email step to the outbox action it becomes", () => {
    expect(actionKindForStepChannel("email")).toBeNull();
    expect(actionKindForStepChannel("whatsapp")).toBe("whatsapp_message");
    expect(actionKindForStepChannel("linkedin_connect")).toBe("linkedin_connect");
    expect(isStepChannel("sms")).toBe(false);
  });
});

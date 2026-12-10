import { readFileSync } from "node:fs";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { PG_BOOTSTRAP_SQL } from "./test-support/pg-bootstrap";

/**
 * The manual claim and the credit-plus-lead save, against Postgres.
 *
 * Two "Run now" requests used to both pass a read of claimed_at and both
 * save the same lead. The claim function inserts or updates in one statement,
 * and only when the previous claim is free. The save function takes the
 * credit and writes the lead and its signal in one transaction, so a signal
 * insert failure cannot leave the credit spent.
 */
const METER = readFileSync("drizzle/migrations/0049_restore_app_search_meter.sql", "utf8");
const FINDER = readFileSync("drizzle/migrations/0139_signal_lead_finder.sql", "utf8");
const SQL = readFileSync("drizzle/migrations/0140_signal_finder_run_guards.sql", "utf8");
const CRON_CLAIM = FINDER.slice(
  FINDER.indexOf("CREATE OR REPLACE FUNCTION public.claim_signal_finder_user"),
  FINDER.indexOf("CREATE OR REPLACE FUNCTION public.trigger_signal_finder"),
);

const PG_URL = process.env.AUDIT_PG_URL ?? "postgresql://audit:audit@127.0.0.1/audit_test";
type Pg = ReturnType<typeof postgres>;
let dbCounter = 0;

const SCHEMA = `
CREATE TABLE public.subscriptions (
  user_id uuid PRIMARY KEY,
  search_credits_remaining integer NOT NULL DEFAULT 0,
  daily_searches_used integer NOT NULL DEFAULT 0
);
CREATE TABLE public.search_transactions (
  id bigserial PRIMARY KEY,
  user_id uuid,
  type text,
  amount integer,
  balance_after integer,
  description text
);
CREATE TABLE public.leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  contact_name text NOT NULL,
  contact_email text,
  company_name text NOT NULL,
  company_website text,
  job_title text,
  industry text,
  company_size text,
  linkedin_url text,
  source text,
  lead_status text NOT NULL DEFAULT 'discovered',
  pipeline_stage text NOT NULL DEFAULT 'new',
  enrichment_status text
);
CREATE TABLE public.signal_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  lead_id uuid NOT NULL REFERENCES public.leads(id),
  signal_type text NOT NULL,
  source text,
  weight integer NOT NULL DEFAULT 20,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.signal_finder_settings (
  user_id uuid PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  leads_per_day integer NOT NULL DEFAULT 10,
  window_days integer NOT NULL DEFAULT 14,
  scan_cursor integer NOT NULL DEFAULT 0,
  leads_day date,
  leads_today integer NOT NULL DEFAULT 0,
  next_run_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  last_run_at timestamptz,
  last_result jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
`;

async function withPg(ctx: { skip: () => void }, run: (sql: Pg) => Promise<void>) {
  let admin: Pg | null = null;
  try {
    admin = postgres(PG_URL, { max: 1, connect_timeout: 2 });
    await admin`select 1`;
  } catch (err) {
    if (admin) await admin.end({ timeout: 1 });
    if (process.env.AUDIT_PG_REQUIRED === "1") {
      throw new Error(`AUDIT_PG_REQUIRED is set but ${PG_URL} is not reachable: ${err instanceof Error ? err.message : err}`);
    }
    ctx.skip();
    return;
  }
  const name = `sigfind_${process.pid}_${Date.now().toString(36)}_${dbCounter++}`;
  const url = new URL(PG_URL);
  url.pathname = `/${name}`;
  let sql: Pg | null = null;
  try {
    await admin.unsafe(`CREATE DATABASE "${name}"`);
    sql = postgres(url.toString(), { max: 4, connect_timeout: 5 });
    await sql.unsafe(PG_BOOTSTRAP_SQL);
    await sql.unsafe(SCHEMA);
    await sql.unsafe(METER);
    await sql.unsafe(CRON_CLAIM);
    await sql.unsafe(SQL);
    await run(sql);
  } finally {
    if (sql) await sql.end({ timeout: 2 });
    await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    await admin.end({ timeout: 2 });
  }
}

type SaveResult = { ok: boolean; reason?: string; lead_id?: string; message?: string };

async function save(sql: Pg, user: string, charge: boolean, name = "Ada"): Promise<SaveResult> {
  const [row] = await sql<{ result: SaveResult }[]>`
    SELECT public.save_signal_lead(
      ${user}::uuid,
      ${charge},
      ${`Signal lead: ${name} at Ledgerly`},
      ${sql.json({
        contact_name: name,
        company_name: "Ledgerly",
        contact_email: `${name.toLowerCase()}@ledgerly.com`,
        company_website: "https://ledgerly.com",
      })},
      ${sql.json({
        occurred_at: "2026-12-01T00:00:00.000Z",
        source: "ats:greenhouse",
        metadata: { why: "soc2", found_by: "signal_finder" },
      })}
    ) AS result`;
  return row.result;
}

async function credits(sql: Pg, user: string): Promise<number> {
  const [row] = await sql<{ search_credits_remaining: number }[]>`
    SELECT search_credits_remaining FROM public.subscriptions WHERE user_id = ${user}::uuid`;
  return row.search_credits_remaining;
}

async function seed(sql: Pg, balance: number): Promise<string> {
  const user = crypto.randomUUID();
  await sql`INSERT INTO public.subscriptions (user_id, search_credits_remaining) VALUES (${user}::uuid, ${balance})`;
  return user;
}

describe("claim_signal_finder_manual", () => {
  it("lets one of two overlapping claims win, and keeps the cron off that user", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = crypto.randomUUID();
      const [first, second] = await Promise.all([
        sql<{ claimed: boolean }[]>`SELECT public.claim_signal_finder_manual(${user}::uuid) AS claimed`,
        sql<{ claimed: boolean }[]>`SELECT public.claim_signal_finder_manual(${user}::uuid) AS claimed`,
      ]);
      expect([first[0].claimed, second[0].claimed].sort()).toEqual([false, true]);

      const [stamp] = await sql<{ claimed_at: Date }[]>`
        SELECT claimed_at FROM public.signal_finder_settings WHERE user_id = ${user}::uuid`;
      const again = await sql<{ claimed: boolean }[]>`
        SELECT public.claim_signal_finder_manual(${user}::uuid) AS claimed`;
      expect(again[0].claimed).toBe(false);
      const [stamp2] = await sql<{ claimed_at: Date }[]>`
        SELECT claimed_at FROM public.signal_finder_settings WHERE user_id = ${user}::uuid`;
      expect(stamp2.claimed_at).toEqual(stamp.claimed_at);

      await sql`
        UPDATE public.signal_finder_settings
           SET enabled = true, next_run_at = now() - interval '1 minute'
         WHERE user_id = ${user}::uuid`;
      const [busy] = await sql<{ user_id: string | null }[]>`SELECT public.claim_signal_finder_user() AS user_id`;
      expect(busy.user_id).toBeNull();

      await sql`
        UPDATE public.signal_finder_settings
           SET claimed_at = now() - interval '16 minutes'
         WHERE user_id = ${user}::uuid`;
      const [free] = await sql<{ user_id: string | null }[]>`SELECT public.claim_signal_finder_user() AS user_id`;
      expect(free.user_id).toBe(user);
    });
  });

  it("is not executable by a signed-in user, and refuses one inside the function too", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = crypto.randomUUID();
      const [authn] = await sql<{ ok: boolean }[]>`
        SELECT has_function_privilege('authenticated', 'public.claim_signal_finder_manual(uuid)', 'execute') AS ok`;
      const [anon] = await sql<{ ok: boolean }[]>`
        SELECT has_function_privilege('anon', 'public.claim_signal_finder_manual(uuid)', 'execute') AS ok`;
      const [service] = await sql<{ ok: boolean }[]>`
        SELECT has_function_privilege('service_role', 'public.claim_signal_finder_manual(uuid)', 'execute') AS ok`;
      expect(authn.ok).toBe(false);
      expect(anon.ok).toBe(false);
      expect(service.ok).toBe(true);

      await expect(sql.begin(async (tx) => {
        await tx`SET LOCAL ROLE authenticated`;
        await tx`SELECT public.claim_signal_finder_manual(${user}::uuid)`;
      })).rejects.toThrow(/permission denied/i);

      await expect(sql.begin(async (tx) => {
        await tx`SELECT set_config('app.role', 'authenticated', true)`;
        await tx`SELECT public.claim_signal_finder_manual(${user}::uuid)`;
      })).rejects.toThrow(/claim_signal_finder_manual denied/);
    });
  });

  it("can be applied twice", async (ctx) => {
    await withPg(ctx, async (sql) => {
      await sql.unsafe(SQL);
      const user = crypto.randomUUID();
      const [row] = await sql<{ claimed: boolean }[]>`
        SELECT public.claim_signal_finder_manual(${user}::uuid) AS claimed`;
      expect(row.claimed).toBe(true);
    });
  });
});

describe("save_signal_lead", () => {
  it("takes one credit and writes the lead and the signal together", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = await seed(sql, 5);
      const result = await save(sql, user, true);
      expect(result.ok).toBe(true);
      expect(result.lead_id).toBeTruthy();
      expect(await credits(sql, user)).toBe(4);
      const [lead] = await sql<{ source: string; contact_email: string }[]>`
        SELECT source, contact_email FROM public.leads WHERE id = ${result.lead_id}::uuid`;
      expect(lead.source).toBe("signal_finder");
      expect(lead.contact_email).toBe("ada@ledgerly.com");
      const [signal] = await sql<{ signal_type: string; metadata: { found_by: string } }[]>`
        SELECT signal_type, metadata FROM public.signal_events WHERE lead_id = ${result.lead_id}::uuid`;
      expect(signal.signal_type).toBe("hiring_gtm");
      expect(signal.metadata.found_by).toBe("signal_finder");
      const txs = await sql`SELECT amount FROM public.search_transactions WHERE user_id = ${user}::uuid`;
      expect(txs).toEqual([{ amount: -1 }]);
    });
  });

  it("does not charge an admin", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = await seed(sql, 5);
      const result = await save(sql, user, false);
      expect(result.ok).toBe(true);
      expect(await credits(sql, user)).toBe(5);
      const txs = await sql`SELECT 1 FROM public.search_transactions WHERE user_id = ${user}::uuid`;
      expect(txs).toHaveLength(0);
    });
  });

  it("saves nothing and charges nothing when the balance is empty", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = await seed(sql, 0);
      const result = await save(sql, user, true);
      expect(result).toMatchObject({ ok: false, reason: "insufficient" });
      const leads = await sql`SELECT 1 FROM public.leads WHERE user_id = ${user}::uuid`;
      expect(leads).toHaveLength(0);
      expect(await credits(sql, user)).toBe(0);
    });
  });

  it("rolls the credit back when the signal insert fails", async (ctx) => {
    await withPg(ctx, async (sql) => {
      await sql.unsafe(`
        CREATE FUNCTION public.fail_signal() RETURNS trigger LANGUAGE plpgsql AS $fn$
        BEGIN RAISE EXCEPTION 'signal down'; END $fn$;
        CREATE TRIGGER fail_signal BEFORE INSERT ON public.signal_events
        FOR EACH ROW EXECUTE FUNCTION public.fail_signal();
      `);
      const user = await seed(sql, 5);
      const result = await save(sql, user, true);
      expect(result.ok).toBe(false);
      expect(result.reason).toBe("save_failed");
      expect(result.message).toMatch(/signal down/);
      expect(await credits(sql, user)).toBe(5);
      const leads = await sql`SELECT 1 FROM public.leads`;
      expect(leads).toHaveLength(0);
      const txs = await sql`SELECT 1 FROM public.search_transactions`;
      expect(txs).toHaveLength(0);
    });
  });

  it("lets only one of two racing saves spend the last credit", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = await seed(sql, 1);
      const [a, b] = await Promise.all([
        save(sql, user, true, "Ada"),
        save(sql, user, true, "Bea"),
      ]);
      const oks = [a, b].filter((r) => r.ok);
      expect(oks).toHaveLength(1);
      expect([a, b].some((r) => r.reason === "insufficient")).toBe(true);
      expect(await credits(sql, user)).toBe(0);
      const leads = await sql`SELECT contact_name FROM public.leads WHERE user_id = ${user}::uuid`;
      expect(leads).toHaveLength(1);
    });
  });

  it("refuses a caller who is not the service role", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = await seed(sql, 5);
      const [service] = await sql<{ ok: boolean }[]>`
        SELECT has_function_privilege(
          'service_role',
          'public.save_signal_lead(uuid, boolean, text, jsonb, jsonb)',
          'execute'
        ) AS ok`;
      const [authn] = await sql<{ ok: boolean }[]>`
        SELECT has_function_privilege(
          'authenticated',
          'public.save_signal_lead(uuid, boolean, text, jsonb, jsonb)',
          'execute'
        ) AS ok`;
      expect(service.ok).toBe(true);
      expect(authn.ok).toBe(false);
      await expect(sql.begin(async (tx) => {
        await tx`SELECT set_config('app.role', 'authenticated', true)`;
        await tx`SELECT public.save_signal_lead(
          ${user}::uuid, true, 'x',
          '{"contact_name":"A","company_name":"B"}'::jsonb,
          '{}'::jsonb
        )`;
      })).rejects.toThrow(/save_signal_lead denied/);
      expect(await credits(sql, user)).toBe(5);
    });
  });
});

import { readFileSync } from "node:fs";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { PG_BOOTSTRAP_SQL } from "./test-support/pg-bootstrap";

/**
 * Caps, leases and plan state for the multichannel outbox, against Postgres.
 *
 * The unit job has no database and skips this file. The audit-db job runs it
 * with AUDIT_PG_REQUIRED set. Nothing here connects to production.
 */
const MIGRATION = readFileSync("drizzle/migrations/0145_multichannel_foundation.sql", "utf8");
const PG_URL = process.env.AUDIT_PG_URL ?? "postgresql://audit:audit@127.0.0.1/audit_test";
type Pg = ReturnType<typeof postgres>;
let dbCounter = 0;

const SCHEMA = `
CREATE TABLE public.subscriptions (
  user_id uuid PRIMARY KEY,
  plan text,
  status text,
  account_status text,
  updated_at timestamptz
);
CREATE TABLE public.leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  linkedin_url text,
  demo_seed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.email_sequences (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE public.sequence_steps (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sequence_id uuid);
CREATE TABLE public.sequence_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  status text
);
CREATE TABLE public.sent_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  lead_id uuid,
  status text,
  gmail_thread_id text,
  reply_to_gmail_thread_id text,
  subject text,
  body_text text,
  sent_at timestamptz,
  created_at timestamptz DEFAULT now(),
  enrollment_id uuid,
  error_message text
);
CREATE TABLE public.reply_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  lead_id uuid,
  subject text,
  reply_body text,
  replied_at timestamptz,
  read boolean DEFAULT false
);
CREATE TABLE public.agent_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  kind text NOT NULL,
  ref_id uuid NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  not_before timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  processed_at timestamptz,
  agent_config_id uuid,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind, ref_id)
);
CREATE TABLE public.schema_contract (
  table_name text NOT NULL,
  column_name text NOT NULL,
  note text,
  PRIMARY KEY (table_name, column_name)
);
CREATE OR REPLACE FUNCTION public.agent_mission_workspace_owner() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
`;

const HOURS = { start: "00:00", end: "24:00", days: [1, 2, 3, 4, 5, 6, 7] };

type DbError = { code?: string; message?: string };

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
  const name = `mch_${process.pid}_${Date.now().toString(36)}_${dbCounter++}`;
  const url = new URL(PG_URL);
  url.pathname = `/${name}`;
  let sql: Pg | null = null;
  try {
    await admin.unsafe(`CREATE DATABASE "${name}"`);
    sql = postgres(url.toString(), { max: 4, connect_timeout: 5 });
    await sql.unsafe(PG_BOOTSTRAP_SQL);
    await sql.unsafe(SCHEMA);
    await sql.unsafe(MIGRATION);
    await run(sql);
  } finally {
    if (sql) await sql.end({ timeout: 2 });
    await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    await admin.end({ timeout: 2 });
  }
}

type Account = { user: string; worker: string; lead: string; connectionId: string };

async function seedLinkedIn(
  sql: Pg,
  opts: { warmupOld?: boolean; limits?: Record<string, number>; weekly?: number } = {},
): Promise<Account> {
  const user = crypto.randomUUID();
  const worker = `w-${user.slice(0, 8)}`;
  const lead = crypto.randomUUID();
  await sql`INSERT INTO public.subscriptions (user_id, plan, status, account_status, updated_at)
    VALUES (${user}::uuid, 'pro', 'active', 'active', now())`;
  await sql`INSERT INTO public.leads (id, user_id) VALUES (${lead}::uuid, ${user}::uuid)`;
  const warmup = opts.warmupOld ? sql`now() - interval '30 days'` : sql`now()`;
  const [conn] = await sql<{ id: string }[]>`
    INSERT INTO public.channel_connections (
      user_id, channel, provider, status, timezone, working_hours,
      warmup_started_at, worker_id, lease_expires_at, risk_accepted_at,
      daily_limits, weekly_invites, weekly_invites_week
    ) VALUES (
      ${user}::uuid, 'linkedin', 'playwright', 'active', 'UTC',
      ${sql.json(HOURS)},
      ${warmup},
      ${worker},
      now() + interval '1 hour',
      now(),
      ${sql.json(opts.limits ?? {})},
      ${opts.weekly ?? 0},
      date_trunc('week', now() AT TIME ZONE 'UTC')::date
    ) RETURNING id`;
  return { user, worker, lead, connectionId: conn.id };
}

async function queue(sql: Pg, account: Account, n: number, kind = "linkedin_connect") {
  await sql`
    INSERT INTO public.channel_actions (user_id, lead_id, connection_id, kind, source, status, run_after)
    SELECT ${account.user}::uuid, ${account.lead}::uuid, ${account.connectionId}::uuid,
           ${kind}, 'manual', 'queued', now()
      FROM generate_series(1, ${n})`;
}

function claim(sql: Pg, worker: string, limit = 50) {
  return sql<{ id: string; status: string; attempts: number; kind: string }[]>`
    SELECT id, status, attempts, kind FROM public.claim_channel_actions(${worker}, ${limit})`;
}

describe("claim_channel_actions stays inside the cap", () => {
  it("never hands out more than today's warm-up cap, including inside one claim", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const account = await seedLinkedIn(sql);
      await queue(sql, account, 10);
      const [limit] = await sql<{ n: number }[]>`
        SELECT public.channel_action_limit(${account.connectionId}::uuid, 'linkedin_connect') AS n`;
      expect(limit.n).toBe(4);

      const first = await claim(sql, account.worker);
      expect(first).toHaveLength(4);
      expect(new Set(first.map((row) => row.kind))).toEqual(new Set(["linkedin_connect"]));
      const second = await claim(sql, account.worker);
      expect(second).toHaveLength(0);
      const [held] = await sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM public.channel_actions
         WHERE connection_id = ${account.connectionId}::uuid AND status = 'claimed'`;
      expect(held.n).toBe(4);
    });
  });

  it("counts actions already claimed, so a later claim only gets the room left", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const account = await seedLinkedIn(sql);
      await queue(sql, account, 10);
      expect(await claim(sql, account.worker, 2)).toHaveLength(2);
      expect(await claim(sql, account.worker)).toHaveLength(2);
      expect(await claim(sql, account.worker)).toHaveLength(0);
    });
  });

  it("counts sent rows the counter missed, and does not count them twice when the counter has them", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const missed = await seedLinkedIn(sql);
      await sql`
        INSERT INTO public.channel_actions (
          user_id, lead_id, connection_id, kind, source, status, completed_at
        )
        SELECT ${missed.user}::uuid, ${missed.lead}::uuid, ${missed.connectionId}::uuid,
               'linkedin_connect', 'manual', 'sent', now()
          FROM generate_series(1, 4)`;
      await queue(sql, missed, 5);
      expect(await claim(sql, missed.worker)).toHaveLength(0);

      const covered = await seedLinkedIn(sql, { warmupOld: true, limits: { linkedin_connect: 4 } });
      await sql`
        UPDATE public.channel_connections
           SET counters = ${sql.json({ linkedin_connect: 2 })},
               counters_date = (now() AT TIME ZONE 'UTC')::date
         WHERE id = ${covered.connectionId}::uuid`;
      await sql`
        INSERT INTO public.channel_actions (
          user_id, lead_id, connection_id, kind, source, status, completed_at
        )
        SELECT ${covered.user}::uuid, ${covered.lead}::uuid, ${covered.connectionId}::uuid,
               'linkedin_connect', 'manual', 'sent', now()
          FROM generate_series(1, 2)`;
      await queue(sql, covered, 5);
      expect(await claim(sql, covered.worker)).toHaveLength(2);
    });
  });

  it("applies the weekly invitation ceiling as well as the daily one", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const account = await seedLinkedIn(sql, { warmupOld: true, weekly: 99 });
      await queue(sql, account, 10);
      expect(await claim(sql, account.worker)).toHaveLength(1);

      // Sent earlier this week, not recorded in weekly_invites. Dated at the
      // start of the week so they are not also "sent today" (which would hit
      // the daily cap first). On Monday that instant is today, so the daily
      // cap is what closes the account instead.
      const missed = await seedLinkedIn(sql, { warmupOld: true, weekly: 0 });
      await sql`
        INSERT INTO public.channel_actions (
          user_id, lead_id, connection_id, kind, source, status, completed_at
        )
        SELECT ${missed.user}::uuid, ${missed.lead}::uuid, ${missed.connectionId}::uuid,
               'linkedin_connect', 'manual', 'sent',
               (date_trunc('week', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')
          FROM generate_series(1, 99)`;
      await queue(sql, missed, 10);
      const [dow] = await sql<{ monday: boolean }[]>`
        SELECT extract(isodow FROM now() AT TIME ZONE 'UTC') = 1 AS monday`;
      expect(await claim(sql, missed.worker)).toHaveLength(dow.monday ? 0 : 1);
    });
  });

  it("counts a row already marked sending against the cap", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const account = await seedLinkedIn(sql, { warmupOld: true, limits: { linkedin_connect: 1 } });
      await queue(sql, account, 1);
      const [claimed] = await claim(sql, account.worker);
      const [marked] = await sql<{ result: { ok: boolean } }[]>`
        SELECT public.channel_action_still_sendable(${claimed.id}::uuid, ${account.worker}) AS result`;
      expect(marked.result.ok).toBe(true);
      await queue(sql, account, 4);
      expect(await claim(sql, account.worker)).toHaveLength(0);
    });
  });

  it("keeps two kinds on their own caps inside one claim", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const account = await seedLinkedIn(sql);
      await queue(sql, account, 10, "linkedin_connect");
      await queue(sql, account, 20, "linkedin_dm");
      const rows = await claim(sql, account.worker);
      const byKind = rows.reduce<Record<string, number>>((acc, row) => {
        acc[row.kind] = (acc[row.kind] ?? 0) + 1;
        return acc;
      }, {});
      expect(byKind).toEqual({ linkedin_connect: 4, linkedin_dm: 12 });
    });
  });

  it("does not let two concurrent claims both pass the same cap", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const account = await seedLinkedIn(sql);
      await queue(sql, account, 10);
      const [left, right] = await Promise.all([
        claim(sql, account.worker),
        claim(sql, account.worker),
      ]);
      expect(left.length + right.length).toBe(4);
      const [held] = await sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM public.channel_actions
         WHERE connection_id = ${account.connectionId}::uuid AND status = 'claimed'`;
      expect(held.n).toBe(4);
    });
  });
});

describe("a claim that may already have been sent is not put back on the queue", () => {
  it("requeues a stale claim only until three attempts, then fails it", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const account = await seedLinkedIn(sql, { warmupOld: true });
      await queue(sql, account, 1);
      let id = "";
      for (let n = 1; n <= 3; n++) {
        const rows = await claim(sql, account.worker);
        expect(rows, `attempt ${n}`).toHaveLength(1);
        expect(rows[0].attempts).toBe(n);
        id = rows[0].id;
        await sql`UPDATE public.channel_actions
          SET claimed_at = now() - interval '16 minutes' WHERE id = ${id}::uuid`;
      }
      expect(await claim(sql, account.worker)).toHaveLength(0);
      const [row] = await sql<{ status: string; attempts: number; error_message: string }[]>`
        SELECT status, attempts, error_message FROM public.channel_actions WHERE id = ${id}::uuid`;
      expect(row.status).toBe("failed");
      expect(row.attempts).toBe(3);
      expect(row.error_message).toContain("before the send started");
    });
  });

  it("marks sending on the last check and fails a stale sending row instead of retrying it", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const account = await seedLinkedIn(sql, { warmupOld: true });
      await queue(sql, account, 1);
      const [claimed] = await claim(sql, account.worker);
      const first = await sql<{ result: { ok: boolean } }[]>`
        SELECT public.channel_action_still_sendable(${claimed.id}::uuid, ${account.worker}) AS result`;
      expect(first[0].result.ok).toBe(true);
      const [sending] = await sql<{ status: string; claimed_at: Date }[]>`
        SELECT status, claimed_at FROM public.channel_actions WHERE id = ${claimed.id}::uuid`;
      expect(sending.status).toBe("sending");

      const again = await sql<{ result: { ok: boolean } }[]>`
        SELECT public.channel_action_still_sendable(${claimed.id}::uuid, ${account.worker}) AS result`;
      expect(again[0].result.ok).toBe(true);
      const [sameClock] = await sql<{ claimed_at: Date }[]>`
        SELECT claimed_at FROM public.channel_actions WHERE id = ${claimed.id}::uuid`;
      expect(sameClock.claimed_at).toEqual(sending.claimed_at);

      expect(await claim(sql, account.worker)).toHaveLength(0);
      const [still] = await sql<{ status: string }[]>`
        SELECT status FROM public.channel_actions WHERE id = ${claimed.id}::uuid`;
      expect(still.status).toBe("sending");

      await sql`UPDATE public.channel_actions
        SET claimed_at = now() - interval '16 minutes' WHERE id = ${claimed.id}::uuid`;
      expect(await claim(sql, account.worker)).toHaveLength(0);
      const [failed] = await sql<{ status: string; error_message: string }[]>`
        SELECT status, error_message FROM public.channel_actions WHERE id = ${claimed.id}::uuid`;
      expect(failed.status).toBe("failed");
      expect(failed.error_message).toContain("confirm whether it went out");
    });
  });

  it("refuses the last check when this worker no longer holds the lease, and does not mark it sending", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const account = await seedLinkedIn(sql, { warmupOld: true });
      await queue(sql, account, 1);
      const [claimed] = await claim(sql, account.worker);

      await sql`UPDATE public.channel_connections SET worker_id = 'someone-else'
        WHERE id = ${account.connectionId}::uuid`;
      const moved = await sql<{ result: { ok: boolean; reason?: string } }[]>`
        SELECT public.channel_action_still_sendable(${claimed.id}::uuid, ${account.worker}) AS result`;
      expect(moved[0].result.ok).toBe(false);
      expect(moved[0].result.reason).toContain("lease");

      await sql`UPDATE public.channel_connections
        SET worker_id = ${account.worker}, lease_expires_at = now() - interval '1 minute'
        WHERE id = ${account.connectionId}::uuid`;
      const expired = await sql<{ result: { ok: boolean; reason?: string } }[]>`
        SELECT public.channel_action_still_sendable(${claimed.id}::uuid, ${account.worker}) AS result`;
      expect(expired[0].result.ok).toBe(false);
      expect(expired[0].result.reason).toContain("lease");

      const [row] = await sql<{ status: string }[]>`
        SELECT status FROM public.channel_actions WHERE id = ${claimed.id}::uuid`;
      expect(row.status).toBe("claimed");
    });
  });
});

describe("daily limit 0 means no actions", () => {
  it("returns 0 for an explicit 0 and keeps the warm-up floor for a positive limit", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const closed = await seedLinkedIn(sql, { limits: { linkedin_connect: 0 } });
      const [zero] = await sql<{ n: number }[]>`
        SELECT public.channel_action_limit(${closed.connectionId}::uuid, 'linkedin_connect') AS n`;
      expect(zero.n).toBe(0);
      await queue(sql, closed, 5);
      expect(await claim(sql, closed.worker)).toHaveLength(0);

      const small = await seedLinkedIn(sql, { limits: { linkedin_dm: 1 } });
      const [one] = await sql<{ n: number }[]>`
        SELECT public.channel_action_limit(${small.connectionId}::uuid, 'linkedin_dm') AS n`;
      expect(one.n).toBe(1);
      await queue(sql, small, 4, "linkedin_dm");
      expect(await claim(sql, small.worker)).toHaveLength(1);
    });
  });
});

describe("connection limits follow the current subscription", () => {
  async function limitOf(sql: Pg, user: string): Promise<number> {
    const [row] = await sql<{ n: number }[]>`
      SELECT public.channel_connection_limit(${user}::uuid) AS n`;
    return row.n;
  }

  async function connect(sql: Pg, user: string): Promise<DbError | null> {
    try {
      await sql`INSERT INTO public.channel_connections (user_id, channel, provider)
        VALUES (${user}::uuid, 'whatsapp', 'baileys')`;
      return null;
    } catch (err) {
      const e = err as DbError;
      return { code: e.code, message: e.message };
    }
  }

  it("gives a cancelled, locked or unpaid subscription the free limit", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const blocked = [
        { status: "cancelled", account_status: "active" },
        { status: "canceled", account_status: "active" },
        { status: "unpaid", account_status: "active" },
        { status: "incomplete_expired", account_status: "active" },
        { status: "active", account_status: "locked" },
        { status: "active", account_status: "paused" },
        { status: "active", account_status: "cancelled" },
      ];
      for (const state of blocked) {
        const user = crypto.randomUUID();
        await sql`INSERT INTO public.subscriptions (user_id, plan, status, account_status, updated_at)
          VALUES (${user}::uuid, 'pro', ${state.status}, ${state.account_status}, now())`;
        expect(await limitOf(sql, user), JSON.stringify(state)).toBe(0);
        const err = await connect(sql, user);
        expect(err?.code, JSON.stringify(state)).toBe("23514");
        expect(err?.message).toContain("channel_limit_reached");
      }

      const missing = crypto.randomUUID();
      expect(await limitOf(sql, missing)).toBe(0);

      const current = crypto.randomUUID();
      await sql`INSERT INTO public.subscriptions (user_id, plan, status, account_status, updated_at)
        VALUES (${current}::uuid, 'pro', 'active', 'past_due', now())`;
      expect(await limitOf(sql, current)).toBe(3);
      for (let n = 0; n < 3; n++) expect(await connect(sql, current), `slot ${n}`).toBeNull();
      expect((await connect(sql, current))?.code).toBe("23514");

      const elite = crypto.randomUUID();
      await sql`INSERT INTO public.subscriptions (user_id, plan, status, account_status, updated_at)
        VALUES (${elite}::uuid, 'elite', 'active', 'active', now())`;
      expect(await limitOf(sql, elite)).toBe(3);
    });
  });

  it("does not let two concurrent inserts exceed the plan", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = crypto.randomUUID();
      await sql`INSERT INTO public.subscriptions (user_id, plan, status, account_status, updated_at)
        VALUES (${user}::uuid, 'starter', 'active', 'active', now())`;
      expect(await limitOf(sql, user)).toBe(1);
      const raced = await Promise.allSettled([
        sql`INSERT INTO public.channel_connections (user_id, channel, provider)
          VALUES (${user}::uuid, 'whatsapp', 'baileys')`,
        sql`INSERT INTO public.channel_connections (user_id, channel, provider)
          VALUES (${user}::uuid, 'whatsapp', 'baileys')`,
      ]);
      expect(raced.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const [rows] = await sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM public.channel_connections WHERE user_id = ${user}::uuid`;
      expect(rows.n).toBe(1);
    });
  });
});

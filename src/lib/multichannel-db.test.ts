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
const DEDUPE = readFileSync("drizzle/migrations/0147_channel_send_idempotency.sql", "utf8");
const RELEASE_MIGRATION = readFileSync("drizzle/migrations/0149_release_channel_action.sql", "utf8");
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
    await sql.unsafe(DEDUPE);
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

let queuedBodies = 0;

async function queue(sql: Pg, account: Account, n: number, kind = "linkedin_connect") {
  // Distinct bodies: in-flight manual sends of the same text are unique, and
  // these rows exist to fill a cap, not to be the same message twice. The
  // offset keeps a second queue() in the same test off the bodies the first
  // one left claimed or sending.
  const start = queuedBodies;
  queuedBodies += n;
  await sql`
    INSERT INTO public.channel_actions (user_id, lead_id, connection_id, kind, source, status, run_after, body_text)
    SELECT ${account.user}::uuid, ${account.lead}::uuid, ${account.connectionId}::uuid,
           ${kind}, 'manual', 'queued', now(), (g + ${start})::text
      FROM generate_series(1, ${n}) AS g`;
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

  it("computes the cap once per connection and kind, from the cap index", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const account = await seedLinkedIn(sql);
      await queue(sql, account, 10, "linkedin_connect");
      await queue(sql, account, 8, "linkedin_dm");
      // Another tenant's history must not have to be walked to price this claim.
      const other = await seedLinkedIn(sql, { warmupOld: true });
      await sql`
        INSERT INTO public.channel_actions (
          user_id, lead_id, connection_id, kind, source, status, completed_at
        )
        SELECT ${other.user}::uuid, ${other.lead}::uuid, ${other.connectionId}::uuid,
               'linkedin_connect', 'manual', 'sent', now() - interval '30 days'
          FROM generate_series(1, 50)`;

      await sql.unsafe(`
        ALTER FUNCTION public.channel_actions_remaining(uuid, text)
          RENAME TO channel_actions_remaining_impl;
        CREATE TABLE public.cap_calls (n integer NOT NULL DEFAULT 0);
        INSERT INTO public.cap_calls (n) VALUES (0);
        CREATE FUNCTION public.channel_actions_remaining(p_connection_id uuid, p_kind text)
        RETURNS integer
        LANGUAGE plpgsql
        AS $wrap$
        BEGIN
          UPDATE public.cap_calls SET n = n + 1;
          RETURN public.channel_actions_remaining_impl(p_connection_id, p_kind);
        END
        $wrap$;
      `);

      const rows = await claim(sql, account.worker);
      const byKind = rows.reduce<Record<string, number>>((acc, row) => {
        acc[row.kind] = (acc[row.kind] ?? 0) + 1;
        return acc;
      }, {});
      expect(byKind).toEqual({ linkedin_connect: 4, linkedin_dm: 8 });
      const [calls] = await sql<{ n: number }[]>`SELECT n FROM public.cap_calls`;
      expect(calls.n).toBe(2);

      const planRows = await sql.begin(async (tx) => {
        await tx`SET LOCAL enable_seqscan = off`;
        return tx<{ "QUERY PLAN": string }[]>`
          EXPLAIN
          SELECT a.status, a.completed_at, a.claimed_at, a.created_at
            FROM public.channel_actions a
           WHERE a.connection_id = ${account.connectionId}::uuid
             AND a.kind = 'linkedin_connect'
             AND a.status = 'sent'
             AND a.completed_at >= now() - interval '8 days'
          UNION ALL
          SELECT a.status, a.completed_at, a.claimed_at, a.created_at
            FROM public.channel_actions a
           WHERE a.connection_id = ${account.connectionId}::uuid
             AND a.kind = 'linkedin_connect'
             AND a.status IN ('claimed', 'sending')`;
      });
      const plan = planRows.map((row) => row["QUERY PLAN"]).join("\n");
      expect(plan).toContain("channel_actions_cap_idx");
      expect(plan).not.toContain("Seq Scan");
    });
  });

  it("still counts an old in-flight row, and not a send from outside this week", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const account = await seedLinkedIn(sql, { warmupOld: true, limits: { linkedin_connect: 4 } });
      await sql`
        INSERT INTO public.channel_actions (
          user_id, lead_id, connection_id, kind, source, status, claimed_at, claimed_by
        ) VALUES (
          ${account.user}::uuid, ${account.lead}::uuid, ${account.connectionId}::uuid,
          'linkedin_connect', 'manual', 'claimed', now() - interval '30 days', 'old-worker'
        )`;
      const [withInflight] = await sql<{ n: number }[]>`
        SELECT public.channel_actions_remaining(${account.connectionId}::uuid, 'linkedin_connect') AS n`;
      expect(withInflight.n).toBe(3);
      await sql`
        INSERT INTO public.channel_actions (
          user_id, lead_id, connection_id, kind, source, status, completed_at
        ) VALUES (
          ${account.user}::uuid, ${account.lead}::uuid, ${account.connectionId}::uuid,
          'linkedin_connect', 'manual', 'sent', now() - interval '30 days'
        )`;
      const [withOldSend] = await sql<{ n: number }[]>`
        SELECT public.channel_actions_remaining(${account.connectionId}::uuid, 'linkedin_connect') AS n`;
      expect(withOldSend.n).toBe(3);
    });
  });
});

describe("stopping a sequence leaves a send already in flight", () => {
  it("cancels queued rows and still lets the worker record the sending one", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const account = await seedLinkedIn(sql, { warmupOld: true, limits: { linkedin_connect: 2 } });
      const [enrollment] = await sql<{ id: string }[]>`
        INSERT INTO public.sequence_enrollments (status) VALUES ('active') RETURNING id`;
      const [sending] = await sql<{ id: string }[]>`
        INSERT INTO public.channel_actions (
          user_id, lead_id, connection_id, enrollment_id, kind, source, status, claimed_by, claimed_at
        ) VALUES (
          ${account.user}::uuid, ${account.lead}::uuid, ${account.connectionId}::uuid,
          ${enrollment.id}::uuid, 'linkedin_connect', 'sequence', 'sending', ${account.worker}, now()
        ) RETURNING id`;
      await sql`
        INSERT INTO public.channel_actions (
          user_id, lead_id, connection_id, enrollment_id, kind, source, status
        ) VALUES (
          ${account.user}::uuid, ${account.lead}::uuid, ${account.connectionId}::uuid,
          ${enrollment.id}::uuid, 'linkedin_connect', 'sequence', 'queued'
        )`;

      await sql`SELECT public.cancel_queued_sequence_mail(${enrollment.id}::uuid, 'reply')`;
      const states = await sql<{ status: string }[]>`
        SELECT status FROM public.channel_actions WHERE enrollment_id = ${enrollment.id}::uuid ORDER BY status`;
      expect(states.map((row) => row.status)).toEqual(["cancelled", "sending"]);

      const recorded = await sql<{ id: string }[]>`
        UPDATE public.channel_actions
           SET status = 'sent', completed_at = now()
         WHERE id = ${sending.id}::uuid
           AND status = 'sending'
        RETURNING id`;
      expect(recorded).toHaveLength(1);
      const [left] = await sql<{ n: number }[]>`
        SELECT public.channel_actions_remaining(${account.connectionId}::uuid, 'linkedin_connect') AS n`;
      expect(left.n).toBe(1);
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

describe("an in-flight manual send cannot be queued twice", () => {
  it("rejects the same body and the same idempotency key, and allows a sequence or a finished send", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const account = await seedLinkedIn(sql);
      await sql`
        INSERT INTO public.channel_actions (
          user_id, lead_id, connection_id, kind, source, status, body_text, idempotency_key
        ) VALUES (
          ${account.user}::uuid, ${account.lead}::uuid, ${account.connectionId}::uuid,
          'linkedin_dm', 'manual', 'queued', 'Hello', 'click-1'
        )`;

      const sameBody = sql`
        INSERT INTO public.channel_actions (
          user_id, lead_id, connection_id, kind, source, status, body_text
        ) VALUES (
          ${account.user}::uuid, ${account.lead}::uuid, ${account.connectionId}::uuid,
          'linkedin_dm', 'manual', 'queued', 'Hello'
        )`;
      await expect(sameBody).rejects.toMatchObject({ code: "23505" });

      const sameKey = sql`
        INSERT INTO public.channel_actions (
          user_id, lead_id, connection_id, kind, source, status, body_text, idempotency_key
        ) VALUES (
          ${account.user}::uuid, ${account.lead}::uuid, ${account.connectionId}::uuid,
          'linkedin_dm', 'manual', 'queued', 'A different note', 'click-1'
        )`;
      await expect(sameKey).rejects.toMatchObject({ code: "23505" });

      await sql`
        INSERT INTO public.channel_actions (
          user_id, lead_id, connection_id, kind, source, status, body_text
        ) VALUES (
          ${account.user}::uuid, ${account.lead}::uuid, ${account.connectionId}::uuid,
          'linkedin_dm', 'sequence', 'queued', 'Hello'
        )`;

      await sql`
        UPDATE public.channel_actions
           SET status = 'sent', completed_at = now()
         WHERE user_id = ${account.user}::uuid AND body_text = 'Hello' AND source = 'manual'`;
      await sql`
        INSERT INTO public.channel_actions (
          user_id, lead_id, connection_id, kind, source, status, body_text
        ) VALUES (
          ${account.user}::uuid, ${account.lead}::uuid, ${account.connectionId}::uuid,
          'linkedin_dm', 'manual', 'queued', 'Hello'
        )`;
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

describe("release_channel_action", () => {
  async function withRelease(ctx: { skip: () => void }, run: (sql: Pg) => Promise<void>) {
    await withPg(ctx, async (sql) => {
      await sql.unsafe(RELEASE_MIGRATION);
      await run(sql);
    });
  }

  function claimFor(sql: Pg, worker: string, ids: string[], limit = 50) {
    return sql<{ id: string; connection_id: string; status: string; attempts: number }[]>`
      SELECT id, connection_id, status, attempts
        FROM public.claim_channel_actions_for_connections(${worker}, ${sql.array(ids)}::uuid[], ${limit})`;
  }

  async function shareWorker(sql: Pg, accounts: Account[], worker: string) {
    for (const account of accounts) {
      await sql`UPDATE public.channel_connections
        SET worker_id = ${worker}, lease_expires_at = now() + interval '1 hour', status = 'active'
        WHERE id = ${account.connectionId}::uuid`;
      account.worker = worker;
    }
  }

  it("is service-role only", async (ctx) => {
    await withRelease(ctx, async (sql) => {
      const [authn] = await sql<{ ok: boolean }[]>`
        SELECT has_function_privilege('authenticated', 'public.release_channel_action(uuid, text)', 'execute') AS ok`;
      const [anon] = await sql<{ ok: boolean }[]>`
        SELECT has_function_privilege('anon', 'public.release_channel_action(uuid, text)', 'execute') AS ok`;
      const [service] = await sql<{ ok: boolean }[]>`
        SELECT has_function_privilege('service_role', 'public.release_channel_action(uuid, text)', 'execute') AS ok`;
      expect(authn.ok).toBe(false);
      expect(anon.ok).toBe(false);
      expect(service.ok).toBe(true);

      const id = crypto.randomUUID();
      await expect(sql.begin(async (tx) => {
        await tx`SET LOCAL ROLE authenticated`;
        await tx`SELECT public.release_channel_action(${id}::uuid, 'worker')`;
      })).rejects.toThrow(/permission denied/i);

      await expect(sql.begin(async (tx) => {
        await tx`SELECT set_config('app.role', 'authenticated', true)`;
        await tx`SELECT public.release_channel_action(${id}::uuid, 'worker')`;
      })).rejects.toThrow(/release_channel_action is internal/);
    });
  });

  it("returns only this worker's claimed rows to queued, without burning the attempt", async (ctx) => {
    await withRelease(ctx, async (sql) => {
      const busy = await seedLinkedIn(sql, { warmupOld: true });
      const idleA = await seedLinkedIn(sql, { warmupOld: true });
      const idleB = await seedLinkedIn(sql, { warmupOld: true });
      const worker = busy.worker;
      await shareWorker(sql, [busy, idleA, idleB], worker);
      await queue(sql, busy, 10);
      await queue(sql, idleA, 4);
      await queue(sql, idleB, 4);

      const claimed = await claimFor(sql, worker, [idleA.connectionId, idleB.connectionId], 50);
      expect(claimed).toHaveLength(2);
      expect(claimed.map((row) => row.attempts)).toEqual([1, 1]);
      expect(new Set(claimed.map((row) => row.connection_id))).toEqual(new Set([idleA.connectionId, idleB.connectionId]));
      const [busyLeft] = await sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM public.channel_actions
         WHERE connection_id = ${busy.connectionId}::uuid AND status = 'queued'`;
      expect(busyLeft.n).toBe(10);

      const oneMore = await claimFor(sql, worker, [idleA.connectionId], 50);
      expect(oneMore).toHaveLength(1);
      const [releasedExtra] = await sql<{ ok: boolean }[]>`
        SELECT public.release_channel_action(${oneMore[0].id}::uuid, ${worker}) AS ok`;
      expect(releasedExtra.ok).toBe(true);

      for (const row of claimed) {
        const [released] = await sql<{ ok: boolean }[]>`
          SELECT public.release_channel_action(${row.id}::uuid, ${worker}) AS ok`;
        expect(released.ok).toBe(true);
      }
      const back = await sql<{ status: string; attempts: number; claimed_by: string | null }[]>`
        SELECT status, attempts, claimed_by FROM public.channel_actions
         WHERE id = ANY(${sql.array(claimed.map((row) => row.id))}::uuid[])`;
      expect(back).toHaveLength(2);
      for (const row of back) expect(row).toEqual({ status: "queued", attempts: 0, claimed_by: null });

      const [one] = await claimFor(sql, worker, [idleA.connectionId], 50);
      expect(one.attempts).toBe(1);
      const [otherWorker] = await sql<{ ok: boolean }[]>`
        SELECT public.release_channel_action(${one.id}::uuid, 'someone-else') AS ok`;
      expect(otherWorker.ok).toBe(false);
      const [still] = await sql<{ status: string; attempts: number }[]>`
        SELECT status, attempts FROM public.channel_actions WHERE id = ${one.id}::uuid`;
      expect(still).toEqual({ status: "claimed", attempts: 1 });

      const [ours] = await sql<{ ok: boolean }[]>`
        SELECT public.release_channel_action(${one.id}::uuid, ${worker}) AS ok`;
      expect(ours.ok).toBe(true);
    });
  });

  it("does not release a sending row, and three voluntary releases do not fail the action", async (ctx) => {
    await withRelease(ctx, async (sql) => {
      const account = await seedLinkedIn(sql, { warmupOld: true });
      await queue(sql, account, 1);
      let id = "";
      for (let n = 0; n < 3; n++) {
        const [row] = await claimFor(sql, account.worker, [account.connectionId]);
        expect(row.attempts).toBe(1);
        id = row.id;
        const [released] = await sql<{ ok: boolean }[]>`
          SELECT public.release_channel_action(${id}::uuid, ${account.worker}) AS ok`;
        expect(released.ok).toBe(true);
      }
      const [queued] = await sql<{ status: string; attempts: number }[]>`
        SELECT status, attempts FROM public.channel_actions WHERE id = ${id}::uuid`;
      expect(queued).toEqual({ status: "queued", attempts: 0 });

      const [claimed] = await claimFor(sql, account.worker, [account.connectionId]);
      const [marked] = await sql<{ result: { ok: boolean } }[]>`
        SELECT public.channel_action_still_sendable(${claimed.id}::uuid, ${account.worker}) AS result`;
      expect(marked.result.ok).toBe(true);
      const [sending] = await sql<{ ok: boolean }[]>`
        SELECT public.release_channel_action(${claimed.id}::uuid, ${account.worker}) AS ok`;
      expect(sending.ok).toBe(false);
      const [row] = await sql<{ status: string; attempts: number }[]>`
        SELECT status, attempts FROM public.channel_actions WHERE id = ${claimed.id}::uuid`;
      expect(row).toEqual({ status: "sending", attempts: 1 });
    });
  });

  it("still fails a claim that expired three times, and a stale sending row, without requeueing the send", async (ctx) => {
    await withRelease(ctx, async (sql) => {
      const account = await seedLinkedIn(sql, { warmupOld: true });
      await queue(sql, account, 1);
      let id = "";
      for (let n = 1; n <= 3; n++) {
        const [row] = await claimFor(sql, account.worker, [account.connectionId]);
        expect(row.attempts).toBe(n);
        id = row.id;
        await sql`UPDATE public.channel_actions
          SET claimed_at = now() - interval '16 minutes' WHERE id = ${id}::uuid`;
      }
      expect(await claimFor(sql, account.worker, [account.connectionId])).toHaveLength(0);
      const [failed] = await sql<{ status: string; attempts: number; error_message: string }[]>`
        SELECT status, attempts, error_message FROM public.channel_actions WHERE id = ${id}::uuid`;
      expect(failed.status).toBe("failed");
      expect(failed.attempts).toBe(3);
      expect(failed.error_message).toContain("before the send started");

      await queue(sql, account, 1);
      const [claimed] = await claimFor(sql, account.worker, [account.connectionId]);
      await sql`SELECT public.channel_action_still_sendable(${claimed.id}::uuid, ${account.worker})`;
      await sql`UPDATE public.channel_actions
        SET claimed_at = now() - interval '16 minutes' WHERE id = ${claimed.id}::uuid`;
      expect(await claimFor(sql, account.worker, [])).toHaveLength(0);
      const [sending] = await sql<{ status: string; error_message: string }[]>`
        SELECT status, error_message FROM public.channel_actions WHERE id = ${claimed.id}::uuid`;
      expect(sending.status).toBe("failed");
      expect(sending.error_message).toContain("confirm whether it went out");
    });
  });
});

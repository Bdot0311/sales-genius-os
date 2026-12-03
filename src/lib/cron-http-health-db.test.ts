import { readFileSync } from "node:fs";
import postgres from "postgres";
import { describe, expect, it } from "vitest";

/**
 * The third way a scheduled job can be dead.
 *
 * cron_failures sees a run that raised. cron_missing, added in 0100, sees a
 * job that was never scheduled. Neither sees the case that actually happened:
 * the job is scheduled, the run succeeds, and the edge function it called
 * answered 401 and did nothing. net.http_post queues the request and returns,
 * so the run is over long before the reply exists.
 *
 * These tests run the patch against a real function and assert what the panel
 * would say, because the patch is a string replace over pg_get_functiondef and
 * a replace that misses its anchor changes nothing while still succeeding.
 */
const DRIZZLE = "drizzle/migrations/0103_health_reports_cron_http_failures.sql";
const MIRROR = "supabase/migrations/20261203040000_health_reports_cron_http_failures.sql";
const SQL = readFileSync(DRIZZLE, "utf8");

const PG_URL = process.env.AUDIT_PG_URL ?? "postgresql://audit:audit@127.0.0.1/audit_test";
type Pg = ReturnType<typeof postgres>;

/**
 * A stand-in for the live function at the shape 0100 leaves it in: it declares
 * the two scratch variables the patch reuses, carries a cron_missing check so
 * the precondition holds, and ends with the exact RETURN line both patches
 * anchor on.
 */
const HEALTH_FN = `
CREATE SCHEMA IF NOT EXISTS net;
CREATE TABLE net._http_response (
  id bigserial PRIMARY KEY,
  status_code integer,
  content text,
  created timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION public._system_health_checks()
RETURNS jsonb
LANGUAGE plpgsql
AS $fn$
DECLARE
  checks jsonb := '[]'::jsonb;
  v_count bigint;
  v_detail text;
BEGIN
  checks := checks || jsonb_build_object('id','cron_missing','label','Scheduled jobs installed','severity','warning','status','pass','detail','Every job the code schedules exists');
  RETURN jsonb_build_object('generated_at', now(), 'checks', checks);
END;
$fn$;
`;

let dbCounter = 0;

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
  const name = `cronhttp_${process.pid}_${Date.now().toString(36)}_${dbCounter++}`;
  const url = new URL(PG_URL);
  url.pathname = `/${name}`;
  let sql: Pg | null = null;
  try {
    await admin.unsafe(`CREATE DATABASE "${name}"`);
    sql = postgres(url.toString(), { max: 2, connect_timeout: 5 });
    await sql.unsafe(HEALTH_FN);
    await run(sql);
  } finally {
    if (sql) await sql.end({ timeout: 2 });
    await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    await admin.end({ timeout: 2 });
  }
}

type Check = { id: string; status: string; detail: string; severity: string };

async function check(sql: Pg): Promise<Check | undefined> {
  const [row] = await sql<{ checks: Check[] }[]>`SELECT (public._system_health_checks() -> 'checks') AS checks`;
  return row.checks.find((c) => c.id === "cron_http_failures");
}

async function reply(sql: Pg, status: number | null, minutesAgo: number) {
  await sql`INSERT INTO net._http_response (status_code, created)
    VALUES (${status}, now() - make_interval(mins => ${minutesAgo}))`;
}

describe("the health check reports refused background calls", () => {
  it("passes when every recent reply was 2xx", async (ctx) => {
    await withPg(ctx, async (sql) => {
      await sql.unsafe(SQL);
      for (const code of [200, 201, 204]) await reply(sql, code, 5);
      const c = await check(sql);
      expect(c?.status).toBe("pass");
      expect(c?.severity).toBe("critical");
      expect(c?.detail).toBe("Every background call returned 2xx");
    });
  });

  it("fails and counts each status when a call was refused", async (ctx) => {
    await withPg(ctx, async (sql) => {
      await sql.unsafe(SQL);
      await reply(sql, 200, 1);
      await reply(sql, 401, 1);
      await reply(sql, 401, 2);
      await reply(sql, 500, 3);
      const c = await check(sql);
      expect(c?.status).toBe("fail");
      expect(c?.detail).toContain("3 background calls were refused");
      expect(c?.detail).toContain("401: 2");
      expect(c?.detail).toContain("500: 1");
    });
  });

  it("names a request that never got a reply at all", async (ctx) => {
    await withPg(ctx, async (sql) => {
      await sql.unsafe(SQL);
      await reply(sql, null, 1);
      const c = await check(sql);
      expect(c?.status).toBe("fail");
      expect(c?.detail).toContain("no reply: 1");
    });
  });

  it("ignores failures older than the window pg_net keeps", async (ctx) => {
    await withPg(ctx, async (sql) => {
      await sql.unsafe(SQL);
      await reply(sql, 401, 60 * 7);
      expect((await check(sql))?.status).toBe("pass");
    });
  });

  it("is a no-op when applied twice", async (ctx) => {
    await withPg(ctx, async (sql) => {
      await sql.unsafe(SQL);
      await sql.unsafe(SQL);
      await reply(sql, 500, 1);
      const [row] = await sql<{ checks: Check[] }[]>`SELECT (public._system_health_checks() -> 'checks') AS checks`;
      expect(row.checks.filter((c) => c.id === "cron_http_failures")).toHaveLength(1);
    });
  });

  it("reports unknown rather than raising when the request table is gone", async (ctx) => {
    await withPg(ctx, async (sql) => {
      await sql.unsafe(SQL);
      await sql.unsafe("DROP TABLE net._http_response");
      const c = await check(sql);
      expect(c?.status).toBe("unknown");
      expect(c?.severity).toBe("warning");
    });
  });

  it("refuses to patch a function that has not had 0100 applied", async (ctx) => {
    await withPg(ctx, async (sql) => {
      await sql.unsafe(`
        CREATE OR REPLACE FUNCTION public._system_health_checks() RETURNS jsonb LANGUAGE plpgsql AS $fn$
        DECLARE checks jsonb := '[]'::jsonb; v_count bigint; v_detail text;
        BEGIN
          RETURN jsonb_build_object('generated_at', now(), 'checks', checks);
        END; $fn$;`);
      await expect(sql.unsafe(SQL)).rejects.toThrow(/cron_missing/);
    });
  });

  it("keeps the two migration streams byte-identical", () => {
    expect(readFileSync(MIRROR, "utf8")).toBe(SQL);
  });
});

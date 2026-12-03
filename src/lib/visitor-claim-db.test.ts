import { readFileSync } from "node:fs";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { PG_BOOTSTRAP_SQL } from "./test-support/pg-bootstrap";

/**
 * The two functions visitor-resolve calls, run against the schema the live
 * stream actually has.
 *
 * They were written on 2026-11-15 into supabase/migrations/, two days before
 * the Drizzle journal became the stream that runs, so neither reached the
 * database. The tables did, in 0059. The result was a 500 on every scheduled
 * pass -- "Could not find the function public.claim_visitor_resolve_jobs" --
 * while cron.job_run_details recorded every one of those runs as succeeded.
 *
 * 0059 is applied first on purpose. Reading the function bodies proves nothing
 * about whether they fit the columns that are really there, and that mismatch
 * is the whole failure.
 */
// 0059 ends by patching _system_health_checks(), which this file has no
// reason to build. Only the visitor schema and its helpers are wanted here.
const SCHEMA = readFileSync("drizzle/migrations/0059_restore_visitor_page_schema.sql", "utf8")
  .split("\n")
  .filter((line) => !line.includes("_system_health_checks"))
  .join("\n");
const DRIZZLE = "drizzle/migrations/0104_install_visitor_claim_functions.sql";
const MIRROR = "supabase/migrations/20261203050000_install_visitor_claim_functions.sql";
const SQL = readFileSync(DRIZZLE, "utf8");

const PG_URL = process.env.AUDIT_PG_URL ?? "postgresql://audit:audit@127.0.0.1/audit_test";
type Pg = ReturnType<typeof postgres>;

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
  const name = `vclaim_${process.pid}_${Date.now().toString(36)}_${dbCounter++}`;
  const url = new URL(PG_URL);
  url.pathname = `/${name}`;
  let sql: Pg | null = null;
  try {
    await admin.unsafe(`CREATE DATABASE "${name}"`);
    sql = postgres(url.toString(), { max: 2, connect_timeout: 5 });
    await sql.unsafe(PG_BOOTSTRAP_SQL);
    // 0059's row-level policies reach feature_flags through
    // visitor_intelligence_enabled(); the table itself predates the stream.
    await sql.unsafe(`CREATE TABLE public.feature_flags (name text PRIMARY KEY, is_enabled boolean NOT NULL DEFAULT false);
      INSERT INTO public.feature_flags VALUES ('visitorIntelligence', true);
      CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role text) RETURNS boolean
        LANGUAGE sql STABLE AS $f$ SELECT false $f$;`);
    await sql.unsafe(SCHEMA);
    await sql.unsafe(SQL);
    await run(sql);
  } finally {
    if (sql) await sql.end({ timeout: 2 });
    await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    await admin.end({ timeout: 2 });
  }
}

async function site(sql: Pg, user: string) {
  const [row] = await sql<{ id: string }[]>`
    INSERT INTO public.visitor_sites (user_id, name) VALUES (${user}::uuid, 'Site') RETURNING id`;
  return row.id;
}

async function job(sql: Pg, siteId: string, user: string, key: string, patch = "") {
  const [row] = await sql.unsafe(
    `INSERT INTO public.visitor_resolve_jobs (site_id, user_id, visitor_key, ip_hash)
     VALUES ('${siteId}', '${user}', '${key}', '${key}') RETURNING id`,
  );
  if (patch) await sql.unsafe(`UPDATE public.visitor_resolve_jobs SET ${patch} WHERE id = '${row.id}'`);
  return row.id as string;
}

describe("claim_visitor_resolve_jobs against the live schema", () => {
  it("claims queued jobs, flips them to running and counts the attempt", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = crypto.randomUUID();
      const s = await site(sql, user);
      await job(sql, s, user, "a");
      await job(sql, s, user, "b");

      const claimed = await sql`SELECT * FROM public.claim_visitor_resolve_jobs(10)`;
      expect(claimed).toHaveLength(2);
      for (const row of claimed) {
        expect(row.status).toBe("running");
        expect(row.attempts).toBe(1);
        expect(row.claimed_at).not.toBeNull();
      }
      // A second pass finds nothing: the rows are no longer queued.
      expect(await sql`SELECT * FROM public.claim_visitor_resolve_jobs(10)`).toHaveLength(0);
    });
  });

  it("clamps the batch size to between 1 and 20", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = crypto.randomUUID();
      const s = await site(sql, user);
      for (let i = 0; i < 25; i += 1) await job(sql, s, user, `k${i}`);

      expect(await sql`SELECT * FROM public.claim_visitor_resolve_jobs(999)`).toHaveLength(20);
      expect(await sql`SELECT * FROM public.claim_visitor_resolve_jobs(0)`).toHaveLength(1);
      expect(await sql`SELECT * FROM public.claim_visitor_resolve_jobs(null)`).toHaveLength(4);
    });
  });

  it("leaves a job alone until available_at has passed", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = crypto.randomUUID();
      const s = await site(sql, user);
      await job(sql, s, user, "later", "available_at = now() + interval '1 hour'");
      expect(await sql`SELECT * FROM public.claim_visitor_resolve_jobs(10)`).toHaveLength(0);
    });
  });

  it("reclaims a job a crashed worker left running", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = crypto.randomUUID();
      const s = await site(sql, user);
      await job(sql, s, user, "stale", "status='running', attempts=1, claimed_at=now() - interval '11 minutes'");
      const claimed = await sql`SELECT * FROM public.claim_visitor_resolve_jobs(10)`;
      expect(claimed).toHaveLength(1);
      expect(claimed[0].attempts).toBe(2);
    });
  });

  it("gives up after three claims and drops the raw address with it", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = crypto.randomUUID();
      const s = await site(sql, user);
      const id = await job(sql, s, user, "doomed",
        "status='running', attempts=3, ip_raw='203.0.113.9', claimed_at=now() - interval '11 minutes'");

      expect(await sql`SELECT * FROM public.claim_visitor_resolve_jobs(10)`).toHaveLength(0);
      const [row] = await sql`SELECT status, ip_raw, last_error, finished_at FROM public.visitor_resolve_jobs WHERE id = ${id}::uuid`;
      expect(row.status).toBe("failed");
      expect(row.ip_raw).toBeNull();
      expect(row.last_error).toBe("Gave up after repeated claims");
      expect(row.finished_at).not.toBeNull();
    });
  });
});

describe("claim_visitor_rule_run against the live schema", () => {
  async function fixture(sql: Pg, cap = 5) {
    const user = crypto.randomUUID();
    const s = await site(sql, user);
    const [rule] = await sql<{ id: string }[]>`
      INSERT INTO public.visitor_rules (site_id, user_id, name, enabled, daily_cap)
      VALUES (${s}::uuid, ${user}::uuid, 'Rule', true, ${cap}) RETURNING id`;
    const match = async () => {
      const [m] = await sql<{ id: string }[]>`
        INSERT INTO public.visitor_company_matches (site_id, user_id, visitor_key, status, confidence, company_name, company_domain)
        VALUES (${s}::uuid, ${user}::uuid, ${crypto.randomUUID()}, 'matched', 0.9, 'Acme', 'acme.test') RETURNING id`;
      return m.id;
    };
    return { user, rule: rule.id, match };
  }

  it("allows a first run and refuses the same match twice", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const f = await fixture(sql);
      const m = await f.match();
      expect((await sql`SELECT public.claim_visitor_rule_run(${f.user}::uuid, ${f.rule}::uuid, ${m}::uuid) AS ok`)[0].ok).toBe(true);
      expect((await sql`SELECT public.claim_visitor_rule_run(${f.user}::uuid, ${f.rule}::uuid, ${m}::uuid) AS ok`)[0].ok).toBe(false);
    });
  });

  it("stops at the rule's daily cap", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const f = await fixture(sql, 2);
      for (const expected of [true, true, false]) {
        const m = await f.match();
        const [row] = await sql`SELECT public.claim_visitor_rule_run(${f.user}::uuid, ${f.rule}::uuid, ${m}::uuid) AS ok`;
        expect(row.ok).toBe(expected);
      }
    });
  });

  it("refuses a caller who does not own the rule, and a null argument", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const f = await fixture(sql);
      const m = await f.match();
      const stranger = crypto.randomUUID();
      expect((await sql`SELECT public.claim_visitor_rule_run(${stranger}::uuid, ${f.rule}::uuid, ${m}::uuid) AS ok`)[0].ok).toBe(false);
      expect((await sql`SELECT public.claim_visitor_rule_run(null, ${f.rule}::uuid, ${m}::uuid) AS ok`)[0].ok).toBe(false);
      // The owner still gets through, so the refusal was about the caller.
      expect((await sql`SELECT public.claim_visitor_rule_run(${f.user}::uuid, ${f.rule}::uuid, ${m}::uuid) AS ok`)[0].ok).toBe(true);
    });
  });

  it("refuses a rule that is switched off", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const f = await fixture(sql);
      await sql`UPDATE public.visitor_rules SET enabled = false WHERE id = ${f.rule}::uuid`;
      const m = await f.match();
      expect((await sql`SELECT public.claim_visitor_rule_run(${f.user}::uuid, ${f.rule}::uuid, ${m}::uuid) AS ok`)[0].ok).toBe(false);
    });
  });

  it("keeps the two migration streams byte-identical", () => {
    expect(readFileSync(MIRROR, "utf8")).toBe(SQL);
  });
});

import { readFileSync } from "node:fs";
import postgres from "postgres";
import { describe, expect, it } from "vitest";

const migration = readFileSync("drizzle/migrations/0113_callback_helper_timeouts.sql", "utf8");
const names = ["deliverability_call_edge", "notify_signup_via_edge", "trigger_agent_jobs", "trigger_bulk_runs", "trigger_hiring_refresh", "trigger_rescore_queue", "trigger_visitor_resolve"];
const url = process.env.AUDIT_PG_URL ?? "postgresql://audit:audit@127.0.0.1/audit_test";
type Pg = ReturnType<typeof postgres>;
let counter = 0;

async function withDatabase(ctx: { skip: () => void }, run: (db: Pg) => Promise<void>) {
  const admin = postgres(url, { max: 1, connect_timeout: 2 });
  try { await admin`select 1`; }
  catch (error) {
    await admin.end({ timeout: 1 });
    if (process.env.AUDIT_PG_REQUIRED === "1") throw error;
    ctx.skip(); return;
  }
  const name = `callback_timeout_${process.pid}_${counter++}`;
  const connection = new URL(url);
  connection.pathname = `/${name}`;
  let db: Pg | undefined;
  try {
    await admin.unsafe(`CREATE DATABASE "${name}"`);
    db = postgres(connection.toString(), { max: 1 });
    await db.unsafe(`
      CREATE SCHEMA net;
      CREATE TABLE public.calls (payload jsonb, timeout_ms integer);
      CREATE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}'::jsonb,
        timeout_milliseconds integer DEFAULT 5000) RETURNS bigint LANGUAGE plpgsql AS $fn$
      BEGIN
        INSERT INTO public.calls VALUES (body, timeout_milliseconds);
        RETURN timeout_milliseconds;
      END $fn$;
    `);
    await run(db);
  } finally {
    if (db) await db.end({ timeout: 1 });
    await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.end({ timeout: 1 });
  }
}

function helper(name: string, timeout?: number) {
  return `CREATE FUNCTION public.${name}() RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER
    SET search_path = public AS $fn$ BEGIN
    RETURN net.http_post(url := 'https://example.invalid/callback', body := '{"batch":8}'::jsonb
      ${timeout === undefined ? "" : `, timeout_milliseconds := ${timeout}`});
    END $fn$;`;
}

describe("background callback timeout repair", () => {
  for (const name of names) {
    it(`${name} queues the unchanged payload with a 120000ms timeout`, async (ctx) => {
      await withDatabase(ctx, async (db) => {
        await db.unsafe(helper(name));
        await db.unsafe(migration);
        await db.unsafe(`SELECT public.${name}()`);
        const [call] = await db`SELECT * FROM public.calls`;
        expect(call.timeout_ms).toBe(120000);
        expect(call.payload).toEqual({ batch: 8 });
        const [fn] = await db`SELECT prosecdef, proconfig FROM pg_proc WHERE proname=${name}`;
        expect(fn.prosecdef).toBe(true);
        expect(fn.proconfig).toEqual(["search_path=public"]);
      });
    });
  }

  it("preserves an explicitly configured timeout", async (ctx) => {
    await withDatabase(ctx, async (db) => {
      await db.unsafe(helper("deliverability_call_edge", 210000));
      await db.unsafe(migration);
      const [result] = await db`SELECT public.deliverability_call_edge() AS timeout`;
      expect(Number(result.timeout)).toBe(210000);
    });
  });

  it("is safe to apply twice", async (ctx) => {
    await withDatabase(ctx, async (db) => {
      await db.unsafe(helper("trigger_agent_jobs"));
      await db.unsafe(migration);
      await db.unsafe(migration);
      const [result] = await db`SELECT public.trigger_agent_jobs() AS timeout`;
      expect(Number(result.timeout)).toBe(120000);
    });
  });

  it("does not change unrelated helpers", async (ctx) => {
    await withDatabase(ctx, async (db) => {
      await db.unsafe(helper("unrelated_callback"));
      await db.unsafe(migration);
      const [result] = await db`SELECT public.unrelated_callback() AS timeout`;
      expect(Number(result.timeout)).toBe(5000);
    });
  });
});
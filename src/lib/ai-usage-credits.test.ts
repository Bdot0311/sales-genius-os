import { readFileSync } from "node:fs";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { PG_BOOTSTRAP_SQL } from "./test-support/pg-bootstrap";

const DRIZZLE_MIGRATION = "drizzle/migrations/0091_ai_usage_stops_charging_lead_credits.sql";
const SUPABASE_MIGRATION = "supabase/migrations/20261201170000_ai_usage_stops_charging_lead_credits.sql";
const SQL = readFileSync(SUPABASE_MIGRATION, "utf8");
const DRIZZLE = readFileSync(DRIZZLE_MIGRATION, "utf8");

const stripComments = (sql: string): string =>
  sql
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");

/**
 * A user ran three searches for one lead each and his balance went from 1000
 * to 515. He asked whether 1000 meant a thousand qualified leads or a thousand
 * names. It meant neither: 485 of them were model spend.
 *
 * record_ai_usage() priced every AI call at one credit per $0.002 and took it
 * out of subscriptions.search_credits_remaining -- the balance that pays for
 * revealing a lead, and the number the dashboard labels as searches remaining.
 * ICP reasoning, agent chat, research and drafting all spent it, at roughly
 * 500 credits per dollar of inference.
 *
 * The rule, which the two lead paths already follow: one credit, one lead.
 * fetch-external-leads charges nothing on a paid plan, enrich-lead charges -1
 * per reveal. Nothing else may touch that column.
 */
describe("the lead balance pays for leads and nothing else", () => {
  it("does not deduct or write a ledger row for an AI call", () => {
    for (const sql of [SQL, DRIZZLE]) {
      // Comments stripped: the body explains in prose which column it must not
      // write, and the assertion is about the statements, not the explanation.
      const fn = stripComments(sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION public.record_ai_usage")));
      expect(fn, "AI usage must not write the lead balance").not.toContain("search_credits_remaining");
      expect(fn, "AI usage must not write the credit ledger").not.toContain("search_transactions");
      expect(fn, "nothing is charged, so nothing is priced").not.toContain("0.002");
    }
  });

  it("still records the cost, which is what the spend ceiling reads", () => {
    // agent-mission-runner sums ai_usage_events.cost_usd for the per-day
    // budget. Dropping the row to stop the charge would uncap that.
    for (const sql of [SQL, DRIZZLE]) {
      expect(sql).toContain("INSERT INTO public.ai_usage_events");
      expect(sql).toContain("p_cost_usd");
    }
  });

  it("keeps the two streams the same but for their header", () => {
    const body = (s: string) => s.slice(s.indexOf("CREATE OR REPLACE FUNCTION public.record_ai_usage"));
    expect(body(DRIZZLE)).toBe(body(SQL));
  });

  it("leaves the signature alone so ai-provider needs no edit", () => {
    const provider = readFileSync("supabase/functions/_shared/ai-provider.ts", "utf8");
    expect(provider).toContain('rpc("record_ai_usage"');
    for (const arg of ["p_fn", "p_provider", "p_model", "p_cost_usd", "p_user_id"]) {
      expect(SQL, arg).toContain(arg);
    }
  });
});

describe("the two paths that may spend the lead balance still do", () => {
  it("charges exactly one credit to reveal a lead", () => {
    const enrich = readFileSync("supabase/functions/enrich-lead/index.ts", "utf8");
    expect(enrich).toContain("creditDelta: -1");
    // and gives it back when the reveal fails
    expect(enrich).toContain("creditDelta: 1");
  });

  it("charges for a search only on the free plan", () => {
    const search = readFileSync("supabase/functions/fetch-external-leads/index.ts", "utf8");
    expect(search).toContain("chargesPerSearch = userPlan === 'free'");
  });
});

const PG_URL = process.env.AUDIT_PG_URL ?? "postgresql://audit:audit@127.0.0.1/audit_test";
type Pg = ReturnType<typeof postgres>;

const STANDINS = `
${PG_BOOTSTRAP_SQL}
CREATE TABLE public.subscriptions (
  user_id uuid PRIMARY KEY,
  plan text,
  billing_exempt boolean NOT NULL DEFAULT false,
  search_credits_remaining integer NOT NULL DEFAULT 0
);
CREATE TABLE public.search_transactions (
  id bigserial PRIMARY KEY,
  user_id uuid, type text, amount integer, balance_after integer, description text
);
CREATE TABLE public.ai_usage_events (
  id bigserial PRIMARY KEY,
  user_id uuid, fn text, provider text, model text,
  prompt_tokens integer, completion_tokens integer,
  cost_usd numeric, credits_charged integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION public.has_role(_u uuid, _r text) RETURNS boolean
  LANGUAGE sql STABLE AS $fn$ SELECT false $fn$;
`;

/** The definition this migration replaces, so the test proves it can see a charge. */
const OLD_DEFINITION = `
CREATE OR REPLACE FUNCTION public.record_ai_usage(
  p_fn text, p_provider text, p_model text,
  p_prompt_tokens integer DEFAULT 0, p_completion_tokens integer DEFAULT 0,
  p_cost_usd numeric DEFAULT 0, p_user_id uuid DEFAULT NULL
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $old$
DECLARE v_credits integer := 0; v_remaining integer; v_next integer; v_exempt boolean := false;
BEGIN
  v_credits := GREATEST(0, CEIL(COALESCE(p_cost_usd, 0) / 0.002))::integer;
  IF p_user_id IS NOT NULL THEN
    SELECT COALESCE(billing_exempt, false), COALESCE(search_credits_remaining, 0)
      INTO v_exempt, v_remaining FROM public.subscriptions WHERE user_id = p_user_id FOR UPDATE;
    IF COALESCE(v_exempt, false) THEN v_credits := 0;
    ELSIF v_credits > 0 AND v_remaining IS NOT NULL THEN
      v_next := GREATEST(0, v_remaining - v_credits);
      UPDATE public.subscriptions SET search_credits_remaining = v_next WHERE user_id = p_user_id;
      INSERT INTO public.search_transactions (user_id, type, amount, balance_after, description)
      VALUES (p_user_id, 'usage', -v_credits, v_next, 'AI usage: ' || p_fn);
    END IF;
  END IF;
  INSERT INTO public.ai_usage_events (user_id, fn, provider, model, prompt_tokens, completion_tokens, cost_usd, credits_charged)
  VALUES (p_user_id, p_fn, p_provider, p_model, 0, 0, COALESCE(p_cost_usd, 0), v_credits);
  RETURN v_credits;
END; $old$;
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
      throw new Error(
        `AUDIT_PG_REQUIRED is set but ${PG_URL} is not reachable: ${err instanceof Error ? err.message : err}`,
      );
    }
    ctx.skip();
    return;
  }
  const name = `aiusage_${process.pid}_${Date.now().toString(36)}_${dbCounter++}`;
  const url = new URL(PG_URL);
  url.pathname = `/${name}`;
  let sql: Pg | null = null;
  try {
    await admin.unsafe(`CREATE DATABASE "${name}"`);
    sql = postgres(url.toString(), { max: 4, connect_timeout: 5 });
    await sql.unsafe(STANDINS);
    await run(sql);
  } finally {
    if (sql) await sql.end({ timeout: 2 });
    await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    await admin.end({ timeout: 2 });
  }
}

const USER = "11111111-1111-4111-8111-111111111111";

async function seed(sql: Pg) {
  await sql`INSERT INTO public.subscriptions (user_id, plan, search_credits_remaining)
            VALUES (${USER}::uuid, 'growth', 1000)`;
}

async function balance(sql: Pg): Promise<number> {
  const [row] = await sql<{ n: number }[]>`
    SELECT search_credits_remaining AS n FROM public.subscriptions WHERE user_id = ${USER}::uuid`;
  return Number(row.n);
}

/** One dollar of inference: 500 credits under the old pricing. */
const ONE_DOLLAR = 1.0;

describe("postgres: an AI call does not spend lead credits", () => {
  it("the old definition DID spend them, so this test can see a charge", async (ctx) => {
    await withPg(ctx, async (sql) => {
      await seed(sql);
      await sql.unsafe(OLD_DEFINITION);
      await sql`SELECT public.record_ai_usage('agent-chat','google','gemini',0,0,${ONE_DOLLAR},${USER}::uuid)`;
      expect(await balance(sql), "the bug being fixed").toBe(500);
      const [t] = await sql<{ n: string }[]>`SELECT count(*) AS n FROM public.search_transactions`;
      expect(Number(t.n)).toBe(1);
    });
  });

  it("the new definition leaves the balance untouched", async (ctx) => {
    await withPg(ctx, async (sql) => {
      await seed(sql);
      await sql.unsafe(SQL);
      await sql`SELECT public.record_ai_usage('agent-chat','google','gemini',0,0,${ONE_DOLLAR},${USER}::uuid)`;
      expect(await balance(sql), "a model call must not cost a lead credit").toBe(1000);
      const [t] = await sql<{ n: string }[]>`SELECT count(*) AS n FROM public.search_transactions`;
      expect(Number(t.n), "no ledger row, which is what miscounted the activation funnel").toBe(0);
    });
  });

  it("still records the cost, with nothing charged", async (ctx) => {
    await withPg(ctx, async (sql) => {
      await seed(sql);
      await sql.unsafe(SQL);
      await sql`SELECT public.record_ai_usage('generate-email','google','gemini',120,340,${0.25},${USER}::uuid)`;
      const [e] = await sql<{ cost_usd: string; credits_charged: number; prompt_tokens: number }[]>`
        SELECT cost_usd, credits_charged, prompt_tokens FROM public.ai_usage_events`;
      expect(Number(e.cost_usd)).toBeCloseTo(0.25);
      expect(e.credits_charged).toBe(0);
      expect(e.prompt_tokens).toBe(120);
    });
  });

  it("many expensive calls in a row still cost nothing", async (ctx) => {
    await withPg(ctx, async (sql) => {
      await seed(sql);
      await sql.unsafe(SQL);
      for (let i = 0; i < 20; i++) {
        await sql`SELECT public.record_ai_usage('research-lead','google','gemini',0,0,${ONE_DOLLAR},${USER}::uuid)`;
      }
      expect(await balance(sql)).toBe(1000);
    });
  });

  it("records usage for a user with no subscription row without failing", async (ctx) => {
    await withPg(ctx, async (sql) => {
      await sql.unsafe(SQL);
      await sql`SELECT public.record_ai_usage('agent-chat','google','gemini',0,0,${0.5},${USER}::uuid)`;
      const [e] = await sql<{ n: string }[]>`SELECT count(*) AS n FROM public.ai_usage_events`;
      expect(Number(e.n)).toBe(1);
    });
  });
});

/**
 * The two repair scripts have to recognise each other's work.
 *
 * set-one-account-credits.sql fixes one account to its real usage;
 * restore-credits-taken-by-ai-usage.sql gives every affected account back
 * exactly what was taken. Run in that order they both touch the same person,
 * so the second has to see that the first already paid them. It recognises a
 * correction by a marker in the ledger description, and when the two scripts
 * used different wording the second refunded again: on a seeded database an
 * account with a 1000 allowance came out at 1482.
 */
describe("the two credit repair scripts recognise each other", () => {
  const MARKER = "AI credit correction:";
  const ONE = readFileSync("scripts/sql/set-one-account-credits.sql", "utf8");
  const ALL = readFileSync("scripts/sql/restore-credits-taken-by-ai-usage.sql", "utf8");

  it("writes the same marker from both", () => {
    expect(ONE, "the single-account fix must mark its refund row").toContain(MARKER);
    expect(ALL, "the bulk restore must mark its refund rows the same way").toContain(MARKER);
  });

  it("skips an account by the marker, not by one exact sentence", () => {
    // A LIKE on the marker is what makes the bulk restore skip an account the
    // single-account script already corrected.
    expect(ALL).toContain(`LIKE '${MARKER}%'`);
    expect(ALL, "an equality test on one sentence misses the other script's row")
      .not.toMatch(/r\.description = '(?!.*AI credit correction)/);
  });

  it("only ever adds to a balance, so a top-up pack survives", () => {
    // The single-account script used to SET the balance to allowance minus
    // leads, which threw away any pack bought since, and logged the whole
    // balance as the refund amount.
    for (const sql of [ONE, ALL]) {
      expect(sql).toContain("SET search_credits_remaining = COALESCE(s.search_credits_remaining, 0) +");
      expect(sql).not.toMatch(/SET search_credits_remaining = GREATEST\(0, s\.search_credits_base/);
    }
    expect(ONE).toContain("SELECT user_id, 'refund', credits_to_add, balance_after,");
  });

  it("does not refund charges a renewal already undid", () => {
    // A renewal or plan change sets the balance to the allowance, so AI
    // charges from before it are not owed. Refunding them over-credited.
    for (const sql of [ONE, ALL]) {
      expect(sql).toContain("COALESCE(s.current_period_start, s.credits_reset_at - interval '1 month'");
    }
  });

  it("keeps both dry runs ahead of both writes", () => {
    // Step 2 stays commented out in the file, so neither script changes a
    // balance by being pasted in whole.
    for (const [name, sql] of [["one", ONE], ["all", ALL]] as const) {
      const begin = sql.split("\n").find((l) => l.includes("BEGIN;"));
      expect(begin?.trimStart().startsWith("--"), `${name}: BEGIN must be commented`).toBe(true);
    }
  });
});

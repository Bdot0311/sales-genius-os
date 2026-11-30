import { readFileSync } from "node:fs";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { PLAN_FEATURES } from "./plan-features";
import { PG_ROLE_BOOTSTRAP_SQL } from "./test-support/pg-bootstrap";
import {
  ACTIVE_SEQUENCE_LIMIT_CODE,
  ACTIVE_SEQUENCE_LIMIT_MARK,
  activeSequenceLimitCopy,
  activeSequenceLimitFromError,
} from "./active-sequence-limit";

const SUPABASE_MIGRATION = "supabase/migrations/20261130183000_active_sequence_limit.sql";
const DRIZZLE_MIGRATION = "drizzle/migrations/0087_active_sequence_limit.sql";
const SQL = readFileSync(SUPABASE_MIGRATION, "utf8");
const DRIZZLE = readFileSync(DRIZZLE_MIGRATION, "utf8");

function limitFunction(sql: string): string {
  const start = sql.indexOf("FUNCTION public.active_sequence_limit");
  const end = sql.indexOf("FUNCTION public.enforce_active_sequence_limit");
  return sql.slice(start, end);
}

function sqlLimitFor(sql: string, plan: string): number {
  const match = limitFunction(sql).match(new RegExp(`WHEN '${plan}' THEN (-?\\d+)`));
  expect(match, `${plan} in ${sql.slice(0, 40)}`).toBeTruthy();
  return Number(match![1]);
}

describe("the database allowance is PLAN_FEATURES.activeSequences", () => {
  it("agrees with the page for every plan the page names", () => {
    for (const plan of ["free", "starter", "growth", "pro", "agency"] as const) {
      expect(sqlLimitFor(SQL, plan)).toBe(PLAN_FEATURES[plan].activeSequences);
      expect(sqlLimitFor(DRIZZLE, plan)).toBe(PLAN_FEATURES[plan].activeSequences);
    }
  });

  it("treats the legacy elite id as pro, and an unknown plan as free", () => {
    expect(sqlLimitFor(SQL, "elite")).toBe(PLAN_FEATURES.pro.activeSequences);
    expect(limitFunction(SQL)).toMatch(/ELSE 0/);
    expect(limitFunction(DRIZZLE)).toMatch(/ELSE 0/);
  });

  it("locks the owner, caps every writer, and still lets an admin through", () => {
    for (const sql of [SQL, DRIZZLE]) {
      const trigger = sql.slice(sql.indexOf("FUNCTION public.enforce_active_sequence_limit"));
      expect(trigger).toContain("pg_advisory_xact_lock(hashtextextended('active-sequences:'");
      expect(trigger).toContain("BEFORE INSERT OR UPDATE OF status");
      expect(trigger).toContain(`ERRCODE = '${ACTIVE_SEQUENCE_LIMIT_CODE}'`);
      expect(trigger).toContain(ACTIVE_SEQUENCE_LIMIT_MARK);
      expect(trigger).toContain("to_regprocedure('public.has_role(uuid, public.app_role)')");
      // The session role is not a bypass. service_role still counts.
      expect(trigger).not.toMatch(/service_role'\s*THEN\s*RETURN/);
      expect(trigger).not.toContain("auth.role()");
    }
  });
});

describe("the page says what the database refused", () => {
  it("turns the raised limit into the same sentence the client already shows", () => {
    expect(activeSequenceLimitCopy(0)).toBe(
      "Your plan allows 0 active sequences. Pause one or upgrade to add more.",
    );
    expect(activeSequenceLimitCopy(1)).toBe(
      "Your plan allows 1 active sequence. Pause one or upgrade to add more.",
    );
    const refused = {
      code: ACTIVE_SEQUENCE_LIMIT_CODE,
      message: "ACTIVE_SEQUENCE_LIMIT limit=1",
      details: "ACTIVE_SEQUENCE_LIMIT limit=1",
    };
    expect(activeSequenceLimitFromError(refused)).toBe(activeSequenceLimitCopy(1));
    expect(activeSequenceLimitFromError({ message: "ACTIVE_SEQUENCE_LIMIT limit=3" })).toBe(
      activeSequenceLimitCopy(3),
    );
    expect(activeSequenceLimitFromError({ code: ACTIVE_SEQUENCE_LIMIT_CODE, message: "nope" })).toBe(
      "Active sequence limit reached. Pause one or upgrade to add more.",
    );
  });

  it("leaves an ordinary failure alone", () => {
    expect(activeSequenceLimitFromError(null)).toBeNull();
    expect(activeSequenceLimitFromError({ message: "permission denied", code: "42501" })).toBeNull();
    expect(activeSequenceLimitFromError({ message: "Could not save the sequences" })).toBeNull();
  });

  it("is what create and activate show, and the client check is still there", () => {
    const hook = readFileSync("src/hooks/use-sequences.tsx", "utf8");
    const list = readFileSync("src/components/sequences/SequencesList.tsx", "utf8");
    const builder = readFileSync("src/components/sequences/AiSequenceBuilder.tsx", "utf8");
    const builderHook = readFileSync("src/components/sequences/SequenceBuilder.tsx", "utf8");

    expect(hook.match(/activeSequenceLimitFromError\(error\)/g)).toHaveLength(2);
    expect(list).toContain("activeSequenceLimitCopy(maxSequences)");
    expect(list).toContain("activeSequences < maxSequences");
    expect(list).not.toMatch(/if \(newStatus === 'active' && !canCreateMore\) \{\s*return;\s*\}/);
    expect(builder).toContain("features.activeSequences");
    expect(builder).toContain("activeSequenceLimitFromError(seqError)");
    expect(builder).toContain("activeSequenceLimitCopy(maxActive)");
    // The builder page activates through the same mutation, so it gets the same toast.
    expect(builderHook).toContain("updateSequence.mutateAsync");
  });
});

const PG_URL = process.env.AUDIT_PG_URL ?? "postgresql://audit:audit@127.0.0.1/audit_test";
type Pg = ReturnType<typeof postgres>;

const STANDINS = `
${PG_ROLE_BOOTSTRAP_SQL}
CREATE TABLE public.subscriptions (
  user_id uuid PRIMARY KEY,
  plan text
);
CREATE TABLE public.email_sequences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'draft'
);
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

  const name = `asl_${process.pid}_${Date.now().toString(36)}_${dbCounter++}`;
  const url = new URL(PG_URL);
  url.pathname = `/${name}`;
  let sql: Pg | null = null;
  try {
    await admin.unsafe(`CREATE DATABASE "${name}"`);
    sql = postgres(url.toString(), { max: 4, connect_timeout: 5 });
    await sql.unsafe(STANDINS);
    await sql.unsafe(SQL);
    await run(sql);
  } finally {
    if (sql) await sql.end({ timeout: 2 });
    await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    await admin.end({ timeout: 2 });
  }
}

type DbError = { code?: string; message?: string };

async function insertActive(sql: Pg, userId: string, name: string): Promise<DbError | null> {
  try {
    await sql`INSERT INTO public.email_sequences (user_id, name, status)
      VALUES (${userId}::uuid, ${name}, 'active')`;
    return null;
  } catch (err) {
    const error = err as DbError;
    return { code: error.code, message: error.message };
  }
}

function expectLimit(error: DbError | null, limit: number) {
  expect(error, "expected the cap to refuse").not.toBeNull();
  expect(error?.code).toBe(ACTIVE_SEQUENCE_LIMIT_CODE);
  expect(error?.message).toContain(`${ACTIVE_SEQUENCE_LIMIT_MARK} limit=${limit}`);
  expect(activeSequenceLimitFromError({ code: error?.code, message: error?.message })).toBe(
    activeSequenceLimitCopy(limit),
  );
}

describe("postgres enforces the active sequence cap", () => {
  it("allows one under the limit, rejects the next, and frees the slot when one is paused", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = crypto.randomUUID();
      const other = crypto.randomUUID();
      await sql`INSERT INTO public.subscriptions (user_id, plan) VALUES
        (${user}::uuid, 'starter'), (${other}::uuid, 'starter')`;

      expect(await insertActive(sql, user, "first")).toBeNull();
      expectLimit(await insertActive(sql, user, "second"), 1);
      // Another owner's slot is their own.
      expect(await insertActive(sql, other, "theirs")).toBeNull();

      await sql`UPDATE public.email_sequences SET status = 'paused'
        WHERE user_id = ${user}::uuid AND name = 'first'`;
      expect(await insertActive(sql, user, "after pause")).toBeNull();
      expectLimit(await insertActive(sql, user, "full again"), 1);

      // A draft does not occupy the slot, and renaming an active row does not either.
      await sql`INSERT INTO public.email_sequences (user_id, name, status)
        VALUES (${user}::uuid, 'draft', 'draft')`;
      await sql`UPDATE public.email_sequences SET name = 'renamed'
        WHERE user_id = ${user}::uuid AND name = 'after pause'`;
      const [still] = await sql`SELECT count(*)::int AS n FROM public.email_sequences
        WHERE user_id = ${user}::uuid AND status = 'active'`;
      expect(still.n).toBe(1);

      // Turning the draft on is an activation, and the slot is taken.
      let promoted: DbError | null = null;
      try {
        await sql`UPDATE public.email_sequences SET status = 'active'
          WHERE user_id = ${user}::uuid AND name = 'draft'`;
      } catch (err) {
        const error = err as DbError;
        promoted = { code: error.code, message: error.message };
      }
      expectLimit(promoted, 1);

      // Setting active on a row that already is does not count as a new one.
      await sql`UPDATE public.email_sequences SET status = 'active'
        WHERE user_id = ${user}::uuid AND name = 'renamed'`;
    });
  });

  it("rejects a statement that would activate more rows than the plan has left", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = crypto.randomUUID();
      await sql`INSERT INTO public.subscriptions (user_id, plan) VALUES (${user}::uuid, 'starter')`;
      let failed: DbError | null = null;
      try {
        await sql`INSERT INTO public.email_sequences (user_id, name, status)
          SELECT ${user}::uuid, 'bulk-' || g::text, 'active' FROM generate_series(1, 3) g`;
      } catch (err) {
        const error = err as DbError;
        failed = { code: error.code, message: error.message };
      }
      expectLimit(failed, 1);
      const [left] = await sql`SELECT count(*)::int AS n FROM public.email_sequences
        WHERE user_id = ${user}::uuid`;
      expect(left.n).toBe(0);
    });
  });

  it("does not let two concurrent activations overshoot", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = crypto.randomUUID();
      const leftUser = crypto.randomUUID();
      const rightUser = crypto.randomUUID();
      await sql`INSERT INTO public.subscriptions (user_id, plan) VALUES
        (${user}::uuid, 'starter'),
        (${leftUser}::uuid, 'growth'),
        (${rightUser}::uuid, 'growth')`;

      const raced = await Promise.allSettled([
        sql`INSERT INTO public.email_sequences (user_id, name, status) VALUES (${user}::uuid, 'left', 'active')`,
        sql`INSERT INTO public.email_sequences (user_id, name, status) VALUES (${user}::uuid, 'right', 'active')`,
      ]);
      expect(raced.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      const rejected = raced.find((result) => result.status === "rejected");
      expect(rejected && rejected.status === "rejected" ? (rejected.reason as DbError).code : "").toBe(
        ACTIVE_SEQUENCE_LIMIT_CODE,
      );
      const [rows] = await sql`SELECT count(*)::int AS n FROM public.email_sequences
        WHERE user_id = ${user}::uuid AND status = 'active'`;
      expect(rows.n).toBe(1);

      // Different owners do not wait on each other, and growth's three are three.
      const both = await Promise.allSettled([
        sql`INSERT INTO public.email_sequences (user_id, name, status) VALUES (${leftUser}::uuid, 'a', 'active')`,
        sql`INSERT INTO public.email_sequences (user_id, name, status) VALUES (${rightUser}::uuid, 'b', 'active')`,
      ]);
      expect(both.every((result) => result.status === "fulfilled")).toBe(true);
      expect(await insertActive(sql, leftUser, "c")).toBeNull();
      expect(await insertActive(sql, leftUser, "d")).toBeNull();
      expectLimit(await insertActive(sql, leftUser, "e"), 3);
    });
  });

  it("caps service_role, lets an admin owner past the plan, and fails closed without a subscription", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const customer = crypto.randomUUID();
      const admin = crypto.randomUUID();
      const unknown = crypto.randomUUID();
      await sql`INSERT INTO public.subscriptions (user_id, plan) VALUES
        (${customer}::uuid, 'free'), (${admin}::uuid, 'free')`;

      await sql.unsafe(`
        DO $$ BEGIN
          CREATE TYPE public.app_role AS ENUM ('admin', 'user');
        EXCEPTION WHEN duplicate_object THEN NULL; END $$;
        CREATE TABLE public.user_roles (
          user_id uuid NOT NULL,
          role public.app_role NOT NULL
        );
        CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
        RETURNS boolean LANGUAGE sql STABLE AS $fn$
          SELECT EXISTS (
            SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role
          );
        $fn$;
      `);
      await sql`INSERT INTO public.user_roles (user_id, role) VALUES (${admin}::uuid, 'admin')`;

      expectLimit(await insertActive(sql, customer, "free plan"), 0);
      expect(await insertActive(sql, admin, "admin plan")).toBeNull();
      expect(await insertActive(sql, admin, "admin again")).toBeNull();
      // No subscription row is the free allowance, not unlimited.
      expectLimit(await insertActive(sql, unknown, "no row"), 0);

      await sql`UPDATE public.subscriptions SET plan = 'pro' WHERE user_id = ${customer}::uuid`;
      expect(await insertActive(sql, customer, "pro one")).toBeNull();
      expect(await insertActive(sql, customer, "pro two")).toBeNull();

      await sql`GRANT USAGE ON SCHEMA public TO service_role, authenticated`;
      await sql`GRANT SELECT, INSERT, UPDATE ON public.email_sequences TO service_role, authenticated`;

      const asRole = async (role: "service_role" | "authenticated", userId: string, name: string) => {
        try {
          await sql.begin(async (tx) => {
            await tx.unsafe(`SET LOCAL ROLE ${role}`);
            await tx`INSERT INTO public.email_sequences (user_id, name, status)
              VALUES (${userId}::uuid, ${name}, 'active')`;
          });
          return null;
        } catch (err) {
          const error = err as DbError;
          return { code: error.code, message: error.message };
        }
      };

      // Back to the free cap so the service role cannot write a second active
      // sequence the plan does not have. The two pro rows above are paused first.
      await sql`UPDATE public.subscriptions SET plan = 'starter' WHERE user_id = ${customer}::uuid`;
      await sql`UPDATE public.email_sequences SET status = 'paused' WHERE user_id = ${customer}::uuid`;
      expect(await asRole("service_role", customer, "service one")).toBeNull();
      expectLimit(await asRole("service_role", customer, "service two"), 1);
      expectLimit(await asRole("authenticated", customer, "browser two"), 1);
    });
  });
});

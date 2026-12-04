import { readFileSync } from "node:fs";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { PLAN_FEATURES } from "./plan-features";
import { PG_ROLE_BOOTSTRAP_SQL } from "./test-support/pg-bootstrap";
import {
  ACTIVE_SEQUENCE_LIMIT_CODE,
  ACTIVE_SEQUENCE_LIMIT_MARK,
  UNDEFINED_COLUMN,
  activationNeedsSlot,
  activeSequenceLimitCopy,
  activeSequenceLimitFromError,
  activeSlotsUsed,
} from "./active-sequence-limit";

const SUPABASE_MIGRATION = "supabase/migrations/20261130183000_active_sequence_limit.sql";
const DRIZZLE_MIGRATION = "drizzle/migrations/0089_active_sequence_limit.sql";
const SQL = readFileSync(SUPABASE_MIGRATION, "utf8");
const DRIZZLE = readFileSync(DRIZZLE_MIGRATION, "utf8");

// is_agent_followup and its guard, in both streams.
const EXEMPT_SUPABASE = "supabase/migrations/20261130230000_agent_followups_exempt_from_sequence_cap.sql";
const EXEMPT_SQL = readFileSync(EXEMPT_SUPABASE, "utf8");
const EXEMPT_DRIZZLE = readFileSync(
  "drizzle/migrations/0086_agent_followups_exempt_from_sequence_cap.sql",
  "utf8",
);
const GUARD_DRIZZLE = readFileSync("drizzle/migrations/0087_guard_agent_followup_flag.sql", "utf8");

// One AI build takes one slot.
const BUILD_SQL = readFileSync("supabase/migrations/20261204200000_sequence_build_takes_one_slot.sql", "utf8");
const BUILD_DRIZZLE = readFileSync("drizzle/migrations/0107_sequence_build_takes_one_slot.sql", "utf8");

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

describe("the AI SDR's own follow-ups reach the live database too", () => {
  it("adds the column and the guard in both migration streams", () => {
    // The Drizzle stream had both and the Supabase stream had neither, which
    // is the one arrangement that can leave the live table without the
    // column while the bundle already filters on it.
    for (const sql of [EXEMPT_SQL, EXEMPT_DRIZZLE]) {
      expect(sql).toContain("ADD COLUMN IF NOT EXISTS is_agent_followup boolean NOT NULL DEFAULT false");
      expect(sql).toContain("SET is_agent_followup = true");
    }
    for (const sql of [EXEMPT_SQL, GUARD_DRIZZLE]) {
      expect(sql).toContain("FUNCTION public.guard_agent_followup_flag()");
      // Sorts before enforce_active_sequence_limit, which is how the cap
      // reads a flag the guard has already blanked.
      expect(sql).toContain("TRIGGER a_guard_agent_followup_flag");
      // The two streams space the list differently; the roles are the point.
      expect(sql.replace(/\s+/g, "")).toContain(
        "current_user NOT IN ('service_role','postgres','supabase_admin')".replace(/\s+/g, ""),
      );
      // Not SECURITY DEFINER: current_user has to be the caller's role.
      expect(sql.slice(sql.indexOf("guard_agent_followup_flag()"), sql.indexOf("RETURN NEW"))).not.toContain("SECURITY DEFINER");
    }
  });

  it("exempts the flag in the cap, in both streams", () => {
    for (const sql of [SQL, DRIZZLE]) {
      const trigger = sql.slice(sql.indexOf("FUNCTION public.enforce_active_sequence_limit"));
      expect(trigger).toContain("is_agent_followup");
      expect(trigger).toMatch(/is_agent_followup[^;]*THEN\s*\n?\s*RETURN NEW/);
    }
  });

  it("still counts sequences when the column has not been published yet", () => {
    const builder = readFileSync("src/components/sequences/AiSequenceBuilder.tsx", "utf8");
    // Netlify ships this file on merge; the column arrives with the migration
    // stream. Throwing on 42703 in between refused every enrolment.
    expect(builder).toContain("countError?.code === UNDEFINED_COLUMN");
    expect(builder).toContain("countActive(false)");
    expect(UNDEFINED_COLUMN).toBe("42703");
  });
});

describe("one AI build is one campaign", () => {
  it("counts a build once and every other sequence once", () => {
    expect(activeSlotsUsed([])).toBe(0);
    expect(activeSlotsUsed([{ id: "a" }, { id: "b", build_id: null }])).toBe(2);
    expect(
      activeSlotsUsed([
        { id: "a", build_id: "build-1" },
        { id: "b", build_id: "build-1" },
        { id: "c", build_id: "build-1" },
        { id: "d" },
      ]),
    ).toBe(2);
  });

  it("lets a build member resume free only while the build still holds its slot", () => {
    const active = [{ id: "b", build_id: "build-1" }];
    expect(activationNeedsSlot({ id: "a", build_id: "build-1" }, active)).toBe(false);
    expect(activationNeedsSlot({ id: "a", build_id: "build-2" }, active)).toBe(true);
    expect(activationNeedsSlot({ id: "a", build_id: null }, active)).toBe(true);
    // Its own row does not hold the slot for it.
    expect(activationNeedsSlot({ id: "b", build_id: "build-1" }, active)).toBe(true);
  });

  it("is in both migration streams and the journal", () => {
    expect(BUILD_SQL.slice(BUILD_SQL.indexOf("ALTER TABLE"))).toBe(
      BUILD_DRIZZLE.slice(BUILD_DRIZZLE.indexOf("ALTER TABLE")),
    );
    const journal = JSON.parse(readFileSync("drizzle/migrations/meta/_journal.json", "utf8")) as {
      entries: Array<{ tag: string }>;
    };
    expect(journal.entries.map((entry) => entry.tag)).toContain("0107_sequence_build_takes_one_slot");
    const trigger = BUILD_SQL.slice(BUILD_SQL.indexOf("FUNCTION public.enforce_active_sequence_limit"));
    expect(trigger).toContain("count(DISTINCT COALESCE(e.build_id, e.id))");
    expect(trigger).toContain("pg_advisory_xact_lock(hashtextextended('active-sequences:'");
    expect(trigger).toContain(`ERRCODE = '${ACTIVE_SEQUENCE_LIMIT_CODE}'`);
  });

  it("writes one build_id for the whole build, and still saves before the column is published", () => {
    const builder = readFileSync("src/components/sequences/AiSequenceBuilder.tsx", "utf8");
    expect(builder).toContain("const buildId = crypto.randomUUID()");
    expect(builder).toContain("build_id: buildId");
    expect(builder).toContain("seqError?.code === UNDEFINED_COLUMN");
    expect(builder).toContain("insert(rowsFor(false) as never)");
    // A build needs one free slot, not one per prospect.
    expect(builder).not.toContain("leadIds.length > remaining");
    const list = readFileSync("src/components/sequences/SequencesList.tsx", "utf8");
    expect(list).toContain("activeSlotsUsed(activeRows)");
    expect(list).toContain("activationNeedsSlot(sequence, activeRows)");
    // Pausing never needs a free slot.
    expect(list).not.toContain("disabled={sequence.status === 'active' && !canCreateMore}");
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
  description text,
  status text NOT NULL DEFAULT 'draft'
);
CREATE TABLE public.schema_contract (
  table_name text NOT NULL,
  column_name text NOT NULL,
  note text,
  PRIMARY KEY (table_name, column_name)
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
    await sql.unsafe(EXEMPT_SQL);
    await sql.unsafe(BUILD_SQL);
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

  it("lets the AI SDR's follow-ups past the cap and refuses the flag to a customer", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = crypto.randomUUID();
      await sql`INSERT INTO public.subscriptions (user_id, plan) VALUES (${user}::uuid, 'starter')`;
      await sql`GRANT USAGE ON SCHEMA public TO service_role, authenticated`;
      await sql`GRANT SELECT, INSERT, UPDATE ON public.email_sequences TO service_role, authenticated`;

      const insertAs = async (
        role: "service_role" | "authenticated",
        name: string,
        flag: boolean,
      ): Promise<DbError | null> => {
        try {
          await sql.begin(async (tx) => {
            await tx.unsafe(`SET LOCAL ROLE ${role}`);
            await tx`INSERT INTO public.email_sequences (user_id, name, status, is_agent_followup)
              VALUES (${user}::uuid, ${name}, 'active', ${flag})`;
          });
          return null;
        } catch (err) {
          const error = err as DbError;
          return { code: error.code, message: error.message };
        }
      };

      // Starter has one slot. The owner's own sequence takes it.
      expect(await insertAs("authenticated", "the owner's campaign", false)).toBeNull();
      expectLimit(await insertAs("authenticated", "a second campaign", false), 1);

      // The agent's per-lead follow-ups are not campaigns: three of them go
      // in with the single slot already full, and none of them take it.
      for (const n of [1, 2, 3]) {
        expect(await insertAs("service_role", `AI SDR follow-ups — lead ${n}`, true)).toBeNull();
      }
      const [counted] = await sql`SELECT count(*)::int AS n FROM public.email_sequences
        WHERE user_id = ${user}::uuid AND status = 'active' AND is_agent_followup`;
      expect(counted.n).toBe(3);

      // A customer claiming the flag does not get it, so it is not a way
      // around the cap: the row is written as an ordinary sequence and the
      // cap refuses it on the way in.
      expectLimit(await insertAs("authenticated", "sneaky", true), 1);
      await sql`UPDATE public.email_sequences SET status = 'paused'
        WHERE user_id = ${user}::uuid AND NOT is_agent_followup`;
      expect(await insertAs("authenticated", "claims the flag", true)).toBeNull();
      const [claimed] = await sql`SELECT is_agent_followup AS flag FROM public.email_sequences
        WHERE user_id = ${user}::uuid AND name = 'claims the flag'`;
      expect(claimed.flag).toBe(false);

      // Nor by editing the row afterwards.
      await sql.begin(async (tx) => {
        await tx.unsafe("SET LOCAL ROLE authenticated");
        await tx`UPDATE public.email_sequences SET is_agent_followup = true
          WHERE user_id = ${user}::uuid AND name = 'claims the flag'`;
      });
      const [edited] = await sql`SELECT is_agent_followup AS flag FROM public.email_sequences
        WHERE user_id = ${user}::uuid AND name = 'claims the flag'`;
      expect(edited.flag).toBe(false);
    });
  });
  it("lets one build of many prospects take a single slot, and no more", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = crypto.randomUUID();
      const build = crypto.randomUUID();
      await sql`INSERT INTO public.subscriptions (user_id, plan) VALUES (${user}::uuid, 'starter')`;

      // Ten prospects, one statement, one build: Starter's one slot covers it.
      await sql`INSERT INTO public.email_sequences (user_id, name, status, build_id)
        SELECT ${user}::uuid, 'prospect-' || g::text, 'active', ${build}::uuid FROM generate_series(1, 10) g`;
      const [made] = await sql`SELECT count(*)::int AS n FROM public.email_sequences
        WHERE user_id = ${user}::uuid AND status = 'active'`;
      expect(made.n).toBe(10);

      // The slot is taken: a plain sequence, a second build, or a late row
      // claiming the first build's id are all refused.
      expectLimit(await insertActive(sql, user, "plain"), 1);
      let late: DbError | null = null;
      try {
        await sql`INSERT INTO public.email_sequences (user_id, name, status, build_id)
          VALUES (${user}::uuid, 'late joiner', 'active', ${build}::uuid)`;
      } catch (err) {
        const error = err as DbError;
        late = { code: error.code, message: error.message };
      }
      expectLimit(late, 1);

      // build_id cannot be changed after the fact.
      await sql`UPDATE public.email_sequences SET build_id = gen_random_uuid()
        WHERE user_id = ${user}::uuid AND name = 'prospect-1'`;
      const [kept] = await sql`SELECT count(DISTINCT build_id)::int AS n FROM public.email_sequences
        WHERE user_id = ${user}::uuid`;
      expect(kept.n).toBe(1);

      // Pausing one prospect and resuming it is free while the build holds the slot.
      await sql`UPDATE public.email_sequences SET status = 'paused' WHERE name = 'prospect-2' AND user_id = ${user}::uuid`;
      await sql`UPDATE public.email_sequences SET status = 'active' WHERE name = 'prospect-2' AND user_id = ${user}::uuid`;

      // With the whole build paused the slot is free, and resuming it takes it again.
      await sql`UPDATE public.email_sequences SET status = 'paused' WHERE user_id = ${user}::uuid`;
      expect(await insertActive(sql, user, "plain")).toBeNull();
      let resumed: DbError | null = null;
      try {
        await sql`UPDATE public.email_sequences SET status = 'active'
          WHERE user_id = ${user}::uuid AND build_id = ${build}::uuid`;
      } catch (err) {
        const error = err as DbError;
        resumed = { code: error.code, message: error.message };
      }
      expectLimit(resumed, 1);
    });
  });
});

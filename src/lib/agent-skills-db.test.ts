import { readFileSync } from "node:fs";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { PLAN_FEATURES } from "./plan-features";
import { PG_BOOTSTRAP_SQL } from "./test-support/pg-bootstrap";
import { PREMADE_SLUGS } from "../../supabase/functions/_shared/agent-skills.ts";

const SUPABASE_MIGRATION = "supabase/migrations/20261201070000_agent_skills.sql";
const DRIZZLE_MIGRATION = "drizzle/migrations/0090_agent_skills.sql";
const SQL = readFileSync(SUPABASE_MIGRATION, "utf8");
// The policy that replaced 0090's workspace-wide one. Applied after it, the
// way the journal runs them.
const CREATOR_ONLY = readFileSync("supabase/migrations/20261204220000_custom_skills_creator_only.sql", "utf8");
const CREATOR_ONLY_DRIZZLE = readFileSync("drizzle/migrations/0109_custom_skills_creator_only.sql", "utf8");
const DRIZZLE = readFileSync(DRIZZLE_MIGRATION, "utf8");

/**
 * The agent_skills table, and the two places its SQL restates a TypeScript
 * constant. SQL cannot import either, so these are the guards that keep them
 * from drifting apart silently.
 */
describe("the SQL and the TypeScript agree", () => {
  it("reserves exactly the premade slugs", () => {
    for (const sql of [SQL, DRIZZLE]) {
      const block = sql.slice(
        sql.indexOf("agent_skills_slug_not_reserved"),
        sql.indexOf("agent_skills_name_len"),
      );
      const listed = [...block.matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]).sort();
      expect(listed).toEqual([...PREMADE_SLUGS].sort());
    }
  });

  it("states the same custom-skill allowance as PLAN_FEATURES", () => {
    for (const sql of [SQL, DRIZZLE]) {
      const fn = sql.slice(
        sql.indexOf("FUNCTION public.custom_skill_limit"),
        sql.indexOf("REVOKE ALL ON FUNCTION public.custom_skill_limit"),
      );
      for (const plan of ["free", "starter", "growth", "pro", "agency"] as const) {
        const m = fn.match(new RegExp(`WHEN '${plan}' THEN (-?\\d+)`));
        expect(m, plan).toBeTruthy();
        expect(Number(m![1]), plan).toBe(PLAN_FEATURES[plan].customSkills);
      }
      // The legacy id, and an unknown plan failing closed.
      expect(fn).toMatch(/WHEN 'elite' THEN -1/);
      expect(fn).toMatch(/ELSE 0/);
    }
  });

  it("matches the slug rule the mention parser uses", () => {
    for (const sql of [SQL, DRIZZLE]) {
      expect(sql).toContain("'^[a-z0-9][a-z0-9-]{0,62}[a-z0-9]$'");
    }
  });

  it("keeps the two streams the same but for their header", () => {
    const body = (s: string) => s.slice(s.indexOf("CREATE TABLE IF NOT EXISTS public.agent_skills"));
    expect(body(DRIZZLE)).toBe(body(SQL));
    const policy = (s: string) => s.slice(s.indexOf("-- 0090 let every"));
    expect(policy(CREATOR_ONLY_DRIZZLE)).toBe(policy(CREATOR_ONLY));
  });
});

const PG_URL = process.env.AUDIT_PG_URL ?? "postgresql://audit:audit@127.0.0.1/audit_test";
type Pg = ReturnType<typeof postgres>;

/**
 * The shared bootstrap, not a local one.
 *
 * auth.uid() is one function per database, and files that installed their own
 * incompatible bodies used to decide what every other file's RLS test saw.
 * src/lib/pg-test-bootstrap.test.ts holds that line.
 */
const STANDINS = `
${PG_BOOTSTRAP_SQL}
CREATE TABLE public.subscriptions (user_id uuid PRIMARY KEY, plan text);
CREATE TABLE public.team_members (team_owner_id uuid NOT NULL, member_user_id uuid NOT NULL, status text NOT NULL);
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
  const name = `skills_${process.pid}_${Date.now().toString(36)}_${dbCounter++}`;
  const url = new URL(PG_URL);
  url.pathname = `/${name}`;
  let sql: Pg | null = null;
  try {
    await admin.unsafe(`CREATE DATABASE "${name}"`);
    sql = postgres(url.toString(), { max: 4, connect_timeout: 5 });
    await sql.unsafe(STANDINS);
    await sql.unsafe(SQL);
    await sql.unsafe(CREATOR_ONLY);
    await run(sql);
  } finally {
    if (sql) await sql.end({ timeout: 2 });
    await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    await admin.end({ timeout: 2 });
  }
}

type DbError = { code?: string; message?: string };

async function insert(sql: Pg, userId: string, slug: string, body = "do the thing") {
  try {
    await sql`INSERT INTO public.agent_skills (user_id, slug, name, body)
      VALUES (${userId}::uuid, ${slug}, ${slug}, ${body})`;
    return null;
  } catch (err) {
    const e = err as DbError;
    return { code: e.code, message: e.message };
  }
}

describe("postgres enforces the skill rules", () => {
  it("refuses a malformed slug and a reserved one", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = crypto.randomUUID();
      await sql`INSERT INTO public.subscriptions VALUES (${user}::uuid, 'pro')`;

      for (const bad of ["-lead", "lead-", "Our-ICP", "has space", "a", "under_score"]) {
        const err = await insert(sql, user, bad);
        expect(err, `"${bad}" should be refused`).not.toBeNull();
        expect(err?.message, bad).toContain("agent_skills_slug_format");
      }
      // A premade name is reserved, so resolution never needs a precedence rule.
      const reserved = await insert(sql, user, "objection-replies");
      expect(reserved?.message).toContain("agent_skills_slug_not_reserved");
      // ...and an ordinary slug is fine.
      expect(await insert(sql, user, "our-icp")).toBeNull();
    });
  });

  it("refuses an empty or oversized body, and a duplicate slug per owner", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = crypto.randomUUID();
      const other = crypto.randomUUID();
      await sql`INSERT INTO public.subscriptions VALUES (${user}::uuid, 'pro'), (${other}::uuid, 'pro')`;

      expect((await insert(sql, user, "empty", ""))?.message).toContain("agent_skills_body_len");
      expect((await insert(sql, user, "huge", "x".repeat(20001)))?.message).toContain("agent_skills_body_len");

      expect(await insert(sql, user, "our-icp")).toBeNull();
      expect((await insert(sql, user, "our-icp"))?.code).toBe("23505");
      // The same slug is another owner's to use.
      expect(await insert(sql, other, "our-icp")).toBeNull();
    });
  });

  it("caps custom skills by plan and leaves an edit alone", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const free = crypto.randomUUID();
      const starter = crypto.randomUUID();
      const pro = crypto.randomUUID();
      const unknown = crypto.randomUUID();
      await sql`INSERT INTO public.subscriptions VALUES
        (${free}::uuid, 'free'), (${starter}::uuid, 'starter'), (${pro}::uuid, 'pro')`;

      // Explore gets none: premade skills are the free offer.
      const refused = await insert(sql, free, "a-skill");
      expect(refused?.code).toBe("P0402");
      expect(refused?.message).toContain("CUSTOM_SKILL_LIMIT limit=0");

      // Starter gets three.
      for (const n of [1, 2, 3]) expect(await insert(sql, starter, `s${n}`), `s${n}`).toBeNull();
      expect((await insert(sql, starter, "s4"))?.message).toContain("CUSTOM_SKILL_LIMIT limit=3");

      // An edit is not a new slot, which is what makes a rename possible at the cap.
      await sql`UPDATE public.agent_skills SET name = 'renamed', body = 'new body'
        WHERE user_id = ${starter}::uuid AND slug = 's1'`;
      const [still] = await sql`SELECT count(*)::int AS n FROM public.agent_skills WHERE user_id = ${starter}::uuid`;
      expect(still.n).toBe(3);

      // Deleting frees one.
      await sql`DELETE FROM public.agent_skills WHERE user_id = ${starter}::uuid AND slug = 's1'`;
      expect(await insert(sql, starter, "s5")).toBeNull();

      // Pro is unlimited; no subscription row fails closed.
      for (const n of [1, 2, 3, 4, 5, 6] as const) expect(await insert(sql, pro, `p${n}`), `p${n}`).toBeNull();
      expect((await insert(sql, unknown, "x-skill"))?.message).toContain("CUSTOM_SKILL_LIMIT limit=0");
    });
  });

  it("does not let two concurrent writes overshoot the cap", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const user = crypto.randomUUID();
      await sql`INSERT INTO public.subscriptions VALUES (${user}::uuid, 'starter')`;
      await sql`INSERT INTO public.agent_skills (user_id, slug, name, body)
        VALUES (${user}::uuid, 'one', 'one', 'b'), (${user}::uuid, 'two', 'two', 'b')`;
      // One slot left, two writers.
      const raced = await Promise.allSettled([
        sql`INSERT INTO public.agent_skills (user_id, slug, name, body) VALUES (${user}::uuid, 'left', 'left', 'b')`,
        sql`INSERT INTO public.agent_skills (user_id, slug, name, body) VALUES (${user}::uuid, 'right', 'right', 'b')`,
      ]);
      expect(raced.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const [rows] = await sql`SELECT count(*)::int AS n FROM public.agent_skills WHERE user_id = ${user}::uuid`;
      expect(rows.n).toBe(3);
    });
  });

  it("locks the table down to the user who wrote the skill", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const [rls] = await sql`SELECT relrowsecurity FROM pg_class WHERE oid = 'public.agent_skills'::regclass`;
      expect(rls.relrowsecurity).toBe(true);
      const policies = await sql<{ polname: string; qual: string; check: string }[]>`
        SELECT polname, pg_get_expr(polqual, polrelid) AS qual, pg_get_expr(polwithcheck, polrelid) AS check
          FROM pg_policy WHERE polrelid = 'public.agent_skills'::regclass`;
      expect(policies).toHaveLength(1);
      expect(policies[0].polname).toBe("agent_skills_creator_only");
      for (const expr of [policies[0].qual, policies[0].check]) {
        expect(expr).toContain("auth.uid()");
        expect(expr).not.toContain("workspace_owner");
      }
      // anon gets nothing.
      const grants = await sql<{ grantee: string }[]>`
        SELECT DISTINCT grantee FROM information_schema.role_table_grants
         WHERE table_name = 'agent_skills'`;
      expect(grants.map((g) => g.grantee)).not.toContain("anon");
    });
  });

  it("keeps a custom skill from teammates in the same workspace", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const owner = crypto.randomUUID();
      const member = crypto.randomUUID();
      const stranger = crypto.randomUUID();
      await sql`INSERT INTO public.subscriptions VALUES
        (${owner}::uuid, 'pro'), (${member}::uuid, 'pro'), (${stranger}::uuid, 'pro')`;
      // The case 0090's policy got wrong: an active invited teammate.
      await sql`INSERT INTO public.team_members VALUES (${owner}::uuid, ${member}::uuid, 'active')`;
      expect(await insert(sql, owner, "owners-icp")).toBeNull();
      expect(await insert(sql, member, "members-icp")).toBeNull();

      const as = async <T>(uid: string, run: (tx: Pg) => Promise<T>) =>
        sql.begin(async (tx) => {
          await tx`SELECT set_config('request.jwt.claim.sub', ${uid}, true)`;
          await tx`SET LOCAL ROLE authenticated`;
          return run(tx as unknown as Pg);
        }) as Promise<T>;
      const slugs = (uid: string) =>
        as(uid, async (tx) => (await tx`SELECT slug FROM public.agent_skills ORDER BY slug`).map((r) => r.slug));

      // Each sees only their own, in both directions.
      expect(await slugs(owner)).toEqual(["owners-icp"]);
      expect(await slugs(member)).toEqual(["members-icp"]);
      expect(await slugs(stranger)).toEqual([]);

      // A teammate can neither rewrite nor delete the owner's skill...
      await as(member, (tx) => tx`UPDATE public.agent_skills SET body = 'changed' WHERE slug = 'owners-icp'`);
      await as(member, (tx) => tx`DELETE FROM public.agent_skills WHERE slug = 'owners-icp'`);
      const [kept] = await sql`SELECT body FROM public.agent_skills WHERE user_id = ${owner}::uuid AND slug = 'owners-icp'`;
      expect(kept.body).toBe("do the thing");

      // ...nor write one into the owner's account, which the owner's agent would follow.
      await expect(as(member, (tx) => tx`INSERT INTO public.agent_skills (user_id, slug, name, body)
        VALUES (${owner}::uuid, 'planted', 'planted', 'b')`)).rejects.toThrow(/row-level security/i);

      // The owner cannot reach the teammate's either.
      await as(owner, (tx) => tx`DELETE FROM public.agent_skills WHERE slug = 'members-icp'`);
      const [still] = await sql`SELECT count(*)::int AS n FROM public.agent_skills WHERE user_id = ${member}::uuid`;
      expect(still.n).toBe(1);

      // And each can still manage their own.
      await as(member, (tx) => tx`UPDATE public.agent_skills SET body = 'mine' WHERE slug = 'members-icp'`);
      const [mine] = await sql`SELECT body FROM public.agent_skills WHERE user_id = ${member}::uuid`;
      expect(mine.body).toBe("mine");
      await as(member, (tx) => tx`DELETE FROM public.agent_skills WHERE slug = 'members-icp'`);
      expect(await slugs(member)).toEqual([]);
    });
  });
});

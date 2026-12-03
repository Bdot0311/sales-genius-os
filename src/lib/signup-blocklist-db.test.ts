import { readFileSync } from "node:fs";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { PG_BOOTSTRAP_SQL } from "./test-support/pg-bootstrap";

/**
 * The signup rule, run against the real trigger.
 *
 * enforce_signup_email_policy fires BEFORE INSERT on public.profiles, inside
 * the same transaction as the auth.users insert. That placement is the whole
 * point: it is the only control that still applies to a caller that never
 * loads the sign-up page, which is what the Turnstile widget cannot see and
 * what this project cannot reach Supabase's own CAPTCHA setting to stop.
 *
 * Both directions are asserted. A rule that turns away a real customer is a
 * worse outcome than the signups it blocks, so the addresses that must still
 * get through are tested as carefully as the ones that must not.
 */
const POLICY = readFileSync(
  "supabase/migrations/20260819050046_6697ebb5-6593-4e6d-9f5b-7eaac18656b7.sql",
  "utf8",
);
const DRIZZLE = "drizzle/migrations/0104_block_public_mailbox_signups.sql";
const MIRROR = "supabase/migrations/20261203060000_block_public_mailbox_signups.sql";
const SQL = readFileSync(DRIZZLE, "utf8");

const PG_URL = process.env.AUDIT_PG_URL ?? "postgresql://audit:audit@127.0.0.1/audit_test";
type Pg = ReturnType<typeof postgres>;

/** The six that actually signed up on 2026-12-03, and must not again. */
const BLOCKED = [
  "outreignd8uvn7g4@euploading.com",
  "ord1suxazxrq@euploading.com",
  "pay08897cb4afeb@euploading.com",
  "probe1796317226@gmail.com",
  "probe1796317233@example.org",
  "qa.probe.1796317062@gmail.com",
];

/** Addresses a paying customer plausibly has. Blocking one of these is the failure. */
const ALLOWED = [
  "brandon@alephwave.io",
  "will@acme.co.uk",
  "j.smith+outreign@gmail.com",
  "probert1234@gmail.com",
  "john.probe2024@company.com",
  "sales2026@realbusiness.com",
  "m.oconnor@o-connor-partners.ie",
  "probe@genuinecompany.com",
];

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
  const name = `blocklist_${process.pid}_${Date.now().toString(36)}_${dbCounter++}`;
  const url = new URL(PG_URL);
  url.pathname = `/${name}`;
  let sql: Pg | null = null;
  try {
    await admin.unsafe(`CREATE DATABASE "${name}"`);
    sql = postgres(url.toString(), { max: 2, connect_timeout: 5 });
    await sql.unsafe(PG_BOOTSTRAP_SQL);
    await sql.unsafe(`
      CREATE TABLE public.profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text);
      CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role text)
        RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT false $f$;`);
    // The live policy, seed list and trigger, then this migration on top.
    await sql.unsafe(POLICY);
    await sql.unsafe(SQL);
    await run(sql);
  } finally {
    if (sql) await sql.end({ timeout: 2 });
    await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    await admin.end({ timeout: 2 });
  }
}

async function signup(sql: Pg, email: string): Promise<string | null> {
  try {
    await sql`INSERT INTO public.profiles (email) VALUES (${email})`;
    return null;
  } catch (err) {
    return (err as { message?: string }).message ?? "rejected";
  }
}

describe("the signup policy, against the real trigger", () => {
  it("refuses every address that actually got through on 2026-12-03", async (ctx) => {
    await withPg(ctx, async (sql) => {
      for (const email of BLOCKED) {
        expect(await signup(sql, email), `${email} should be refused`).not.toBeNull();
      }
    });
  });

  it("still lets a real customer sign up", async (ctx) => {
    await withPg(ctx, async (sql) => {
      for (const email of ALLOWED) {
        expect(await signup(sql, email), `${email} must NOT be refused`).toBeNull();
      }
    });
  });

  it("refuses the public mailbox whatever the local part or case", async (ctx) => {
    await withPg(ctx, async (sql) => {
      for (const email of ["anything@euploading.com", "Mixed.Case@EUPLOADING.COM", "  x@euploading.com  "]) {
        expect(await signup(sql, email), email).toMatch(/disposable or temporary/i);
      }
    });
  });

  it("refuses the reserved test domains on their own merit", async (ctx) => {
    await withPg(ctx, async (sql) => {
      // Not probe-shaped, so only the domain rule can catch these. Without
      // this the example.* entries are invisible to the suite: the one
      // address that actually used example.org is also caught by the
      // pattern, so removing the domains changed no outcome at all.
      for (const email of ["founder@example.org", "hello@example.com", "a.b@example.net"]) {
        expect(await signup(sql, email), email).toMatch(/disposable or temporary/i);
      }
    });
  });

  it("keeps refusing what the original seed refused", async (ctx) => {
    await withPg(ctx, async (sql) => {
      // The seed this migration adds to, so a later edit cannot quietly drop it.
      for (const email of ["x@mailinator.com", "y@emalupe.com", "z@10minutemail.com"]) {
        expect(await signup(sql, email), email).not.toBeNull();
      }
    });
  });

  it("is a no-op when applied twice", async (ctx) => {
    await withPg(ctx, async (sql) => {
      await sql.unsafe(SQL);
      const [row] = await sql`SELECT count(*)::int AS n FROM public.signup_blocklist WHERE value = 'euploading.com'`;
      expect(row.n).toBe(1);
    });
  });

  it("keeps the two migration streams byte-identical", () => {
    expect(readFileSync(MIRROR, "utf8")).toBe(SQL);
  });
});

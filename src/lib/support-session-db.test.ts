import { readFileSync } from "node:fs";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { PG_BOOTSTRAP_SQL } from "./test-support/pg-bootstrap";

/**
 * Grant revoke, complete and expiry delete the GoTrue session that the
 * support sign-in created, and they leave every other session alone.
 *
 * The functions run against a throwaway database. auth.sessions here is the
 * slice of GoTrue's table the revocation touches (id, user_id, not_after,
 * created_at) plus the refresh-token and MFA rows that have to go with it.
 */

const SQL = readFileSync("drizzle/migrations/0121_support_session_revocation.sql", "utf8");
const PG_URL = process.env.AUDIT_PG_URL ?? "postgresql://audit:audit@127.0.0.1/audit_test";
type Pg = ReturnType<typeof postgres>;

let dbCounter = 0;

const SCHEMA = `
  CREATE TABLE public.support_access_grants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL,
    scopes text[] NOT NULL DEFAULT '{}',
    granted_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    completed_at timestamptz
  );
  CREATE TABLE public.support_access_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    grant_id uuid REFERENCES public.support_access_grants(id),
    user_id uuid NOT NULL,
    admin_id uuid NOT NULL,
    action text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE auth.sessions (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    not_after timestamptz
  );
  CREATE TABLE auth.refresh_tokens (
    id bigserial PRIMARY KEY,
    token text NOT NULL,
    user_id uuid NOT NULL,
    session_id uuid REFERENCES auth.sessions(id) ON DELETE CASCADE,
    revoked boolean NOT NULL DEFAULT false
  );
  CREATE TABLE auth.mfa_amr_claims (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL REFERENCES auth.sessions(id) ON DELETE CASCADE
  );
`;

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
  const name = `support_sess_${process.pid}_${Date.now().toString(36)}_${dbCounter++}`;
  const url = new URL(PG_URL);
  url.pathname = `/${name}`;
  let sql: Pg | null = null;
  try {
    await admin.unsafe(`CREATE DATABASE "${name}"`);
    sql = postgres(url.toString(), { max: 1, connect_timeout: 5 });
    await sql.unsafe(PG_BOOTSTRAP_SQL);
    await sql.unsafe(SCHEMA);
    await sql.unsafe(SQL);
    await run(sql);
  } finally {
    if (sql) await sql.end({ timeout: 2 });
    await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => {});
    await admin.end({ timeout: 2 });
  }
}

const CUSTOMER = "10000000-0000-4000-8000-000000000001";
const OTHER = "10000000-0000-4000-8000-000000000002";
const ADMIN = "10000000-0000-4000-8000-000000000003";
const SUPPORT_SESSION = "20000000-0000-4000-8000-000000000001";
const OTHER_SESSION = "20000000-0000-4000-8000-000000000002";

async function seed(sql: Pg, expiresSql = "now() + interval '14 days'") {
  const [grant] = await sql.unsafe<{ id: string }[]>(
    `INSERT INTO public.support_access_grants (user_id, expires_at)
     VALUES ('${CUSTOMER}', ${expiresSql}) RETURNING id`,
  );
  await sql`
    INSERT INTO auth.sessions (id, user_id) VALUES
      (${SUPPORT_SESSION}::uuid, ${CUSTOMER}::uuid),
      (${OTHER_SESSION}::uuid, ${CUSTOMER}::uuid)`;
  await sql`
    INSERT INTO auth.refresh_tokens (token, user_id, session_id) VALUES
      ('support-refresh', ${CUSTOMER}::uuid, ${SUPPORT_SESSION}::uuid),
      ('own-refresh', ${CUSTOMER}::uuid, ${OTHER_SESSION}::uuid)`;
  await sql`
    INSERT INTO auth.mfa_amr_claims (session_id) VALUES
      (${SUPPORT_SESSION}::uuid),
      (${OTHER_SESSION}::uuid)`;
  const [event] = await sql<{ id: string }[]>`
    INSERT INTO public.support_access_events (grant_id, user_id, admin_id, action)
    VALUES (${grant.id}::uuid, ${CUSTOMER}::uuid, ${ADMIN}::uuid, 'Support sign-in requested')
    RETURNING id`;
  return { grantId: grant.id, eventId: event.id };
}

async function sessionCount(sql: Pg, id: string) {
  const [row] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM auth.sessions WHERE id = ${id}::uuid`;
  return row.n;
}

async function tokenCount(sql: Pg, id: string) {
  const [row] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM auth.refresh_tokens WHERE session_id = ${id}::uuid`;
  return row.n;
}

describe("a support session dies with its grant", () => {
  it("pins a fresh session for a minute and then binds it to the grant expiry", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const { eventId } = await seed(sql);
      const [pinned] = await sql<{ pin_new_auth_session: boolean }[]>`
        SELECT public.pin_new_auth_session(${SUPPORT_SESSION}::uuid, ${CUSTOMER}::uuid)`;
      expect(pinned.pin_new_auth_session).toBe(true);
      const [pinnedRow] = await sql<{ seconds: number }[]>`
        SELECT extract(epoch FROM (not_after - now()))::int AS seconds
          FROM auth.sessions WHERE id = ${SUPPORT_SESSION}::uuid`;
      expect(pinnedRow.seconds).toBeGreaterThan(30);
      expect(pinnedRow.seconds).toBeLessThanOrEqual(60);

      const [bound] = await sql<{ attach_support_auth_session: boolean }[]>`
        SELECT public.attach_support_auth_session(${eventId}::uuid, ${SUPPORT_SESSION}::uuid)`;
      expect(bound.attach_support_auth_session).toBe(true);
      const [after] = await sql<{ matches: boolean }[]>`
        SELECT s.not_after = g.expires_at AS matches
          FROM auth.sessions s, public.support_access_grants g
         WHERE s.id = ${SUPPORT_SESSION}::uuid`;
      expect(after.matches).toBe(true);
      expect(await sessionCount(sql, OTHER_SESSION)).toBe(1);
    });
  });

  it("does not pin an old session or bind a session that belongs to someone else", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const { eventId } = await seed(sql);
      await sql`UPDATE auth.sessions SET created_at = now() - interval '1 hour' WHERE id = ${SUPPORT_SESSION}::uuid`;
      const [stale] = await sql<{ pin_new_auth_session: boolean }[]>`
        SELECT public.pin_new_auth_session(${SUPPORT_SESSION}::uuid, ${CUSTOMER}::uuid)`;
      expect(stale.pin_new_auth_session).toBe(false);

      await sql`
        INSERT INTO auth.sessions (id, user_id) VALUES (${"20000000-0000-4000-8000-000000000099"}::uuid, ${OTHER}::uuid)`;
      const [wrong] = await sql<{ attach_support_auth_session: boolean }[]>`
        SELECT public.attach_support_auth_session(${eventId}::uuid, ${"20000000-0000-4000-8000-000000000099"}::uuid)`;
      expect(wrong.attach_support_auth_session).toBe(false);
      const [event] = await sql<{ auth_session_id: string | null }[]>`
        SELECT auth_session_id FROM public.support_access_events WHERE id = ${eventId}::uuid`;
      expect(event.auth_session_id).toBeNull();
    });
  });

  it("deletes the support session when the customer revokes, and leaves their own session", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const { grantId, eventId } = await seed(sql);
      await sql`SELECT public.attach_support_auth_session(${eventId}::uuid, ${SUPPORT_SESSION}::uuid)`;
      await sql`UPDATE public.support_access_grants SET revoked_at = now() WHERE id = ${grantId}::uuid`;
      expect(await sessionCount(sql, SUPPORT_SESSION)).toBe(0);
      expect(await tokenCount(sql, SUPPORT_SESSION)).toBe(0);
      const [mfa] = await sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM auth.mfa_amr_claims WHERE session_id = ${SUPPORT_SESSION}::uuid`;
      expect(mfa.n).toBe(0);
      expect(await sessionCount(sql, OTHER_SESSION)).toBe(1);
      expect(await tokenCount(sql, OTHER_SESSION)).toBe(1);
    });
  });

  it("deletes the support session when the admin marks the grant complete", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const { grantId, eventId } = await seed(sql);
      await sql`SELECT public.attach_support_auth_session(${eventId}::uuid, ${SUPPORT_SESSION}::uuid)`;
      await sql`UPDATE public.support_access_grants SET completed_at = now() WHERE id = ${grantId}::uuid`;
      expect(await sessionCount(sql, SUPPORT_SESSION)).toBe(0);
      expect(await sessionCount(sql, OTHER_SESSION)).toBe(1);
    });
  });

  it("refuses a session whose grant has expired, and deletes it on the load check", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const { grantId, eventId } = await seed(sql);
      await sql`SELECT public.attach_support_auth_session(${eventId}::uuid, ${SUPPORT_SESSION}::uuid)`;
      // Time passing does not update the row, so the trigger does not run.
      // The load check is what deletes the session.
      await sql`ALTER TABLE public.support_access_grants DISABLE TRIGGER support_grant_revoke_sessions`;
      await sql`UPDATE public.support_access_grants SET expires_at = now() - interval '1 minute' WHERE id = ${grantId}::uuid`;
      await sql`ALTER TABLE public.support_access_grants ENABLE TRIGGER support_grant_revoke_sessions`;

      const [second] = await sql<{ id: string }[]>`
        INSERT INTO public.support_access_events (grant_id, user_id, admin_id, action)
        VALUES (${grantId}::uuid, ${CUSTOMER}::uuid, ${ADMIN}::uuid, 'Support sign-in requested')
        RETURNING id`;
      const [refused] = await sql<{ attach_support_auth_session: boolean }[]>`
        SELECT public.attach_support_auth_session(${second.id}::uuid, ${OTHER_SESSION}::uuid)`;
      expect(refused.attach_support_auth_session).toBe(false);
      expect(await sessionCount(sql, OTHER_SESSION)).toBe(1);

      const [state] = await sql<{ support_auth_session_state: { support: boolean; live: boolean } }[]>`
        SELECT public.support_auth_session_state(${SUPPORT_SESSION}::uuid)`;
      expect(state.support_auth_session_state).toEqual({ support: true, live: false });
      expect(await sessionCount(sql, SUPPORT_SESSION)).toBe(0);
      expect(await tokenCount(sql, SUPPORT_SESSION)).toBe(0);
      expect(await sessionCount(sql, OTHER_SESSION)).toBe(1);

      const [ordinary] = await sql<{ support_auth_session_state: { support: boolean } }[]>`
        SELECT public.support_auth_session_state(${OTHER_SESSION}::uuid)`;
      expect(ordinary.support_auth_session_state).toEqual({ support: false });
      expect(await sessionCount(sql, OTHER_SESSION)).toBe(1);
    });
  });

  it("does not let an authenticated caller delete a session", async (ctx) => {
    await withPg(ctx, async (sql) => {
      const { eventId } = await seed(sql);
      await sql`SELECT public.attach_support_auth_session(${eventId}::uuid, ${SUPPORT_SESSION}::uuid)`;
      await sql`SET ROLE authenticated`;
      try {
        await expect(sql`SELECT public.revoke_support_auth_session(${SUPPORT_SESSION}::uuid)`).rejects.toThrow(/permission denied/i);
        await expect(sql`SELECT public.support_auth_session_state(${SUPPORT_SESSION}::uuid)`).rejects.toThrow(/permission denied/i);
      } finally {
        await sql`RESET ROLE`;
      }
      expect(await sessionCount(sql, SUPPORT_SESSION)).toBe(1);
    });
  });
});

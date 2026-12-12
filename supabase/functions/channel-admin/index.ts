// channel-admin: admin controls for the WhatsApp and LinkedIn gateway
// (MULTICHANNEL_SPEC.md phase 3).
//
// pools_list   every workspace an admin granted its own gateway pool, with its
//              accounts. Agency workspaces need no grant: 0157 puts them in the
//              "agency" pool automatically.
// pool_set     put a workspace (by owner email) on a pool, or back on shared.
//              Its existing accounts move with it: the replica holding each one
//              stops renewing it and a replica started with WORKER_POOL=<pool>
//              restores it from the saved session.
// keys_status  how many saved sessions and proxies each KEK version wraps.
// keys_rotate  re-wrap every data key still under CHANNEL_KEK_PREVIOUS with
//              CHANNEL_KEK. Only the wrapped data key changes; the session or
//              proxy ciphertext is never decrypted.
//
// Admins only. No secret value is ever returned.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@^2.76.1";
import { z } from "npm:zod@3.23.8";
import { fromBytea, kekFor, keyringFrom, rewrap, rowToSealed, toBytea } from "../_shared/channel-crypto.ts";
import { workspaceOwnerFor } from "../_shared/channel-gateway.ts";
import { type KeyCount, normalizePool, rotationStatus, suggestedPool } from "../_shared/channel-admin.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("pools_list") }),
  z.object({ action: z.literal("pool_set"), email: z.string().email().max(320), pool: z.string().max(60).nullable().optional() }),
  z.object({ action: z.literal("keys_status") }),
  z.object({ action: z.literal("keys_rotate") }),
]);

const TABLES = [
  { table: "channel_sessions" as const, idColumn: "connection_id" },
  { table: "channel_proxies" as const, idColumn: "id" },
];
const ROTATE_BATCH = 200;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Missing authorization header" }, 401);
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user) return json({ error: "Unauthorized" }, 401);
    const { data: isAdmin } = await admin.rpc("has_role", { _user_id: user.id, _role: "admin" });
    if (isAdmin !== true) return json({ error: "Admins only" }, 403);

    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return json({ error: "Invalid request", fields: Object.keys(parsed.error.flatten().fieldErrors) }, 400);
    const b = parsed.data;

    const listPools = async () => {
      const { data: pools, error } = await admin
        .from("channel_worker_pools").select("user_id, pool, note, updated_at").order("updated_at", { ascending: false });
      if (error) {
        const missing = error.code === "PGRST205" || error.code === "42P01";
        return json({
          error: missing ? "The channel_worker_pools table isn't in the database yet. Publish in Lovable to apply migration 0157, then reload." : error.message,
          code: missing ? "not_installed" : undefined,
        }, missing ? 503 : 500);
      }
      const ids = (pools ?? []).map((p) => p.user_id);
      const counts: Record<string, number> = {};
      if (ids.length) {
        const { data: conns } = await admin
          .from("channel_connections").select("user_id").in("user_id", ids).neq("status", "disconnected").eq("demo_seed", false);
        for (const c of conns ?? []) counts[c.user_id] = (counts[c.user_id] ?? 0) + 1;
      }
      return json({ pools: (pools ?? []).map((p) => ({ ...p, accounts: counts[p.user_id] ?? 0 })) });
    };

    if (b.action === "pools_list") return await listPools();

    if (b.action === "pool_set") {
      const email = b.email.trim().toLowerCase();
      const { data: profile, error } = await admin.from("profiles").select("id, email").eq("email", email).maybeSingle();
      if (error) return json({ error: error.message }, 500);
      if (!profile) return json({ error: "No workspace with that email." }, 404);
      // A teammate's email still means the workspace's owner.
      const ownerId = await workspaceOwnerFor(admin, profile.id);

      const wanted = b.pool === undefined ? { pool: suggestedPool(ownerId) } : normalizePool(b.pool);
      if ("error" in wanted) return json({ error: wanted.error }, 400);

      if (wanted.pool) {
        const { error: writeError } = await admin.from("channel_worker_pools").upsert({
          user_id: ownerId, pool: wanted.pool, note: profile.email, updated_by: user.id, updated_at: new Date().toISOString(),
        });
        if (writeError) return json({ error: writeError.message }, 500);
      } else {
        const { error: deleteError } = await admin.from("channel_worker_pools").delete().eq("user_id", ownerId);
        if (deleteError) return json({ error: deleteError.message }, 500);
      }
      // Back to whatever the plan gives (agency for Agency, else shared).
      const { error: moveError } = await admin.rpc("sync_channel_worker_pool", { p_user_id: ownerId });
      if (moveError) return json({ error: `The pool was saved, but the accounts did not move: ${moveError.message}` }, 500);
      return await listPools();
    }

    let ring;
    try {
      ring = keyringFrom((name) => Deno.env.get(name));
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : "The channel keys are misconfigured" }, 500);
    }
    if (!ring) return json({ error: "CHANNEL_KEK is not set, so there is nothing to rotate." }, 503);

    const status = async () => {
      const counts: KeyCount[] = [];
      for (const { table } of TABLES) {
        const { data, error } = await admin.from(table).select("key_version");
        if (error) throw new Error(`${table}: ${error.message}`);
        const by: Record<number, number> = {};
        for (const r of data ?? []) by[r.key_version] = (by[r.key_version] ?? 0) + 1;
        for (const [v, n] of Object.entries(by)) counts.push({ table, key_version: Number(v), rows: n });
      }
      return {
        current_version: ring.current.version,
        previous_version: ring.previous?.version ?? null,
        counts,
        ...rotationStatus(counts, ring.current.version, ring.previous?.version ?? null),
      };
    };

    if (b.action === "keys_status") return json(await status());

    // keys_rotate
    if (!ring.previous) {
      return json({ error: "Set CHANNEL_KEK_PREVIOUS (the old key) and its version before rotating." }, 400);
    }
    let rewrapped = 0, skipped = 0;
    for (const { table, idColumn } of TABLES) {
      for (;;) {
        const { data: rows, error } = await admin
          .from(table)
          .select(`${idColumn}, key_version, wrapped_dek, ciphertext, iv, auth_tag`)
          .eq("key_version", ring.previous.version)
          .limit(ROTATE_BATCH);
        if (error) return json({ error: `${table}: ${error.message}`, rewrapped }, 500);
        if (!rows?.length) break;
        let progressed = false;
        // The select string is built from idColumn, so the typed client cannot parse it.
        for (const row of rows as unknown as Record<string, unknown>[]) {
          const id = String(row[idColumn]);
          const sealed = rowToSealed(row as never);
          const next = await rewrap(sealed, kekFor(ring, sealed.key_version), ring.current.kek, ring.current.version, id);
          // Only if nobody rewrote the row since it was read: a gateway saving
          // a new session at the same moment wins, and its row is already
          // sealed under whichever key it holds.
          const { data: updated, error: writeError } = await admin
            .from(table)
            .update({ key_version: next.key_version, wrapped_dek: toBytea(next.wrapped_dek) })
            .eq(idColumn, id)
            .eq("key_version", sealed.key_version)
            .eq("wrapped_dek", toBytea(fromBytea(String(row.wrapped_dek))))
            .select(idColumn);
          if (writeError) return json({ error: `${table}: ${writeError.message}`, rewrapped }, 500);
          if (updated?.length) {
            rewrapped++;
            progressed = true;
          } else skipped++;
        }
        if (!progressed) break;
      }
    }
    return json({ rewrapped, skipped, ...(await status()) });
  } catch (e) {
    console.error("channel-admin failed", e instanceof Error ? e.message : "unknown error");
    return json({ error: "The request could not be completed" }, 500);
  }
});

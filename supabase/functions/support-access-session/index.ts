import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import {
  grantIsLive,
  mayIssueSupportSession,
  sessionIdFromAccessToken,
  subjectFromAccessToken,
  type SupportGrant,
} from "../_shared/support-session-policy.ts";

/**
 * Lets an admin sign in as a customer who has granted support access.
 *
 * Only for an admin, only while the grant is live, and the sign-in is written
 * to support_access_events before any token is returned. The GoTrue session
 * id is stored on that row and auth.sessions.not_after is set to the grant
 * expiry. Revoke, complete and expiry delete that session server-side
 * (0121_support_session_revocation). generateLink sends no email.
 *
 * `status` and `end` run as the customer session the admin is holding. They
 * read session_id from the verified JWT, never from the body.
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SIGNED_IN = "OutReign team signed in to your account to set up your campaign";
const REFUSED = "Sign-in was refused before a session was issued";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

type Db = {
  from: (table: string) => any;
  rpc: (fn: string, args?: Record<string, unknown>) => any;
  auth: any;
};

function bearer(req: Request): string {
  const header = req.headers.get("Authorization") ?? "";
  return header.replace(/^Bearer\s+/i, "").trim();
}

async function exchangeMagicLink(
  url: string,
  apiKey: string,
  tokenHash: string,
): Promise<{ access_token: string; refresh_token: string } | null> {
  const res = await fetch(`${url}/auth/v1/verify`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: apiKey,
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ type: "magiclink", token_hash: tokenHash }),
  });
  if (!res.ok) {
    console.error("support-access-session: verify failed", res.status);
    return null;
  }
  const body = await res.json().catch(() => null) as { access_token?: unknown; refresh_token?: unknown } | null;
  if (!body || typeof body.access_token !== "string" || typeof body.refresh_token !== "string") return null;
  return { access_token: body.access_token, refresh_token: body.refresh_token };
}

async function logoutAccessToken(url: string, apiKey: string, accessToken: string): Promise<void> {
  await fetch(`${url}/auth/v1/logout?scope=local`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: apiKey,
      Authorization: `Bearer ${accessToken}`,
    },
  }).catch((err) => {
    console.error("support-access-session: logout failed", err instanceof Error ? err.message : err);
  });
}

async function markRefused(admin: Db, eventId: string): Promise<void> {
  const { error } = await admin.from("support_access_events").update({ action: REFUSED }).eq("id", eventId);
  if (error) console.error("support-access-session: could not record the refusal", error.message);
}

async function customerLabel(admin: Db, userId: string): Promise<string> {
  const { data } = await admin.from("profiles").select("full_name, display_name, email").eq("id", userId).maybeSingle();
  const row = data as { full_name?: string | null; display_name?: string | null; email?: string | null } | null;
  return [row?.full_name, row?.display_name, row?.email].find((value) => typeof value === "string" && value.trim()) ?? "";
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Unauthorized" }, 401);

    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const admin = createClient(url, serviceKey);
    const caller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
      global: { headers: { Authorization: authHeader } },
    });

    const body = await req.json().catch(() => ({}));
    const action = body?.action === "status" || body?.action === "end" || body?.action === "release"
      ? body.action
      : "issue";

    if (action === "status" || action === "end") {
      return await handleCurrentSession(admin, caller, bearer(req), action);
    }

    const { data: { user }, error: authError } = await caller.auth.getUser();
    if (authError || !user) return json({ error: "Unauthorized" }, 401);

    const { data: role } = await admin
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .eq("role", "admin")
      .maybeSingle();
    if (!role) return json({ error: "Forbidden — admin only" }, 403);

    if (action === "release") {
      const sessionId = typeof body?.sessionId === "string" ? body.sessionId : "";
      if (!sessionId) return json({ error: "sessionId is required" }, 400);
      // Only a session recorded on a support sign-in. A customer's own login is not.
      const { data: released, error: releaseError } = await admin.rpc("revoke_support_auth_session", {
        p_session_id: sessionId,
      });
      if (releaseError) {
        console.error("support-access-session: release failed", releaseError.message);
        return json({ error: "Could not close this session" }, 500);
      }
      return json({ released: released === true });
    }

    return await handleIssue(admin, url, serviceKey, user.id, body);
  } catch (err) {
    console.error("support-access-session failed", err instanceof Error ? err.message : err);
    return json({ error: "Could not open this account" }, 500);
  }
});

async function handleCurrentSession(admin: Db, caller: Db, token: string, action: "status" | "end"): Promise<Response> {
  const { data: { user }, error: authError } = await caller.auth.getUser();
  if (authError || !user) return json({ error: "Unauthorized" }, 401);
  const sessionId = sessionIdFromAccessToken(token);
  const sub = subjectFromAccessToken(token);
  if (!sessionId || sub !== user.id) return json({ support: false });

  const { data, error } = await admin.rpc("support_auth_session_state", { p_session_id: sessionId });
  if (error || !data || typeof data !== "object") {
    console.error("support-access-session: state failed", error?.message);
    return json({ error: "Could not check this session" }, 500);
  }
  const state = data as { support?: boolean; live?: boolean; customerId?: string; grantId?: string; expiresAt?: string; sessionId?: string };
  if (action === "end" && state.support && state.live) {
    const { error: revokeError } = await admin.rpc("revoke_support_auth_session", { p_session_id: sessionId });
    if (revokeError) {
      console.error("support-access-session: end failed", revokeError.message);
      return json({ error: "Could not close this session" }, 500);
    }
    return json({ support: true, live: false, ended: true });
  }
  if (action === "status" && state.support && state.live && state.customerId) {
    const label = await customerLabel(admin, state.customerId);
    return json({ ...state, customerLabel: label });
  }
  return json(state);
}

async function handleIssue(admin: Db, url: string, serviceKey: string, adminId: string, body: { grantId?: unknown }): Promise<Response> {
  const grantId = typeof body?.grantId === "string" ? body.grantId : "";
  if (!grantId) return json({ error: "grantId is required" }, 400);

  const { data: grant, error: grantError } = await admin
    .from("support_access_grants")
    .select("id, user_id, expires_at, revoked_at, completed_at")
    .eq("id", grantId)
    .maybeSingle();
  if (grantError || !grant) return json({ error: "Access grant not found" }, 404);
  const row = grant as SupportGrant & { id: string; user_id: string; expires_at: string };
  if (!grantIsLive(row)) return json({ error: "This customer's access has ended" }, 403);
  if (row.user_id === adminId) return json({ error: "That is your own account" }, 400);

  // Log first. No link, and no session, unless this row exists.
  const { data: eventRow, error: logError } = await admin.from("support_access_events").insert({
    grant_id: row.id,
    user_id: row.user_id,
    admin_id: adminId,
    action: "Support sign-in requested",
  }).select("id").single();
  const eventId = (eventRow as { id?: string } | null)?.id;
  if (logError || !eventId) {
    console.error("support-access-session: could not log the sign-in", logError?.message);
    return json({ error: "Could not open this account" }, 500);
  }

  let accessToken = "";
  let refreshToken = "";
  let sessionId: string | null = null;
  let sessionBound = false;
  let sessionUserMatchesGrant = false;

  const refuse = async (status: number, message: string) => {
    if (sessionId && sessionBound) {
      await admin.rpc("revoke_support_auth_session", { p_session_id: sessionId });
    }
    if (accessToken) await logoutAccessToken(url, serviceKey, accessToken);
    await markRefused(admin, eventId);
    return json({ error: message }, status);
  };

  const { data: target, error: userError } = await admin.auth.admin.getUserById(row.user_id);
  const email = target?.user?.email;
  if (userError || !email) return refuse(404, "Customer account not found");

  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
  });
  const tokenHash = link?.properties?.hashed_token;
  if (linkError || !tokenHash) {
    console.error("support-access-session: generateLink failed", linkError?.message);
    return refuse(500, "Could not open this account");
  }

  const exchanged = await exchangeMagicLink(url, serviceKey, tokenHash);
  if (!exchanged) return refuse(500, "Could not open this account");
  accessToken = exchanged.access_token;
  refreshToken = exchanged.refresh_token;
  sessionId = sessionIdFromAccessToken(accessToken);
  sessionUserMatchesGrant = !!sessionId && subjectFromAccessToken(accessToken) === row.user_id;
  if (!sessionUserMatchesGrant || !sessionId) return refuse(500, "Could not open this account");

  const { data: pinned, error: pinError } = await admin.rpc("pin_new_auth_session", {
    p_session_id: sessionId,
    p_user_id: row.user_id,
  });
  if (pinError || pinned !== true) {
    console.error("support-access-session: could not pin the session", pinError?.message);
    return refuse(500, "Could not open this account");
  }

  const { data: again, error: againError } = await admin
    .from("support_access_grants")
    .select("id, user_id, expires_at, revoked_at, completed_at")
    .eq("id", grantId)
    .maybeSingle();
  const still = again as SupportGrant | null;
  if (againError || !grantIsLive(still)) return refuse(403, "This customer's access has ended");

  const { data: bound, error: bindError } = await admin.rpc("attach_support_auth_session", {
    p_event_id: eventId,
    p_session_id: sessionId,
  });
  if (bindError || bound !== true) {
    console.error("support-access-session: could not bind the session", bindError?.message);
    return refuse(500, "Could not open this account");
  }
  sessionBound = true;

  const { error: wordingError } = await admin
    .from("support_access_events")
    .update({ action: SIGNED_IN })
    .eq("id", eventId);
  if (wordingError) {
    console.error("support-access-session: could not record the sign-in", wordingError.message);
    return refuse(500, "Could not open this account");
  }

  const issued = mayIssueSupportSession({
    callerIsAdmin: true,
    grantLive: true,
    signInLogged: true,
    sessionBound,
    sessionUserMatchesGrant,
  });
  if (!issued) return refuse(500, "Could not open this account");

  return json({
    accessToken,
    refreshToken,
    userId: row.user_id,
    expiresAt: row.expires_at,
    sessionId,
  });
}

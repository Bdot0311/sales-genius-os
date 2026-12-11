/**
 * A short sign-in for one mission run.
 *
 * agent-chat and every function it calls act as a signed-in user, so a
 * scheduled mission signs its owner in for the run (a one-time link that is
 * never emailed, exchanged at once for a session), runs the agent with that
 * session, and signs that session out when the run ends. Only this session is
 * signed out; the owner's other devices are untouched.
 */

export interface MissionSession {
  token: string;
}

export async function mintMissionSession(admin: any, userId: string): Promise<MissionSession | { error: string }> {
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!url || !anon) return { error: "The backend is missing its public key, so the agent could not start." };
  const { data: found, error: userError } = await admin.auth.admin.getUserById(userId);
  const email = found?.user?.email;
  if (userError || !email) return { error: "Could not read the workspace owner's account, so the agent could not start." };
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = link?.properties?.hashed_token;
  if (linkError || !tokenHash) return { error: "Could not start a session for the agent." };
  // Exchanged over the Auth API directly (as support-access-session does), so
  // this file needs no supabase-js import and stays inside the app's typecheck.
  const res = await fetch(`${url}/auth/v1/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: anon, Authorization: `Bearer ${anon}` },
    body: JSON.stringify({ type: "magiclink", token_hash: tokenHash }),
  }).catch(() => null);
  const verified = res && res.ok ? ((await res.json().catch(() => null)) as { access_token?: unknown } | null) : null;
  const token = typeof verified?.access_token === "string" ? verified.access_token : "";
  if (!token) return { error: "Could not start a session for the agent." };
  return { token };
}

export async function endMissionSession(admin: any, token: string | null | undefined): Promise<void> {
  if (!token) return;
  try {
    await admin.auth.admin.signOut(token, "local");
  } catch (error) {
    console.error("[mission] could not sign the run's session out", error);
  }
}

/**
 * Starts the agent's turn without holding this worker for the whole turn.
 * agent-chat saves its reply to the thread; the runner reads it from there.
 */
export function startMissionAgentTurn(token: string, body: Record<string, unknown>): void {
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const turn = fetch(`${url}/functions/v1/agent-chat`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, apikey: anon, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
    .then((r) => r.text())
    .catch((error) => console.error("[mission] agent turn did not start", error));
  const waitUntil = (globalThis as any).EdgeRuntime?.waitUntil;
  if (typeof waitUntil === "function") waitUntil(turn);
}

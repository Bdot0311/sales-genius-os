import { supabase } from "@/integrations/supabase/client";

/**
 * Signing in as a customer from Campaign Setup.
 *
 * The admin's own session is kept in sessionStorage (this tab only) while the
 * browser holds the customer's session, so "Back to admin" can put it back
 * without a password. A full page load follows each swap: admin role,
 * credits, plan and maintenance hooks all cache the user they started with.
 */

export const SUPPORT_SESSION_KEY = "outreign:support-session";

export interface SupportSessionStash {
  grantId: string;
  customerId: string;
  customerLabel: string;
  expiresAt: string;
  adminAccessToken: string;
  adminRefreshToken: string;
  adminReturnPath: string;
  startedAt: string;
}

export function readSupportSession(): SupportSessionStash | null {
  try {
    const raw = sessionStorage.getItem(SUPPORT_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SupportSessionStash>;
    if (!parsed?.adminRefreshToken || !parsed.grantId || !parsed.customerId) return null;
    return parsed as SupportSessionStash;
  } catch {
    return null;
  }
}

export function isSupportSessionActive(): boolean {
  return readSupportSession() !== null;
}

/** Signs this tab in as the customer behind a live support grant. */
export async function startSupportSession(opts: {
  grantId: string;
  customerLabel: string;
  returnPath?: string;
}): Promise<void> {
  if (readSupportSession()) {
    throw new Error("You're already inside a customer's account. Go back to admin first.");
  }

  const { data: { session: adminSession } } = await supabase.auth.getSession();
  if (!adminSession?.refresh_token) throw new Error("Not signed in");

  const { data, error } = await supabase.functions.invoke("support-access-session", {
    body: { grantId: opts.grantId },
  });
  const payload = data as { tokenHash?: string; userId?: string; expiresAt?: string; error?: string } | null;
  if (error || !payload?.tokenHash || !payload.userId) {
    throw new Error(payload?.error ?? error?.message ?? "Could not open this account");
  }

  const stash: SupportSessionStash = {
    grantId: opts.grantId,
    customerId: payload.userId,
    customerLabel: opts.customerLabel,
    expiresAt: payload.expiresAt ?? "",
    adminAccessToken: adminSession.access_token,
    adminRefreshToken: adminSession.refresh_token,
    adminReturnPath: opts.returnPath ?? "/admin/users?tab=campaign-setup",
    startedAt: new Date().toISOString(),
  };
  // Stash first: if the swap below succeeds and anything after it fails, the
  // banner still has the way back.
  sessionStorage.setItem(SUPPORT_SESSION_KEY, JSON.stringify(stash));

  const { error: verifyError } = await supabase.auth.verifyOtp({
    token_hash: payload.tokenHash,
    type: "magiclink",
  });
  if (verifyError) {
    sessionStorage.removeItem(SUPPORT_SESSION_KEY);
    // verifyOtp failed, so the admin session is still the current one.
    throw new Error(verifyError.message || "Could not open this account");
  }

  window.location.assign("/dashboard");
}

/** Leaves the customer's account and puts the admin's session back. */
export async function endSupportSession(): Promise<void> {
  const stash = readSupportSession();
  sessionStorage.removeItem(SUPPORT_SESSION_KEY);
  if (!stash) {
    window.location.assign("/dashboard");
    return;
  }

  // Ends the customer session on this device only; their own devices keep theirs.
  try {
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    /* noop: setSession below replaces it either way */
  }

  const { error } = await supabase.auth.setSession({
    access_token: stash.adminAccessToken,
    refresh_token: stash.adminRefreshToken,
  });
  if (error) {
    // The stashed admin session expired or was rotated away: sign in again.
    window.location.assign("/auth");
    return;
  }
  window.location.assign(stash.adminReturnPath);
}

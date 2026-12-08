import { supabase } from "@/integrations/supabase/client";
import { sessionIdFromAccessToken } from "../../supabase/functions/_shared/support-session-policy.ts";

/**
 * Signing in as a customer from Campaign Setup.
 *
 * The admin's tokens stay in sessionStorage for this tab. The customer
 * session is the browser's Supabase session (shared localStorage outside a
 * Lovable preview frame), so every tab on this origin is that customer until
 * the visit ends. A marker without tokens is what those tabs read so the
 * banner is up even when this tab's stash is gone.
 *
 * The GoTrue session id is recorded server-side. Revoke, complete and expiry
 * delete it there. This module only decides what the tab should show, and
 * signs out locally when the server says the grant is over.
 */

export const SUPPORT_SESSION_KEY = "outreign:support-session";
export const SUPPORT_MARKER_KEY = "outreign:support-marker";

/**
 * localStorage key of this project's Supabase auth session.
 * The client derives `sb-<project-ref>-auth-token` and does not set its own.
 */
export function supabaseAuthStorageKey(): string {
  const fromClient = Reflect.get(supabase, "storageKey");
  if (typeof fromClient === "string" && fromClient.length > 0) return fromClient;
  const url = import.meta.env.VITE_SUPABASE_URL;
  if (typeof url !== "string" || url.length === 0) return "";
  try {
    return `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
  } catch {
    return "";
  }
}

export interface SupportSessionStash {
  grantId: string;
  customerId: string;
  customerLabel: string;
  expiresAt: string;
  sessionId: string;
  adminAccessToken: string;
  adminRefreshToken: string;
  adminReturnPath: string;
  startedAt: string;
}

/** No admin tokens. Safe to put in localStorage, where every tab can see it. */
export interface SupportMarker {
  grantId: string;
  customerId: string;
  customerLabel: string;
  expiresAt: string;
  sessionId: string;
  startedAt: string;
}

export interface SupportServerState {
  support: boolean;
  live: boolean;
  grantId?: string;
  customerId?: string;
  expiresAt?: string;
  customerLabel?: string;
  sessionId?: string;
}

export interface SupportView {
  kind: "banner" | "end" | "none";
  label: string;
  expiresAt: string;
  canRestoreAdmin: boolean;
  /** Replace the marker. Null leaves storage alone. Never carries admin tokens. */
  persistMarker: SupportMarker | null;
  /** Drop a marker that belongs to a different session, once we know that. */
  clearUnmatchedMarker: boolean;
}

let confirmedSupport = false;
let ending = false;

export function noteSupportSession(active: boolean): void {
  confirmedSupport = active;
}

export function toSupportMarker(stash: SupportSessionStash): SupportMarker {
  return {
    grantId: stash.grantId,
    customerId: stash.customerId,
    customerLabel: stash.customerLabel,
    expiresAt: stash.expiresAt,
    sessionId: stash.sessionId,
    startedAt: stash.startedAt,
  };
}

export function parseSupportMarker(raw: string | null): SupportMarker | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SupportMarker>;
    if (!parsed?.sessionId || !parsed.grantId || !parsed.customerId) return null;
    return {
      grantId: parsed.grantId,
      customerId: parsed.customerId,
      customerLabel: parsed.customerLabel || "this customer",
      expiresAt: parsed.expiresAt || "",
      sessionId: parsed.sessionId,
      startedAt: parsed.startedAt || "",
    };
  } catch {
    return null;
  }
}

export function readSupportMarker(): SupportMarker | null {
  try {
    return parseSupportMarker(localStorage.getItem(SUPPORT_MARKER_KEY));
  } catch {
    return null;
  }
}

export function writeSupportMarker(marker: SupportMarker): void {
  const stored = toSupportMarker({
    ...marker,
    adminAccessToken: "",
    adminRefreshToken: "",
    adminReturnPath: "",
  });
  localStorage.setItem(SUPPORT_MARKER_KEY, JSON.stringify(stored));
}

export function clearSupportMarker(): void {
  try {
    localStorage.removeItem(SUPPORT_MARKER_KEY);
  } catch {
    /* private mode */
  }
}

export function readSupportSession(): SupportSessionStash | null {
  try {
    const raw = sessionStorage.getItem(SUPPORT_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SupportSessionStash>;
    if (!parsed?.adminRefreshToken || !parsed.adminAccessToken || !parsed.grantId || !parsed.customerId || !parsed.sessionId) {
      return null;
    }
    return parsed as SupportSessionStash;
  } catch {
    return null;
  }
}

/**
 * True only when this access token is the support session we have recorded.
 * A leftover marker for a different session must not suppress analytics.
 */
export function isSupportSessionActive(accessToken?: string | null): boolean {
  if (confirmedSupport) return true;
  const sid = sessionIdFromAccessToken(accessToken ?? null);
  if (!sid) return false;
  return readSupportMarker()?.sessionId === sid || readSupportSession()?.sessionId === sid;
}

export function statusOfInvokeError(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const context = (error as { context?: { status?: number } }).context;
  return context && typeof context.status === "number" ? context.status : null;
}

/**
 * A 401 while we already know this tab is inside a support session means the
 * server deleted that GoTrue session (the grant ended). The same status for
 * an ordinary login is an expired token, which the normal auth path handles.
 */
export function serverFromInvokeFailure(status: number | null, localClaim: boolean): SupportServerState | null {
  if ((status === 401 || status === 403) && localClaim) return { support: true, live: false };
  return null;
}

function blank(clear: boolean): SupportView {
  return {
    kind: "none",
    label: "",
    expiresAt: "",
    canRestoreAdmin: false,
    persistMarker: null,
    clearUnmatchedMarker: clear,
  };
}

function banner(source: SupportMarker, canRestoreAdmin: boolean, persistMarker: SupportMarker | null): SupportView {
  return {
    kind: "banner",
    label: source.customerLabel || "this customer",
    expiresAt: source.expiresAt,
    canRestoreAdmin,
    persistMarker,
    clearUnmatchedMarker: false,
  };
}

/**
 * What this tab should do with the session it is holding.
 *
 * `server` null means the check has not answered. A marker or stash that
 * matches the current session still shows the banner — a lost admin-token
 * stash must not look like the customer's own login. A dead grant ends the
 * visit. An ordinary session stays ordinary.
 */
export function reconcileSupportSession(input: {
  marker: SupportMarker | null;
  stash: SupportSessionStash | null;
  currentSessionId: string | null;
  server: SupportServerState | null;
  sessionKnown: boolean;
}): SupportView {
  const { marker, stash, server } = input;
  const sid = input.currentSessionId;
  if (input.sessionKnown && !sid) return blank(!!marker);

  const remembered = marker ?? (stash ? toSupportMarker(stash) : null);
  const localMatch = !!sid && !!remembered && remembered.sessionId === sid;
  const canRestore = !!stash?.adminRefreshToken && !!sid && stash.sessionId === sid;

  if (server?.support && !server.live) {
    return {
      kind: "end",
      label: remembered?.customerLabel || "this customer",
      expiresAt: "",
      canRestoreAdmin: !!stash?.adminRefreshToken,
      persistMarker: null,
      clearUnmatchedMarker: false,
    };
  }

  if (server?.support && server.live) {
    const view: SupportMarker = {
      grantId: server.grantId || remembered?.grantId || "",
      customerId: server.customerId || remembered?.customerId || "",
      customerLabel: remembered?.customerLabel || server.customerLabel || "this customer",
      expiresAt: server.expiresAt || remembered?.expiresAt || "",
      sessionId: server.sessionId || sid || remembered?.sessionId || "",
      startedAt: remembered?.startedAt || "",
    };
    const persist = !marker || marker.sessionId !== view.sessionId ? view : null;
    const restore = !!stash?.adminRefreshToken && stash.sessionId === view.sessionId;
    return banner(view, restore, persist);
  }

  if (server && !server.support) {
    // The token we sent is not a support session. If the marker names that
    // same token, the record and the server disagree: end it rather than
    // keep using the account with no banner.
    if (localMatch) {
      return {
        kind: "end",
        label: remembered?.customerLabel || "this customer",
        expiresAt: "",
        canRestoreAdmin: canRestore,
        persistMarker: null,
        clearUnmatchedMarker: false,
      };
    }
    return blank(!!marker && !!sid && marker.sessionId !== sid);
  }

  if (localMatch && remembered) return banner(remembered, canRestore, null);
  return blank(false);
}

async function fetchSupportServerState(localClaim: boolean): Promise<SupportServerState | null> {
  const { data, error } = await supabase.functions.invoke("support-access-session", {
    body: { action: "status" },
  });
  if (data && typeof data === "object" && typeof (data as SupportServerState).support === "boolean") {
    return data as SupportServerState;
  }
  if (error) return serverFromInvokeFailure(statusOfInvokeError(error), localClaim);
  return null;
}

export async function inspectSupportSession(): Promise<SupportView> {
  const marker = readSupportMarker();
  const stash = readSupportSession();
  const { data: { session } } = await supabase.auth.getSession();
  const sid = sessionIdFromAccessToken(session?.access_token);
  if (!session) {
    return reconcileSupportSession({
      marker,
      stash,
      currentSessionId: null,
      server: null,
      sessionKnown: true,
    });
  }
  const localClaim = (!!marker && marker.sessionId === sid) || (!!stash && stash.sessionId === sid);
  const server = await fetchSupportServerState(localClaim);
  return reconcileSupportSession({
    marker,
    stash,
    currentSessionId: sid,
    server,
    sessionKnown: true,
  });
}

/** Signs this browser in as the customer behind a live support grant. */
export async function startSupportSession(opts: {
  grantId: string;
  customerLabel: string;
  returnPath?: string;
}): Promise<void> {
  const { data: { session: adminSession } } = await supabase.auth.getSession();
  if (!adminSession?.refresh_token || !adminSession.access_token) throw new Error("Not signed in");
  const adminSessionId = sessionIdFromAccessToken(adminSession.access_token);
  const existing = readSupportMarker();
  if (readSupportSession() || (existing && adminSessionId && existing.sessionId === adminSessionId)) {
    throw new Error("You're already inside a customer's account. Go back to admin first.");
  }
  if (existing) clearSupportMarker();

  const { data, error } = await supabase.functions.invoke("support-access-session", {
    body: { grantId: opts.grantId },
  });
  const payload = data as {
    accessToken?: string;
    refreshToken?: string;
    userId?: string;
    expiresAt?: string;
    sessionId?: string;
    error?: string;
  } | null;
  if (error || !payload?.accessToken || !payload.refreshToken || !payload.userId || !payload.sessionId) {
    throw new Error(payload?.error ?? error?.message ?? "Could not open this account");
  }

  const stash: SupportSessionStash = {
    grantId: opts.grantId,
    customerId: payload.userId,
    customerLabel: opts.customerLabel,
    expiresAt: payload.expiresAt ?? "",
    sessionId: payload.sessionId,
    adminAccessToken: adminSession.access_token,
    adminRefreshToken: adminSession.refresh_token,
    adminReturnPath: opts.returnPath ?? "/admin/users?tab=campaign-setup",
    startedAt: new Date().toISOString(),
  };
  // Stash and marker before the swap. The marker has no admin tokens, so a
  // new tab can show the banner without being able to become the admin.
  sessionStorage.setItem(SUPPORT_SESSION_KEY, JSON.stringify(stash));
  writeSupportMarker(toSupportMarker(stash));

  const { error: sessionError } = await supabase.auth.setSession({
    access_token: payload.accessToken,
    refresh_token: payload.refreshToken,
  });
  if (sessionError) {
    sessionStorage.removeItem(SUPPORT_SESSION_KEY);
    clearSupportMarker();
    await supabase.functions.invoke("support-access-session", {
      body: { action: "release", sessionId: payload.sessionId },
    });
    throw new Error(sessionError.message || "Could not open this account");
  }

  window.location.assign("/dashboard");
}

/** Leaves the customer's account. Restores the admin session when this tab has it. */
export async function endSupportSession(): Promise<void> {
  if (ending) return;
  ending = true;
  const stash = readSupportSession();
  noteSupportSession(false);
  let ended = false;
  for (let attempt = 0; attempt < 2 && !ended; attempt++) {
    const { data, error } = await supabase.functions.invoke("support-access-session", { body: { action: "end" } });
    const state = data as { ended?: boolean; support?: boolean; live?: boolean } | null;
    ended = !error && !!state && (state.ended === true || state.support === false || state.live === false);
  }
  try {
    sessionStorage.removeItem(SUPPORT_SESSION_KEY);
  } catch { /* private mode */ }
  clearSupportMarker();
  try {
    // This device only. The customer's own devices keep their sessions.
    await supabase.auth.signOut({ scope: "local" });
  } catch { /* setSession below replaces it when we have the admin tokens */ }

  if (stash?.adminRefreshToken && stash.adminAccessToken) {
    const { error } = await supabase.auth.setSession({
      access_token: stash.adminAccessToken,
      refresh_token: stash.adminRefreshToken,
    });
    window.location.assign(error ? "/auth" : stash.adminReturnPath);
    return;
  }
  window.location.assign("/auth");
}

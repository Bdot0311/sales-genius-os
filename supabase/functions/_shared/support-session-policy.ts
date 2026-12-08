/**
 * Rules for issuing a support sign-in. The edge function and the tests share
 * this so a grant that is revoked, completed or expired cannot be papered
 * over by a comment in the handler.
 */

export interface SupportGrant {
  revoked_at?: string | null;
  completed_at?: string | null;
  expires_at?: string | null;
}

export function grantIsLive(grant: SupportGrant | null | undefined, now = Date.now()): boolean {
  if (!grant?.expires_at) return false;
  if (grant.revoked_at || grant.completed_at) return false;
  const expires = Date.parse(grant.expires_at);
  return Number.isFinite(expires) && expires > now;
}

/**
 * Tokens leave the function only when every one of these is true. The sign-in
 * is logged first, the GoTrue session is bound to that row, and the grant is
 * still live at the moment of return.
 */
export function mayIssueSupportSession(step: {
  callerIsAdmin: boolean;
  grantLive: boolean;
  signInLogged: boolean;
  sessionBound: boolean;
  sessionUserMatchesGrant: boolean;
}): boolean {
  return step.callerIsAdmin
    && step.grantLive
    && step.signInLogged
    && step.sessionBound
    && step.sessionUserMatchesGrant;
}

function jwtPayload(token: string | null | undefined): Record<string, unknown> | null {
  if (!token) return null;
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const padded = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
    const parsed = JSON.parse(atob(padded)) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** `session_id` is a GoTrue access-token claim. It is not a secret. */
export function sessionIdFromAccessToken(token: string | null | undefined): string | null {
  const value = jwtPayload(token)?.session_id;
  return typeof value === "string" && value ? value : null;
}

export function subjectFromAccessToken(token: string | null | undefined): string | null {
  const value = jwtPayload(token)?.sub;
  return typeof value === "string" && value ? value : null;
}

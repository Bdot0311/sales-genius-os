import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  grantIsLive,
  mayIssueSupportSession,
  sessionIdFromAccessToken,
  subjectFromAccessToken,
} from "../../supabase/functions/_shared/support-session-policy.ts";
import {
  parseSupportMarker,
  reconcileSupportSession,
  serverFromInvokeFailure,
  toSupportMarker,
  type SupportMarker,
  type SupportSessionStash,
} from "./support-session";

const NOW = Date.parse("2026-09-04T12:00:00Z");
const LIVE = {
  revoked_at: null,
  completed_at: null,
  expires_at: "2026-09-18T00:00:00Z",
};

function token(payload: Record<string, unknown>): string {
  const body = btoa(JSON.stringify(payload)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `eyJhbGciOiJub25lIn0.${body}.sig`;
}

const MARKER: SupportMarker = {
  grantId: "grant-1",
  customerId: "customer-1",
  customerLabel: "Ada Lovelace",
  expiresAt: "2026-09-18T00:00:00Z",
  sessionId: "session-support",
  startedAt: "2026-09-04T12:00:00Z",
};

function stash(over: Partial<SupportSessionStash> = {}): SupportSessionStash {
  return {
    ...MARKER,
    adminAccessToken: "admin-access",
    adminRefreshToken: "admin-refresh-secret",
    adminReturnPath: "/admin/users?tab=campaign-setup",
    ...over,
  };
}

describe("a support sign-in is issued only while the grant can still own it", () => {
  const ready = {
    callerIsAdmin: true,
    grantLive: true,
    signInLogged: true,
    sessionBound: true,
    sessionUserMatchesGrant: true,
  };

  it("refuses a revoked, completed or expired grant", () => {
    expect(grantIsLive({ ...LIVE, revoked_at: "2026-09-04T11:00:00Z" }, NOW)).toBe(false);
    expect(grantIsLive({ ...LIVE, completed_at: "2026-09-04T11:00:00Z" }, NOW)).toBe(false);
    expect(grantIsLive({ ...LIVE, expires_at: "2026-09-03T00:00:00Z" }, NOW)).toBe(false);
    expect(mayIssueSupportSession({ ...ready, grantLive: false })).toBe(false);
  });

  it("refuses when the sign-in was not logged or the session was not bound", () => {
    expect(mayIssueSupportSession({ ...ready, signInLogged: false })).toBe(false);
    expect(mayIssueSupportSession({ ...ready, sessionBound: false })).toBe(false);
    expect(mayIssueSupportSession({ ...ready, sessionUserMatchesGrant: false })).toBe(false);
    expect(mayIssueSupportSession({ ...ready, callerIsAdmin: false })).toBe(false);
  });

  it("allows the token through only when every gate passed", () => {
    expect(grantIsLive(LIVE, NOW)).toBe(true);
    expect(mayIssueSupportSession(ready)).toBe(true);
  });

  it("reads the session id from the access token and ignores a token without one", () => {
    const access = token({ sub: "customer-1", session_id: "session-support" });
    expect(sessionIdFromAccessToken(access)).toBe("session-support");
    expect(subjectFromAccessToken(access)).toBe("customer-1");
    expect(sessionIdFromAccessToken(token({ sub: "customer-1" }))).toBeNull();
    expect(sessionIdFromAccessToken("not-a-jwt")).toBeNull();
  });

  it("returns the customer tokens only after the issue gate", () => {
    const fn = readFileSync("supabase/functions/support-access-session/index.ts", "utf8");
    const issue = fn.slice(fn.indexOf("async function handleIssue"));
    const gate = issue.indexOf("mayIssueSupportSession");
    const handedOut = issue.indexOf("accessToken,");
    expect(gate).toBeGreaterThan(0);
    expect(handedOut).toBeGreaterThan(gate);
    expect(issue.indexOf("attach_support_auth_session")).toBeLessThan(gate);
    expect(issue.indexOf("pin_new_auth_session")).toBeLessThan(issue.indexOf("attach_support_auth_session"));
  });
});

describe("the shared marker never carries the admin session", () => {
  it("drops the admin tokens when the marker is taken from the stash", () => {
    const marker = toSupportMarker(stash());
    expect(marker).toEqual(MARKER);
    expect(JSON.stringify(marker)).not.toContain("admin-refresh-secret");
    expect(JSON.stringify(marker)).not.toContain("admin-access");
  });

  it("ignores admin tokens planted in the stored marker", () => {
    const parsed = parseSupportMarker(JSON.stringify({
      ...MARKER,
      adminRefreshToken: "admin-refresh-secret",
      adminAccessToken: "admin-access",
    }));
    expect(parsed).toEqual(MARKER);
    expect(JSON.stringify(parsed)).not.toContain("admin-refresh-secret");
  });
});

describe("a lost admin-token stash cannot leave a silent customer session", () => {
  const base = {
    marker: MARKER,
    stash: null as SupportSessionStash | null,
    currentSessionId: MARKER.sessionId,
    server: null,
    sessionKnown: true,
  };

  it("shows the banner from the marker when the server has not answered yet", () => {
    const view = reconcileSupportSession(base);
    expect(view.kind).toBe("banner");
    expect(view.label).toBe("Ada Lovelace");
    expect(view.canRestoreAdmin).toBe(false);
  });

  it("shows the banner when the server says this session is a live support sign-in", () => {
    const view = reconcileSupportSession({
      ...base,
      marker: null,
      server: {
        support: true,
        live: true,
        grantId: MARKER.grantId,
        customerId: MARKER.customerId,
        expiresAt: MARKER.expiresAt,
        sessionId: MARKER.sessionId,
        customerLabel: "Ada Lovelace",
      },
    });
    expect(view.kind).toBe("banner");
    expect(view.persistMarker?.sessionId).toBe(MARKER.sessionId);
    expect(view.persistMarker && JSON.stringify(view.persistMarker)).not.toContain("admin");
    const again = reconcileSupportSession({
      ...base,
      marker: view.persistMarker,
      server: {
        support: true,
        live: true,
        grantId: MARKER.grantId,
        customerId: MARKER.customerId,
        expiresAt: "2026-09-18T00:00:00+00:00",
        sessionId: MARKER.sessionId,
        customerLabel: "ada@example.com",
      },
    });
    expect(again.kind).toBe("banner");
    expect(again.persistMarker).toBeNull();
  });

  it("ends the visit when the grant is no longer live", () => {
    const view = reconcileSupportSession({
      ...base,
      server: { support: true, live: false },
    });
    expect(view.kind).toBe("end");
  });

  it("ends the visit when the server deleted the session out from under the marker", () => {
    expect(serverFromInvokeFailure(401, true)).toEqual({ support: true, live: false });
    const view = reconcileSupportSession({
      ...base,
      server: serverFromInvokeFailure(401, true),
    });
    expect(view.kind).toBe("end");
  });

  it("does not sign an ordinary user out because a status check returned 401", () => {
    expect(serverFromInvokeFailure(401, false)).toBeNull();
    const view = reconcileSupportSession({
      marker: null,
      stash: null,
      currentSessionId: "their-own-session",
      server: null,
      sessionKnown: true,
    });
    expect(view.kind).toBe("none");
    expect(view.clearUnmatchedMarker).toBe(false);
  });

  it("keeps a network failure from turning a support visit into a normal login", () => {
    expect(serverFromInvokeFailure(null, true)).toBeNull();
    const view = reconcileSupportSession({ ...base, server: serverFromInvokeFailure(null, true) });
    expect(view.kind).toBe("banner");
  });

  it("can restore the admin only from the tab that still has the stash", () => {
    const withStash = reconcileSupportSession({ ...base, stash: stash() });
    expect(withStash.kind).toBe("banner");
    expect(withStash.canRestoreAdmin).toBe(true);
    const otherTab = reconcileSupportSession(base);
    expect(otherTab.canRestoreAdmin).toBe(false);
  });

  it("does not treat a different session as the support visit, and clears a stale marker once the server agrees", () => {
    const pending = reconcileSupportSession({
      ...base,
      currentSessionId: "admin-session",
      server: null,
    });
    expect(pending.kind).toBe("none");
    expect(pending.clearUnmatchedMarker).toBe(false);

    const confirmed = reconcileSupportSession({
      ...base,
      currentSessionId: "admin-session",
      server: { support: false, live: false },
    });
    expect(confirmed.kind).toBe("none");
    expect(confirmed.clearUnmatchedMarker).toBe(true);
  });

  it("clears a marker when nobody is signed in", () => {
    const view = reconcileSupportSession({
      ...base,
      currentSessionId: null,
      sessionKnown: true,
    });
    expect(view.kind).toBe("none");
    expect(view.clearUnmatchedMarker).toBe(true);
  });
});

describe("the migration the journal runs matches its mirror", () => {
  it("keeps the two copies of the revocation SQL in step", () => {
    const drizzle = readFileSync("drizzle/migrations/0121_support_session_revocation.sql", "utf8");
    const mirror = readFileSync("supabase/migrations/20261208153000_support_session_revocation.sql", "utf8");
    expect(drizzle.indexOf("ALTER TABLE")).toBeGreaterThan(0);
    expect(mirror.slice(mirror.indexOf("ALTER TABLE"))).toBe(drizzle.slice(drizzle.indexOf("ALTER TABLE")));
  });
});

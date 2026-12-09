import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GMAIL_THREAD_LOOKUP_TIMEOUT_MS } from "../../supabase/functions/_shared/gmail-reply";
import { sendingAccountHoldingThread } from "../../supabase/functions/_shared/thread-mailbox";

/**
 * A thenable stand-in for the two queries this probe makes. The integrations
 * list is awaited on the builder; sending_accounts uses maybeSingle.
 */
function mailboxDb(input: {
  rows: Array<{ id: string; config: Record<string, unknown> }> | null;
  error?: { message: string } | null;
  accounts?: Record<string, string>;
  updates?: Array<{ table: string; config?: Record<string, unknown> }>;
}) {
  const updates = input.updates ?? [];
  return {
    from(table: string) {
      const filters: Record<string, unknown> = {};
      let wrote = false;
      const builder: {
        select: () => typeof builder;
        eq: (column: string, value: unknown) => typeof builder;
        order: () => typeof builder;
        is: () => typeof builder;
        update: (payload: { config?: Record<string, unknown> }) => typeof builder;
        maybeSingle: () => Promise<{ data: { id: string } | null; error: null }>;
        then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => Promise<unknown>;
      } = {
        select() { return builder; },
        eq(column, value) {
          filters[column] = value;
          return builder;
        },
        order() { return builder; },
        is() { return builder; },
        update(payload) {
          wrote = true;
          updates.push({ table, config: payload.config });
          return builder;
        },
        maybeSingle() {
          const id = input.accounts?.[String(filters.integration_id ?? "")];
          return Promise.resolve({ data: id ? { id } : null, error: null });
        },
        then(resolve, reject) {
          const result = table === "integrations" && !wrote
            ? { data: input.rows, error: input.error ?? null }
            : { data: null, error: null };
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      return builder;
    },
  };
}

function hangUntilAbort(init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    const signal = init?.signal;
    if (!signal) return;
    const abort = () => reject(signal.reason ?? new Error("aborted"));
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
  });
}

const fresh = {
  accessToken: "live-token",
  expiresAt: Date.now() + 60 * 60 * 1000,
};

const expired = {
  accessToken: "old-token",
  refreshToken: "refresh-token",
  expiresAt: Date.now() - 60_000,
  clientId: "client",
  clientSecret: "secret",
};

describe("finding the mailbox that holds a Gmail thread", () => {
  it("uses the same timeout budget as the scheduled thread lookup", () => {
    const src = readFileSync("supabase/functions/_shared/thread-mailbox.ts", "utf8");
    expect(src).toContain("timeoutMs = GMAIL_THREAD_LOOKUP_TIMEOUT_MS");
    expect(src.match(/AbortSignal\.timeout\(timeoutMs\)/g)?.length).toBe(2);
    expect(GMAIL_THREAD_LOOKUP_TIMEOUT_MS).toBeGreaterThanOrEqual(10_000);
    expect(GMAIL_THREAD_LOOKUP_TIMEOUT_MS).toBeLessThanOrEqual(15_000);
  });

  it("returns null when the thread probe never answers", async () => {
    const db = mailboxDb({
      rows: [{ id: "int-1", config: fresh }],
      accounts: { "int-1": "acct-1" },
    });
    const fetchImpl = ((_url: string, init?: RequestInit) => hangUntilAbort(init)) as typeof fetch;
    const outcome = await Promise.race([
      sendingAccountHoldingThread(db, "user-1", "thread-1", fetchImpl, 30)
        .then((value) => ({ value, hung: false as const })),
      new Promise<{ value: null; hung: true }>((resolve) => setTimeout(() => resolve({ value: null, hung: true }), 500)),
    ]);
    expect(outcome.hung).toBe(false);
    expect(outcome.value).toBeNull();
  });

  it("moves on when one mailbox's probe never answers", async () => {
    let calls = 0;
    const fetchImpl = ((url: string, init?: RequestInit) => {
      calls += 1;
      if (String(url).includes("gmail.googleapis.com") && calls === 1) return hangUntilAbort(init);
      return Promise.resolve(new Response("ok", { status: 200 }));
    }) as typeof fetch;
    const db = mailboxDb({
      rows: [
        { id: "int-1", config: fresh },
        { id: "int-2", config: { ...fresh, accessToken: "second-token" } },
      ],
      accounts: { "int-1": "acct-1", "int-2": "acct-2" },
    });
    const found = await sendingAccountHoldingThread(db, "user-1", "thread-1", fetchImpl, 30);
    expect(found).toBe("acct-2");
    expect(calls).toBe(2);
  });

  it("moves on when a token refresh never answers", async () => {
    let calls = 0;
    const fetchImpl = ((url: string, init?: RequestInit) => {
      calls += 1;
      if (String(url).includes("oauth2.googleapis.com")) return hangUntilAbort(init);
      return Promise.resolve(new Response("ok", { status: 200 }));
    }) as typeof fetch;
    const db = mailboxDb({
      rows: [
        { id: "int-1", config: expired },
        { id: "int-2", config: fresh },
      ],
      accounts: { "int-2": "acct-2" },
    });
    const found = await sendingAccountHoldingThread(db, "user-1", "thread-1", fetchImpl, 30);
    expect(found).toBe("acct-2");
  });

  it("does not store NaN when the refresh body has no expires_in", async () => {
    const updates: Array<{ table: string; config?: Record<string, unknown> }> = [];
    const fetchImpl = (async (url: string) => {
      if (String(url).includes("oauth2.googleapis.com")) {
        return new Response(JSON.stringify({ access_token: "fresh-token" }), { status: 200 });
      }
      return new Response("ok", { status: 200 });
    }) as typeof fetch;
    const db = mailboxDb({
      rows: [{ id: "int-1", config: expired }],
      accounts: { "int-1": "acct-1" },
      updates,
    });
    const found = await sendingAccountHoldingThread(db, "user-1", "thread-1", fetchImpl, 1_000);
    expect(found).toBe("acct-1");
    const saved = updates.find((row) => row.table === "integrations")?.config;
    expect(saved?.accessToken).toBe("fresh-token");
    expect(saved?.expiresAt).toBe(expired.expiresAt);
    expect(Number.isFinite(saved?.expiresAt)).toBe(true);
  });

  it("stores a finite expiry when the refresh names one", async () => {
    const updates: Array<{ table: string; config?: Record<string, unknown> }> = [];
    const before = Date.now();
    const fetchImpl = (async (url: string) => {
      if (String(url).includes("oauth2.googleapis.com")) {
        return new Response(JSON.stringify({ access_token: "fresh-token", expires_in: 3600 }), { status: 200 });
      }
      return new Response("ok", { status: 200 });
    }) as typeof fetch;
    const db = mailboxDb({
      rows: [{ id: "int-1", config: expired }],
      accounts: { "int-1": "acct-1" },
      updates,
    });
    await sendingAccountHoldingThread(db, "user-1", "thread-1", fetchImpl, 1_000);
    const expiresAt = updates.find((row) => row.table === "integrations")?.config?.expiresAt;
    expect(typeof expiresAt).toBe("number");
    expect(expiresAt).toBeGreaterThan(before + 3_000_000);
  });

  it("returns null when the integrations read fails, and does not call Gmail", async () => {
    let called = false;
    const fetchImpl = (async () => {
      called = true;
      return new Response("ok", { status: 200 });
    }) as typeof fetch;
    const db = mailboxDb({
      rows: null,
      error: { message: "connection reset" },
    });
    const found = await sendingAccountHoldingThread(db, "user-1", "thread-1", fetchImpl, 1_000);
    expect(found).toBeNull();
    expect(called).toBe(false);
  });
});

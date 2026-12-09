// Run: deno test supabase/functions/_tests/thread-mailbox.test.ts
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { sendingAccountHoldingThread } from "../_shared/thread-mailbox.ts";

function mailboxDb(
  rows: Array<{ id: string; config: Record<string, unknown> }> | null,
  accounts: Record<string, string>,
  updates: Array<{ config?: Record<string, unknown> }> = [],
) {
  return {
    from(table: string) {
      const filters: Record<string, unknown> = {};
      let wrote = false;
      const builder = {
        select() { return builder; },
        eq(column: string, value: unknown) {
          filters[column] = value;
          return builder;
        },
        order() { return builder; },
        is() { return builder; },
        update(payload: { config?: Record<string, unknown> }) {
          wrote = true;
          if (table === "integrations") updates.push({ config: payload.config });
          return builder;
        },
        maybeSingle() {
          const id = accounts[String(filters.integration_id ?? "")];
          return Promise.resolve({ data: id ? { id } : null, error: null });
        },
        then(resolve: (value: unknown) => unknown) {
          const result = table === "integrations" && !wrote
            ? { data: rows, error: null }
            : { data: null, error: null };
          return Promise.resolve(result).then(resolve);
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

const fresh = { accessToken: "live-token", expiresAt: Date.now() + 3_600_000 };

Deno.test("a thread probe that never answers returns null", async () => {
  const db = mailboxDb([{ id: "int-1", config: fresh }], { "int-1": "acct-1" });
  const fetchImpl = ((_url: string, init?: RequestInit) => hangUntilAbort(init)) as typeof fetch;
  const found = await sendingAccountHoldingThread(db, "user-1", "thread-1", fetchImpl, 30);
  assertEquals(found, null);
});

Deno.test("a stuck mailbox is skipped and the next one is used", async () => {
  let calls = 0;
  const fetchImpl = ((url: string, init?: RequestInit) => {
    calls += 1;
    if (calls === 1) return hangUntilAbort(init);
    return Promise.resolve(new Response("ok", { status: 200 }));
  }) as typeof fetch;
  const db = mailboxDb(
    [
      { id: "int-1", config: fresh },
      { id: "int-2", config: { accessToken: "second", expiresAt: Date.now() + 3_600_000 } },
    ],
    { "int-2": "acct-2" },
  );
  const found = await sendingAccountHoldingThread(db, "user-1", "thread-1", fetchImpl, 30);
  assertEquals(found, "acct-2");
  assert(calls >= 2);
});

Deno.test("a refresh without expires_in does not store NaN", async () => {
  const updates: Array<{ config?: Record<string, unknown> }> = [];
  const expiredAt = Date.now() - 60_000;
  const fetchImpl = (async (url: string) => {
    if (String(url).includes("oauth2.googleapis.com")) {
      return new Response(JSON.stringify({ access_token: "fresh-token" }), { status: 200 });
    }
    return new Response("ok", { status: 200 });
  }) as typeof fetch;
  const db = mailboxDb([{
    id: "int-1",
    config: {
      accessToken: "old",
      refreshToken: "refresh",
      expiresAt: expiredAt,
      clientId: "client",
      clientSecret: "secret",
    },
  }], { "int-1": "acct-1" }, updates);
  const found = await sendingAccountHoldingThread(db, "user-1", "thread-1", fetchImpl, 1_000);
  assertEquals(found, "acct-1");
  assertEquals(updates[0]?.config?.expiresAt, expiredAt);
  assert(Number.isFinite(updates[0]?.config?.expiresAt));
});

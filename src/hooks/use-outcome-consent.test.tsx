// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readConsent, saveConsent, useOutcomeConsent } from "./use-outcome-consent";

const auth = vi.hoisted(() => ({ getSession: vi.fn(), onAuthStateChange: vi.fn(), invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getSession: auth.getSession, onAuthStateChange: auth.onAuthStateChange },
  functions: { invoke: auth.invoke },
} }));
const session = (id: string) => ({ user: { id }, access_token: `test-token-${id}` });

beforeEach(() => {
  vi.clearAllMocks();
  auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
  auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
  auth.invoke.mockResolvedValue({ data: { consent: true, decided_at: null }, error: null });
});

describe("consent session lifecycle", () => {
  it("does not invoke reads or writes after sign-out", async () => {
    await expect(readConsent("owner-a")).rejects.toThrow("Please sign in again");
    await expect(saveConsent({ consent: false, source: "settings" })).rejects.toThrow("Please sign in again");
    expect(auth.invoke).not.toHaveBeenCalled();
  });

  it("refuses a read queued for a different account", async () => {
    auth.getSession.mockResolvedValue({ data: { session: session("owner-b") }, error: null });
    await expect(readConsent("owner-a")).rejects.toThrow("Please sign in again");
    expect(auth.invoke).not.toHaveBeenCalled();
  });

  it("uses the current user's explicit bearer for reads and saves", async () => {
    auth.getSession.mockResolvedValue({ data: { session: session("owner-a") }, error: null });
    expect(await readConsent("owner-a")).toEqual({ consent: true, decidedAt: null });
    expect(await saveConsent({ consent: false, source: "settings" })).toEqual({
      userId: "owner-a", state: { consent: true, decidedAt: null },
    });
    expect(auth.invoke).toHaveBeenNthCalledWith(1, "outcome-consent", {
      body: { action: "read" }, headers: { Authorization: "Bearer test-token-owner-a" },
    });
    expect(auth.invoke).toHaveBeenNthCalledWith(2, "outcome-consent", {
      body: { action: "set", consent: false, source: "settings" }, headers: { Authorization: "Bearer test-token-owner-a" },
    });
  });

  it("waits for auth hydration and partitions cached answers by account", async () => {
    let change: (event: string, value: ReturnType<typeof session> | null) => void = () => {};
    auth.onAuthStateChange.mockImplementation((callback) => {
      change = callback;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const container = document.createElement("div");
    const root = createRoot(container);
    function Probe() { useOutcomeConsent(); return null; }
    try {
      await act(async () => { root.render(<QueryClientProvider client={client}><Probe /></QueryClientProvider>); });
      expect(auth.invoke).not.toHaveBeenCalled();
      auth.getSession.mockResolvedValue({ data: { session: session("owner-a") }, error: null });
      await act(async () => { change("SIGNED_IN", session("owner-a")); });
      await vi.waitFor(() => expect(client.getQueryData(["outcome-consent", "owner-a"])).toEqual({ consent: true, decidedAt: null }));
      auth.getSession.mockResolvedValue({ data: { session: session("owner-b") }, error: null });
      auth.invoke.mockResolvedValue({ data: { consent: false, decided_at: null }, error: null });
      await act(async () => { change("SIGNED_IN", session("owner-b")); });
      await vi.waitFor(() => expect(client.getQueryData(["outcome-consent", "owner-b"])).toEqual({ consent: false, decidedAt: null }));
      expect(client.getQueryData(["outcome-consent", "owner-a"])).toEqual({ consent: true, decidedAt: null });
      const calls = auth.invoke.mock.calls.length;
      await act(async () => { change("SIGNED_OUT", null); });
      await client.refetchQueries({ type: "active" });
      expect(auth.invoke).toHaveBeenCalledTimes(calls);
    } finally {
      await act(async () => { root.unmount(); });
      client.clear();
    }
  });
});
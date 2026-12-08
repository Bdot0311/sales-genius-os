/** @vitest-environment jsdom */
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupportView } from "@/lib/support-session";

const inspect = vi.hoisted(() => vi.fn());
const endSession = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("@/lib/posthog", () => ({ isPostHogEnabled: false, posthog: { reset: () => {} } }));
vi.mock("@/lib/heycatch", () => ({ analytics: { resetIdentity: () => {} } }));
vi.mock("@/lib/support-session", async () => {
  const actual = await vi.importActual<typeof import("@/lib/support-session")>("@/lib/support-session");
  return {
    ...actual,
    inspectSupportSession: () => inspect(),
    endSupportSession: () => endSession(),
    noteSupportSession: () => {},
    writeSupportMarker: () => {},
    clearSupportMarker: () => {},
  };
});

import { SupportSessionBanner } from "./SupportSessionBanner";
import { SUPPORT_MARKER_KEY, supabaseAuthStorageKey } from "@/lib/support-session";

const NONE: SupportView = {
  kind: "none",
  label: "",
  expiresAt: "",
  canRestoreAdmin: false,
  persistMarker: null,
  clearUnmatchedMarker: false,
};

const ENDED: SupportView = { ...NONE, kind: "end" };

function storage(key: string | null) {
  window.dispatchEvent(new StorageEvent("storage", { key }));
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function mount() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(SupportSessionBanner));
  });
  await settle();
  return {
    async unmount() {
      await act(async () => { root.unmount(); });
      host.remove();
    },
  };
}

describe("the support banner does not ask about unrelated storage", () => {
  afterEach(() => {
    inspect.mockReset();
    endSession.mockReset();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("ignores storage keys that are not the marker, the auth session, or a clear", async () => {
    inspect.mockResolvedValue(NONE);
    const view = await mount();
    expect(inspect).toHaveBeenCalledTimes(1);

    await act(async () => {
      storage("ph_phc_posthog");
      storage(`${supabaseAuthStorageKey()}-code-verifier`);
      storage("sb-some-other-project-auth-token");
    });
    await settle();
    expect(inspect).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it("checks when the marker, the Supabase auth session, or all of storage changes", async () => {
    const url = import.meta.env.VITE_SUPABASE_URL as string;
    expect(supabaseAuthStorageKey()).toBe(`sb-${new URL(url).hostname.split(".")[0]}-auth-token`);
    inspect.mockResolvedValue(NONE);
    const view = await mount();
    expect(inspect).toHaveBeenCalledTimes(1);

    await act(async () => { storage(SUPPORT_MARKER_KEY); });
    await settle();
    expect(inspect).toHaveBeenCalledTimes(2);

    await act(async () => { storage(supabaseAuthStorageKey()); });
    await settle();
    expect(inspect).toHaveBeenCalledTimes(3);

    await act(async () => { storage(null); });
    await settle();
    expect(inspect).toHaveBeenCalledTimes(4);
    await view.unmount();
  });

  it("collapses overlapping triggers into one status call and one end", async () => {
    localStorage.setItem(SUPPORT_MARKER_KEY, JSON.stringify({
      grantId: "grant-1",
      customerId: "customer-1",
      customerLabel: "Ada Lovelace",
      expiresAt: "2026-09-18T00:00:00Z",
      sessionId: "session-support",
      startedAt: "2026-09-04T12:00:00Z",
    }));
    let release!: (view: SupportView) => void;
    const gate = new Promise<SupportView>((resolve) => { release = resolve; });
    inspect.mockImplementation(() => gate);
    const view = await mount();

    await act(async () => {
      storage(SUPPORT_MARKER_KEY);
      storage(supabaseAuthStorageKey());
      storage(null);
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(inspect).toHaveBeenCalledTimes(1);
    expect(endSession).not.toHaveBeenCalled();

    await act(async () => { release(ENDED); });
    await settle();
    expect(inspect).toHaveBeenCalledTimes(1);
    expect(endSession).toHaveBeenCalledTimes(1);

    inspect.mockResolvedValue(NONE);
    await act(async () => { storage(SUPPORT_MARKER_KEY); });
    await settle();
    expect(inspect).toHaveBeenCalledTimes(2);
    expect(endSession).toHaveBeenCalledTimes(1);
    await view.unmount();
  });
});

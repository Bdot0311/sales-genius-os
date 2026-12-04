/** @vitest-environment jsdom */
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CookieConsentBanner } from "./CookieConsentBanner";
import { readChoice } from "@/lib/consent";
import { COOKIE_CHOICE_KEY } from "@/lib/cookie-consent";

type Sdk = { consent?: () => void; disable?: () => void };

function installSdk(sdk: Sdk | null) {
  const root = window as Window & { OutReign?: Sdk };
  if (sdk) root.OutReign = sdk;
  else delete root.OutReign;
}

async function renderAt(path: string) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(
      MemoryRouter,
      { initialEntries: [path], future: { v7_startTransition: true, v7_relativeSplatPath: true } },
      createElement(CookieConsentBanner),
    ));
  });
  return {
    host,
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      host.remove();
    },
  };
}

function buttonNamed(host: HTMLElement, name: string) {
  return Array.from(host.querySelectorAll("button")).find((button) => button.textContent === name);
}

async function flush() {
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

describe("cookie consent banner", () => {
  beforeEach(() => {
    // No location answer means the visitor is treated as being in a consent region.
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
  });
  afterEach(() => {
    localStorage.clear();
    installSdk(null);
    vi.unstubAllGlobals();
  });

  it("Reject all denies analytics and advertising and turns the visitor collector off", async () => {
    let disabled = false;
    installSdk({ disable() { disabled = true; } });
    const view = await renderAt("/");
    await flush();
    await act(async () => { buttonNamed(view.host, "Reject all")!.click(); });
    expect(JSON.parse(localStorage.getItem("cookie_consent_analytics")!).choice).toBe("denied");
    expect(JSON.parse(localStorage.getItem("cookie_consent_advertising")!).choice).toBe("denied");
    expect(localStorage.getItem("outreigh_off")).toBe("1");
    expect(disabled).toBe(true);
    expect(buttonNamed(view.host, "Reject all")).toBeUndefined();
    await view.unmount();
  });

  it("Accept all grants both purposes and consents the visitor collector", async () => {
    let consented = false;
    installSdk({ consent() { consented = true; } });
    const view = await renderAt("/");
    await flush();
    await act(async () => { buttonNamed(view.host, "Accept all")!.click(); });
    expect(JSON.parse(localStorage.getItem("cookie_consent_analytics")!).choice).toBe("granted");
    expect(JSON.parse(localStorage.getItem("cookie_consent_advertising")!).choice).toBe("granted");
    expect(localStorage.getItem("outreigh_consent")).toBe("1");
    expect(consented).toBe(true);
    await view.unmount();
  });

  it("never shows on signed-in app pages", async () => {
    const view = await renderAt("/dashboard");
    await flush();
    expect(buttonNamed(view.host, "Accept all")).toBeUndefined();
    await view.unmount();
  });
  it("does not re-grant analytics from the legacy key once a per-purpose answer has gone stale", async () => {
    // Every earlier grant also wrote the legacy single-answer key. A stored
    // answer from before consent versioning is stale and must be asked again,
    // not silently replaced by the legacy "accept".
    localStorage.setItem(COOKIE_CHOICE_KEY, "accept");
    localStorage.setItem("cookie_consent_analytics", JSON.stringify({ choice: "granted", at: Date.now() }));
    const view = await renderAt("/");
    await flush();
    expect(readChoice("analytics")).toBeNull();
    await view.unmount();
  });

  it("still carries a legacy answer over for a browser that never stored a per-purpose one", async () => {
    localStorage.setItem(COOKIE_CHOICE_KEY, "decline");
    const view = await renderAt("/");
    await flush();
    expect(readChoice("analytics")).toBe("denied");
    await view.unmount();
  });
});

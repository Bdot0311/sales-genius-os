import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { APP_ROUTES, isKnownPath, isSpaFallback } from "../../workers/not-found-status/worker.js";

/**
 * The host answers unknown paths with the homepage and a 200. The Cloudflare
 * worker in workers/not-found-status turns those into 404s, and it decides
 * what is unknown from a copy of the router's paths. A route added to App.tsx
 * and not to the worker would answer 404 at the edge, so the two must match.
 */
const app = readFileSync("src/App.tsx", "utf8");
const routerPaths = [...app.matchAll(/<Route\s[^>]*?path="([^"]+)"/g)]
  .map((m) => m[1])
  .filter((path) => path !== "*");

describe("the edge 404 worker", () => {
  it("knows every route the app has, and none it does not", () => {
    expect(routerPaths.length).toBeGreaterThan(50);
    expect([...APP_ROUTES].sort()).toEqual([...new Set(routerPaths)].sort());
  });

  it("lets the app's own routes through", () => {
    for (const path of [
      "/",
      "/index.html",
      "/pricing",
      "/Pricing",
      "/pricing/",
      "/dashboard",
      "/dashboard/sequences/123",
      "/dashboard/agent/chat/abc",
      "/admin",
      "/admin/users/42",
      "/blog/any-post",
      "/help/article/getting-started",
      "/client-portal/token123",
      "/customers",
    ]) {
      expect(isKnownPath(path), path).toBe(true);
    }
  });

  it("treats addresses with no route as unknown", () => {
    for (const path of [
      "/this-page-cannot-exist",
      "/pricing/extra",
      "/dashboard/nope",
      "/blog/a/b",
      "/l/li",
      "/wp-admin",
    ]) {
      expect(isKnownPath(path), path).toBe(false);
    }
  });

  it("recognises the homepage fallback by its canonical, and nothing else", () => {
    const home = readFileSync("index.html", "utf8");
    expect(isSpaFallback(home)).toBe(true);
    expect(isSpaFallback('<link rel="canonical" href="https://outreign.io/pricing" />')).toBe(false);
    expect(isSpaFallback("google-site-verification: google6613130809a7e884.html")).toBe(false);
  });
});

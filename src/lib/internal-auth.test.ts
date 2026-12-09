import { createHash, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const AUTH = readFileSync("supabase/functions/_shared/internal-auth.ts", "utf8");
const AGENT_RUN = readFileSync("supabase/functions/agent-run/index.ts", "utf8");
const INBOX = readFileSync("supabase/functions/inbox-sync/index.ts", "utf8");

/**
 * The function lives in the edge module, which vitest cannot import (it pulls
 * Deno and an npm: specifier). Load that source and run it, so a rewrite of
 * the compare is what this executes.
 */
function loadSecretsEqual(): (provided: string, expected: string) => boolean {
  const start = AUTH.indexOf("export function secretsEqual");
  const end = AUTH.indexOf("export const corsHeaders");
  const js = AUTH.slice(start, end)
    .replace("export function secretsEqual", "function secretsEqual")
    .replace(/: string/g, "")
    .replace(/: boolean/g, "");
  return new Function(
    "createHash",
    "timingSafeEqual",
    `${js}\nreturn secretsEqual;`,
  )(createHash, timingSafeEqual);
}

const secretsEqual = loadSecretsEqual();

describe("internal secrets compare in constant time", () => {
  it("hashes both sides and does not walk them with ===", () => {
    const fn = AUTH.slice(AUTH.indexOf("export function secretsEqual"), AUTH.indexOf("export const corsHeaders"));
    expect(fn).toContain("timingSafeEqual");
    expect(fn).toContain("createHash");
    expect(fn).not.toContain("===");
  });

  it("matches only the same non-empty secret", () => {
    expect(secretsEqual("service-role-key", "service-role-key")).toBe(true);
    expect(secretsEqual("service-role-key", "service-role-kez")).toBe(false);
    expect(secretsEqual("service-role-key", "service-role-key-extra")).toBe(false);
    expect(secretsEqual("short", "a-much-longer-secret")).toBe(false);
    expect(secretsEqual("", "service-role-key")).toBe(false);
    expect(secretsEqual("service-role-key", "")).toBe(false);
    expect(secretsEqual("", "")).toBe(false);
  });

  it("is what the internal callers use", () => {
    expect(AUTH).toContain("secretsEqual(token, serviceKey)");
    expect(AUTH).toContain("secretsEqual(token, internalSecret)");
    expect(AUTH).not.toMatch(/token === serviceKey|token === internalSecret/);
    expect(AGENT_RUN).toContain("secretsEqual(bearerToken, serviceKey)");
    expect(AGENT_RUN).toContain("secretsEqual(bearerToken, internalSecret)");
    expect(AGENT_RUN).not.toMatch(/bearerToken === serviceKey|bearerToken === internalSecret/);
    expect(INBOX).toContain("secretsEqual(bearer, serviceKey)");
    expect(INBOX).toContain("secretsEqual(bearer, internalSecret)");
    expect(INBOX).not.toMatch(/bearer === serviceKey|bearer === internalSecret/);
  });
});

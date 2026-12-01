import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { friendlyError } from "@/components/agent/AgentSkillsTab";

/**
 * The Skills tab showed "Failed to send a request to the Edge Function".
 *
 * That is supabase-js's wording for any fetch that never produced a response.
 * It happened because agent-skills is new and edge functions ship on a Lovable
 * publish rather than on a merge: with the site deployed and the function not,
 * the CORS preflight got a 404 carrying no CORS headers, so the browser
 * blocked the request before there was a status to read. Measured, not
 * guessed: the endpoint answered 404 NOT_FOUND while bulk-runs and agent-chat
 * answered 401 on the same host.
 */
describe("what the Skills tab says when it cannot reach the function", () => {
  it("replaces the fetch-level wording with something a user can act on", () => {
    for (const raw of [
      "Failed to send a request to the Edge Function",
      "Failed to fetch",
      "NetworkError when attempting to fetch resource.",
    ]) {
      const out = friendlyError(raw);
      expect(out, raw).not.toContain("Edge Function");
      expect(out, raw).toMatch(/still deploying|not reachable yet/i);
    }
  });

  it("passes a real server message straight through", () => {
    // A 4xx from the function carries a sentence worth reading, and the cap
    // message in particular tells the user exactly what to do.
    const capped = "Your plan allows 3 custom skills. Delete one or upgrade to write another.";
    expect(friendlyError(capped)).toBe(capped);
    expect(friendlyError("/our-icp is a premade skill. Pick another name.")).toContain("premade");
  });

  it("never renders undefined at the user", () => {
    expect(friendlyError(undefined)).toBe("Unknown error");
  });

  it("offers a retry rather than only a toast", () => {
    // A toast is gone in four seconds and the tab was left blank behind it.
    const src = readFileSync("src/components/agent/AgentSkillsTab.tsx", "utf8");
    expect(src).toContain("Try again");
    expect(src).toContain("loadError");
  });
});

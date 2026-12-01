import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { friendlyError } from "@/components/agent/AgentSkillsTab";

const SRC = readFileSync("src/components/agent/AgentSkillsTab.tsx", "utf8");

/**
 * The Skills tab showed "Failed to send a request to the Edge Function", and
 * then showed it twice: once as a toast over the content and once as the
 * content.
 *
 * That string is supabase-js's wording for any fetch that never produced a
 * response. It happened because agent-skills is new and edge functions ship on
 * a Lovable publish rather than on a merge: with the site deployed and the
 * function not, the CORS preflight got a 404 carrying no CORS headers, so the
 * browser blocked the request before there was a status to read. Measured, not
 * guessed: the endpoint answered 404 on both OPTIONS and POST while agent-chat
 * answered 401 on the same gateway.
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
      expect(out, raw).toMatch(/not live in this workspace yet/i);
      expect(out, raw).toMatch(/deploying/i);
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
    expect(SRC).toContain("Try again");
    expect(SRC).toContain("loadError");
  });
});

/**
 * Two regressions this file now holds shut, both from the same screenshot: a
 * phone showing one failure as a red toast across the top AND as the body of
 * the tab, with nothing else on screen.
 */
describe("how the Skills tab behaves while the function is down", () => {
  it("reports a failed load in one place, not as a toast as well", () => {
    // The toast call sites that remain are save and delete: actions the user
    // just took, where a toast is the only feedback. The load path sets
    // loadError and renders it in place.
    const loadBody = SRC.slice(SRC.indexOf("const load = useCallback"), SRC.indexOf("useEffect(() =>"));
    expect(loadBody).toContain("setLoadError");
    expect(loadBody, "a failed load must not also raise a toast").not.toContain("toast(");
  });

  it("renders the premade names from the bundle, never from the response", () => {
    // These ten names are a constant that is already in the browser. Reading
    // them over the network made a backend that had not shipped yet take the
    // whole tab down with it.
    expect(SRC).toContain("PREMADE_SKILL_SLUGS.map");
    expect(SRC, "the premade list must not come from the function response").not.toContain("data?.premade");
    expect(SRC).not.toContain("data.premade");
  });

  it("keeps the rest of the tab rendered when the load fails", () => {
    // The old version returned early on loadError, replacing every section
    // with the error. The error now lives inside the "Your skills" section.
    expect(SRC, "no early return that replaces the whole tab").not.toMatch(/if \(loadError[^)]*\) \{\s*return \(/);
    expect(SRC).toContain("How skills work");
  });

  it("does not offer a form that cannot save", () => {
    expect(SRC).toContain("Boolean(loadError)");
  });
});

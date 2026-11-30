import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { crashReference, crashScreenCopy, crashShowsRawMessage, revealCrashDetail } from "./render-error";

const APP = readFileSync("src/App.tsx", "utf8");
const NOW = new Date("2026-11-30T18:27:00.000Z");
const SECRET = "column user_roles.role violates policy service_role key sk_live_abc";

describe("a crashed page does not show the exception to a customer", () => {
  it("gives a normal user a reference and withholds the message", () => {
    const error = new TypeError(SECRET);
    const copy = crashScreenCopy({ error, dev: false, admin: false, now: NOW });
    expect(copy.body).toBe("This page hit an unexpected problem. Try loading it again.");
    expect(copy.reference).toBe("TypeError-20261130T182700Z");
    expect(copy.rawMessage).toBeNull();
    expect(JSON.stringify(copy)).not.toContain("service_role");
    expect(JSON.stringify(copy)).not.toContain("sk_live_abc");
  });

  it("keeps the raw message for an admin and for a dev build", () => {
    const error = new TypeError(SECRET);
    expect(crashScreenCopy({ error, dev: false, admin: true, now: NOW }).rawMessage).toBe(SECRET);
    expect(crashScreenCopy({ error, dev: true, admin: false, now: NOW }).rawMessage).toBe(SECRET);
    expect(crashShowsRawMessage({ dev: false, admin: false })).toBe(false);
  });

  it("does not let an error name carry the message into the reference", () => {
    const error = new Error(SECRET);
    error.name = `Boom ${SECRET}`;
    expect(crashReference(error, NOW)).toBe("Error-20261130T182700Z");
    expect(crashReference("not an error", NOW)).toBe("Error-20261130T182700Z");
  });

  it("treats a failed admin lookup as not an admin", async () => {
    await expect(revealCrashDetail({ dev: false, lookupAdmin: async () => { throw new Error(SECRET); } })).resolves.toBe(false);
    await expect(revealCrashDetail({ dev: false, lookupAdmin: async () => false })).resolves.toBe(false);
    await expect(revealCrashDetail({ dev: false, lookupAdmin: async () => true })).resolves.toBe(true);
    await expect(revealCrashDetail({ dev: true, lookupAdmin: async () => { throw new Error("unused"); } })).resolves.toBe(true);
  });

  it("the boundary logs the raw error and only paints it when reveal is on", () => {
    expect(APP).toContain("crashScreenCopy");
    expect(APP).toContain("console.error(`App render error ${reference}:`, error, errorInfo)");
    expect(APP).toContain("revealDetail && copy.rawMessage");
    expect(APP).not.toContain("{this.state.message}");
  });
});

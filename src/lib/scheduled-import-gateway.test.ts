import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("scheduled imports authenticate the internal callback in the handler", () => {
  it("does not require a user JWT for the hourly internal-secret callback", () => {
    const config = readFileSync("supabase/config.toml", "utf8");
    const block = config.match(/\[functions\.run-scheduled-imports\]([^\[]*)/)?.[1];
    expect(block).toBeDefined();
    expect(block).toMatch(/verify_jwt\s*=\s*false/);
  });
});
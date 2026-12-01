import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  MAX_SKILLS_PER_MESSAGE,
  MAX_SKILL_BODY_CHARS,
  PREMADE_SKILL_SLUGS,
} from "./premade-skills";
import { MAX_INVOKED, PREMADE_SLUGS } from "../../supabase/functions/_shared/agent-skills.ts";

/**
 * The public page quotes these numbers, and AI engines read the page and
 * repeat what it says. A stale count is a wrong fact the engines then carry.
 */
describe("the frontend copy of the skill registry", () => {
  it("lists exactly the premade skills", () => {
    expect([...PREMADE_SKILL_SLUGS].sort()).toEqual([...PREMADE_SLUGS].sort());
  });

  it("agrees on how many skills one message may invoke", () => {
    expect(MAX_SKILLS_PER_MESSAGE).toBe(MAX_INVOKED);
  });

  it("agrees with the body ceiling the database enforces", () => {
    const sql = readFileSync("supabase/migrations/20261201070000_agent_skills.sql", "utf8");
    expect(sql).toContain(`char_length(body) BETWEEN 1 AND ${MAX_SKILL_BODY_CHARS}`);
  });

  it("does not pull the skill bodies into the frontend", () => {
    // The bodies are ~100KB of instruction text compiled for the edge
    // functions. Importing that module into a page put the whole B2B
    // copywriting framework into the marketing chunk.
    const page = readFileSync("src/pages/AgentSkills.tsx", "utf8");
    expect(page).not.toContain("_shared/agent-skills");
    expect(page).not.toContain("skills.generated");
    expect(page).toContain("@/lib/premade-skills");
  });
});

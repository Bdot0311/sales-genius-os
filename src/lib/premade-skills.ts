/**
 * The premade skill names, for the public page and any picker.
 *
 * Names only, deliberately. The bodies live in
 * supabase/functions/_shared/skills.generated.ts, which is over a hundred
 * kilobytes of instruction text compiled for the edge functions, and
 * importing that module into the page put a whole skill body into the
 * marketing chunk: AgentSkills-*.js carried the "B2B Boosted" copywriting
 * framework, shipped to every visitor of a page that only lists names.
 *
 * So the page reads this instead, and src/lib/premade-skills.test.ts fails if
 * it ever disagrees with the real registry. A marketing page that quotes a
 * count has to be right, because AI engines read these pages and repeat what
 * they say.
 */
export const PREMADE_SKILL_SLUGS = [
  "anti-ai-slop-writing",
  "b2b-cold-email-copywriting",
  "cold-email-4-sequence",
  "cold-email-strategist",
  "cold-email-templates-34",
  "email-writing-frameworks",
  "frontal-messaging-templates",
  "objection-replies",
  "outreach-messaging",
  "six-email-sequence",
] as const;

/** Mirrors MAX_INVOKED in _shared/agent-skills.ts; held by the same test. */
export const MAX_SKILLS_PER_MESSAGE = 5;

/** Mirrors the body ceiling the agent_skills CHECK constraint enforces. */
export const MAX_SKILL_BODY_CHARS = 20000;

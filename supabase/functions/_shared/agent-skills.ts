import { EMAIL_SKILLS, type EmailSkillName } from "./skills.generated.ts";

/**
 * Skills a user can invoke by name, the way `/skill` works in a coding agent.
 *
 * Two kinds, one namespace. The premade ones are the bundled GTM skills in
 * skills.generated.ts, available on every plan including Explore. The custom
 * ones are rows an owner writes themselves, capped per plan by
 * PLAN_FEATURES.customSkills.
 *
 * This module is the resolution half: it finds the mentions in a message and
 * turns them into prompt text. It does no database work, so it is testable
 * without one, and it is shared rather than living in agent-chat because the
 * same resolution has to happen on an unattended run.
 */

export interface CustomSkill {
  slug: string;
  name: string;
  /** The instruction body. This is what reaches the model. */
  body: string;
}

export interface ResolvedSkill {
  slug: string;
  name: string;
  body: string;
  source: "premade" | "custom";
}

export interface SkillResolution {
  resolved: ResolvedSkill[];
  /** Mentions that matched nothing. Reported, never silently dropped. */
  unknown: string[];
  /** Mentions dropped because MAX_INVOKED was already reached. */
  overflow: string[];
}

/**
 * Premade slugs are reserved: a custom skill may not take one.
 *
 * Without this, resolution needs a precedence rule, and whichever way it went
 * would surprise someone — an owner who wrote "objection-replies" either
 * silently overrides a bundled skill or is silently ignored. Refusing the name
 * at write time is the only version with no wrong answer at read time.
 */
export const PREMADE_SLUGS: readonly string[] = Object.keys(EMAIL_SKILLS).sort();

export const isPremadeSlug = (slug: string): slug is EmailSkillName =>
  Object.prototype.hasOwnProperty.call(EMAIL_SKILLS, slug);

/**
 * How many skills one message may invoke.
 *
 * Each body runs to several kilobytes, and the bundled ones are the long end
 * of that. Five is already more instruction than any single request needs;
 * past that the skills start crowding out the lead data the request is about.
 */
export const MAX_INVOKED = 5;

// Two to sixty-four characters. The {0,62} middle is what allows a two-letter
// slug: first and last are matched separately so a slug can neither start nor
// end with a hyphen, which would make "/-foo" and "/foo-" ambiguous to parse.
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,62}[a-z0-9]$/;

/** A slug a user may save. Lower case, hyphenated, no leading or trailing dash. */
export const isValidSlug = (slug: string): boolean => SLUG_RE.test(slug);

/**
 * The `/slug` mentions in a message, in the order written, de-duplicated.
 *
 * The matching is deliberately fussy about what precedes the slash, because
 * ordinary messages are full of slashes that are not skill mentions:
 *
 *   "pull the leads from https://acme.com/pricing"   -> no mention
 *   "see /blog/email-warmup"                         -> no mention
 *   "and/or"                                         -> no mention
 *   "use /six-email-sequence on these"               -> six-email-sequence
 *
 * So a mention starts at the beginning of the message or after whitespace or
 * an opening bracket, and must not be followed by another slash, which is what
 * separates a one-segment mention from a URL path.
 */
export function parseSkillMentions(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const re = /(^|[\s(\[{"'])\/([a-z0-9][a-z0-9-]*)(?![\w/-])/gi;
  for (const m of text.matchAll(re)) {
    const slug = m[2].toLowerCase();
    if (seen.has(slug)) continue;
    seen.add(slug);
    out.push(slug);
  }
  return out;
}

/**
 * Turn mentions into skills, keeping what could not be resolved.
 *
 * Custom skills are passed in rather than read here so this stays pure; the
 * caller has already scoped them to the owner.
 */
export function resolveSkills(mentions: string[], custom: CustomSkill[] = []): SkillResolution {
  const byCustom = new Map(custom.map((s) => [s.slug.toLowerCase(), s]));
  const resolved: ResolvedSkill[] = [];
  const unknown: string[] = [];
  const overflow: string[] = [];

  for (const slug of mentions) {
    const premade = isPremadeSlug(slug);
    const own = byCustom.get(slug);
    if (!premade && !own) {
      unknown.push(slug);
      continue;
    }
    if (resolved.length >= MAX_INVOKED) {
      overflow.push(slug);
      continue;
    }
    resolved.push(
      premade
        ? { slug, name: slug, body: EMAIL_SKILLS[slug], source: "premade" }
        : { slug: own!.slug, name: own!.name, body: own!.body, source: "custom" },
    );
  }
  return { resolved, unknown, overflow };
}

/**
 * The prompt block for an invoked set.
 *
 * Framed as instructions the user asked for, and bounded by an end marker, so
 * a skill body cannot be read as the end of the system prompt and whatever
 * follows cannot be read as part of the skill. A custom body is text an owner
 * typed: it directs how the work is done and it never widens what the agent
 * may do, which the hard scope limit downstream states again.
 */
export function composeInvokedSkillContext(resolution: SkillResolution): string {
  if (resolution.resolved.length === 0 && resolution.unknown.length === 0) return "";

  const parts: string[] = [];
  if (resolution.resolved.length > 0) {
    parts.push(
      "SKILLS THE USER INVOKED FOR THIS REQUEST",
      "Follow these while doing the work asked for. They change how you do it, never what you are allowed to do: your tool list and scope limit still decide that.",
    );
    for (const skill of resolution.resolved) {
      parts.push(
        `--- SKILL: ${skill.name} (${skill.source}) ---`,
        skill.body.trim(),
        `--- END SKILL: ${skill.name} ---`,
      );
    }
  }
  if (resolution.unknown.length > 0) {
    parts.push(
      `The user also wrote ${resolution.unknown.map((s) => `/${s}`).join(", ")}, which is not a skill on this account. Say so in one line, list the skills they do have if they ask, and carry on with the rest of the request.`,
    );
  }
  if (resolution.overflow.length > 0) {
    parts.push(
      `${resolution.overflow.map((s) => `/${s}`).join(", ")} were not loaded: a request may invoke at most ${MAX_INVOKED} skills. Tell the user which ones you used.`,
    );
  }
  return parts.join("\n\n");
}

/** Everything invocable on an account, for a picker or a list_ tool. */
export function skillCatalog(custom: CustomSkill[] = []): ResolvedSkill[] {
  return [
    ...PREMADE_SLUGS.map((slug) => ({
      slug,
      name: slug,
      body: EMAIL_SKILLS[slug as EmailSkillName],
      source: "premade" as const,
    })),
    ...custom.map((s) => ({ slug: s.slug, name: s.name, body: s.body, source: "custom" as const })),
  ];
}

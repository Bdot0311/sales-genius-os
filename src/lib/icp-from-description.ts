import { normalizeCompanySizeBucket } from "./lead-filters";

/**
 * Turning a sentence into a saved ICP.
 *
 * The ICP editor is twelve multi-selects and a dozen option lists. That is a
 * fine way to adjust an ICP and a poor way to state one, and it fails hardest
 * for anyone whose market does not look like the vocabulary -- a user
 * targeting creators has no "industry" or "headcount" to pick, so the honest
 * move is to leave the filters empty, and an empty ICP searches for nothing
 * in particular.
 *
 * The parsing already exists: parse-lead-query reads a sentence into filters
 * and snaps the values to what the pipeline understands, and the lead search
 * box has used it for a while. This maps that same result onto the fields the
 * saved profile stores, so the sentence becomes a starting point the user can
 * correct rather than a form they must fill from nothing.
 *
 * One thing this does NOT do is let the sentence stand in for the filters.
 * fetch-external-leads reads eight columns from icp_profiles -- industries,
 * company_size_min, company_size_max, seniority_levels, departments,
 * target_titles, geographies, tech_stack -- and `notes` is not one of them.
 * A description saved to notes alone reaches scoring and copy and never
 * reaches the provider. So the description is kept AND the filters are
 * filled; keeping only the prose would look like it worked and quietly
 * search for nothing.
 */

/** What parse-lead-query returns. Every field optional: it omits what it could not read. */
export interface ParsedDescription {
  jobTitles?: string[];
  seniorities?: string[];
  industries?: string[];
  companySizes?: string[];
  locations?: string[];
  keywords?: string[];
  excludeTitles?: string[];
  excludeIndustries?: string[];
  excludeKeywords?: string[];
}

/** The subset of an ICP profile a description can fill. */
export interface IcpDraft {
  target_titles?: string[];
  seniority_levels?: string[];
  industries?: string[];
  company_size_min?: number;
  company_size_max?: number;
  geographies?: string[];
  intent_keywords?: string[];
  exclude_titles?: string[];
  exclude_industries?: string[];
  exclude_keywords?: string[];
  notes?: string;
}

const clean = (values: string[] | undefined): string[] | undefined => {
  if (!Array.isArray(values)) return undefined;
  const out = [...new Set(values.map((v) => String(v ?? "").trim()).filter(Boolean))];
  return out.length ? out : undefined;
};

/**
 * Snap a value to the editor's own option list when it is the same thing
 * said differently, and keep it verbatim when it is not.
 *
 * The lists are what the multi-selects render, so a value outside them shows
 * as nothing selected even though it was read correctly. Matching is
 * case- and punctuation-insensitive because "c-level" and "C-Level" are the
 * same choice. A value with no match is kept rather than dropped: the user
 * asked for it, and losing it silently is worse than showing a value the
 * dropdown does not highlight.
 */
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export function snapToOptions(values: string[] | undefined, options: string[]): string[] | undefined {
  const list = clean(values);
  if (!list) return undefined;
  const byKey = new Map(options.map((o) => [key(o), o]));
  return list.map((v) => byKey.get(key(v)) ?? v);
}

/**
 * The headcount span a set of size buckets covers.
 *
 * Buckets are strings because that is what the search filters use ("11-50",
 * "1000+"), while a saved profile stores two numbers. Several buckets become
 * the span that covers them all rather than the first one: someone who says
 * "startups and mid-market" means both, and taking only "11-50" would quietly
 * exclude half of what they asked for.
 *
 * An open-ended top bucket leaves max undefined, which the editor renders as
 * its own ceiling. Inventing a number here would put a limit in the profile
 * that the user never said.
 */
export function headcountRange(buckets: string[] | undefined): { min?: number; max?: number } {
  const list = clean(buckets);
  if (!list) return {};
  let min: number | undefined;
  let max: number | undefined;
  let openEnded = false;

  for (const raw of list) {
    const bucket = normalizeCompanySizeBucket(raw);
    if (!bucket) continue;
    const plus = bucket.match(/^(\d+)\+$/);
    if (plus) {
      const low = Number(plus[1]);
      min = min === undefined ? low : Math.min(min, low);
      openEnded = true;
      continue;
    }
    const range = bucket.match(/^(\d+)-(\d+)$/);
    if (!range) continue;
    const low = Number(range[1]);
    const high = Number(range[2]);
    min = min === undefined ? low : Math.min(min, low);
    max = max === undefined ? high : Math.max(max, high);
  }

  if (openEnded) return min === undefined ? {} : { min };
  return min === undefined ? {} : { min, max };
}

export interface SnapOptions {
  industries?: string[];
  seniorities?: string[];
  geographies?: string[];
}

/** The draft a description produces, ready to show before anything is saved. */
export function icpFromDescription(
  parsed: ParsedDescription,
  description: string,
  options: SnapOptions = {},
): IcpDraft {
  const { min, max } = headcountRange(parsed.companySizes);
  const draft: IcpDraft = {
    target_titles: clean(parsed.jobTitles),
    seniority_levels: snapToOptions(parsed.seniorities, options.seniorities ?? []),
    industries: snapToOptions(parsed.industries, options.industries ?? []),
    geographies: snapToOptions(parsed.locations, options.geographies ?? []),
    intent_keywords: clean(parsed.keywords),
    exclude_titles: clean(parsed.excludeTitles),
    exclude_industries: clean(parsed.excludeIndustries),
    exclude_keywords: clean(parsed.excludeKeywords),
  };
  if (min !== undefined) draft.company_size_min = min;
  if (max !== undefined) draft.company_size_max = max;

  // Kept because scoring and the email writer read it, and because a user who
  // wrote a sentence should be able to see it again. It is not a substitute
  // for the filters above -- see the note at the top of this file.
  const note = description.trim();
  if (note) draft.notes = note;

  for (const k of Object.keys(draft) as (keyof IcpDraft)[]) {
    if (draft[k] === undefined) delete draft[k];
  }
  return draft;
}

/** Did the sentence yield anything to search on? */
export function draftIsEmpty(draft: IcpDraft): boolean {
  // notes alone is empty for this purpose: it never reaches the provider.
  return !Object.keys(draft).some((k) => k !== "notes");
}

/** What was read, for the "here is what I understood" preview. */
export function summariseDraft(draft: IcpDraft): { label: string; values: string }[] {
  const rows: { label: string; values: string }[] = [];
  const add = (label: string, values?: string[]) => {
    if (values?.length) rows.push({ label, values: values.join(", ") });
  };
  add("Titles", draft.target_titles);
  add("Seniority", draft.seniority_levels);
  add("Industries", draft.industries);
  add("Locations", draft.geographies);
  add("Keywords", draft.intent_keywords);
  if (draft.company_size_min !== undefined || draft.company_size_max !== undefined) {
    const low = draft.company_size_min ?? 1;
    rows.push({
      label: "Headcount",
      values: draft.company_size_max === undefined ? `${low}+` : `${low}–${draft.company_size_max}`,
    });
  }
  add("Exclude titles", draft.exclude_titles);
  add("Exclude industries", draft.exclude_industries);
  add("Exclude keywords", draft.exclude_keywords);
  return rows;
}

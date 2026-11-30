/**
 * The database refuses an activation with SQLSTATE P0401 and a message of
 * `ACTIVE_SEQUENCE_LIMIT limit=<n>`. The page already explains the same
 * refusal before the request; this is the sentence for when the request
 * gets there first.
 */
export const ACTIVE_SEQUENCE_LIMIT_CODE = "P0401";
export const ACTIVE_SEQUENCE_LIMIT_MARK = "ACTIVE_SEQUENCE_LIMIT";

/**
 * PostgreSQL undefined_column. The browser bundle and the database are
 * published separately, so a column a new bundle filters on can be absent
 * for as long as it takes to publish the migration stream. Callers that can
 * still answer without the column use this to tell that case apart from a
 * real failure, rather than refusing the whole action.
 */
export const UNDEFINED_COLUMN = "42703";

export function activeSequenceLimitCopy(limit: number): string {
  return `Your plan allows ${limit} active sequence${limit === 1 ? "" : "s"}. Pause one or upgrade to add more.`;
}

export function activeSequenceLimitFromError(error: {
  message?: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
} | null | undefined): string | null {
  if (!error) return null;
  const text = [error.message, error.details, error.hint].filter((part) => part).join(" ");
  if (error.code !== ACTIVE_SEQUENCE_LIMIT_CODE && !text.includes(ACTIVE_SEQUENCE_LIMIT_MARK)) {
    return null;
  }
  const match = text.match(/limit=(-?\d+)/);
  if (!match) return "Active sequence limit reached. Pause one or upgrade to add more.";
  return activeSequenceLimitCopy(Number(match[1]));
}

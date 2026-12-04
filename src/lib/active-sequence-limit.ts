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

/**
 * Active-sequence slots in use. One AI build writes a sequence per prospect
 * and those rows share a build_id; the build is one campaign and takes one
 * slot. A row without a build_id is a slot of its own. Matches the count
 * the database's enforce_active_sequence_limit makes.
 */
export function activeSlotsUsed(rows: ReadonlyArray<{ id: string; build_id?: string | null }>): number {
  return new Set(rows.map((row) => row.build_id || row.id)).size;
}

/**
 * Whether turning this sequence on needs a free slot. It does not when it
 * belongs to a build that another active sequence already holds a slot for.
 */
export function activationNeedsSlot(
  sequence: { id: string; build_id?: string | null },
  active: ReadonlyArray<{ id: string; build_id?: string | null }>,
): boolean {
  if (!sequence.build_id) return true;
  return !active.some((row) => row.id !== sequence.id && row.build_id === sequence.build_id);
}

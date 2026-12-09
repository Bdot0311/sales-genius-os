/**
 * Saving the answer analyze-reply drafted onto the lead's one draft.
 *
 * email_drafts_user_lead_key is a partial unique index on (user_id, lead_id)
 * WHERE lead_id IS NOT NULL. Two analyze-reply calls for the same lead can
 * both see no row and insert. The second insert fails with 23505, and dropping
 * that error drops the drafted answer. The conflict means the other call's
 * row is committed, so this reads it back and updates it.
 *
 * The caller scopes every query by user_id. This function only decides which
 * of those queries to run.
 */

export interface DraftRowRef {
  id: string;
}

export interface DraftQueryError {
  code?: string;
  message?: string;
}

export interface DraftQueryResult {
  data: DraftRowRef | null;
  error: DraftQueryError | null;
}

export interface ReplyDraftStore {
  findLeadDraft: () => Promise<DraftQueryResult>;
  updateLeadDraft: (id: string) => Promise<DraftQueryResult>;
  insertLeadDraft: () => Promise<DraftQueryResult>;
}

export function isDraftUniqueViolation(error: DraftQueryError | null | undefined): boolean {
  return error?.code === "23505";
}

export async function saveReplyDraft(store: ReplyDraftStore): Promise<DraftQueryResult> {
  const found = await store.findLeadDraft();
  if (found.error) return { data: null, error: found.error };
  if (found.data?.id) return store.updateLeadDraft(found.data.id);

  const inserted = await store.insertLeadDraft();
  if (!isDraftUniqueViolation(inserted.error)) return inserted;

  const raced = await store.findLeadDraft();
  if (raced.error) return { data: null, error: raced.error };
  if (!raced.data?.id) {
    return {
      data: null,
      error: inserted.error ?? { code: "23505", message: "unique violation with no draft row to update" },
    };
  }
  return store.updateLeadDraft(raced.data.id);
}

-- A double click on Send queued two channel_actions and the lead got the
-- same WhatsApp or LinkedIn message twice.
--
-- Looking up an existing row and then inserting loses the race where both
-- requests read "nothing queued" before either insert lands. These two
-- unique indexes make the second insert fail, and channel-send returns the
-- row that won.
--
-- The in-flight statuses are the window. now() is not immutable, so it
-- cannot appear in an index predicate. Once the first action is sent,
-- failed, cancelled or skipped, the same text can be queued again. Sequence
-- rows are not included: a step is already unique per enrollment, and a
-- sequence may hold many actions for one lead.
--
-- The body is hashed so a 4000-character message still fits in a btree index.
-- Existing in-flight duplicates are cancelled first, keeping the one furthest
-- along, so creating the index cannot fail Publish.

WITH ranked AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY user_id, lead_id, kind, md5(coalesce(body_text, ''))
           ORDER BY CASE status
                      WHEN 'sending' THEN 0
                      WHEN 'claimed' THEN 1
                      ELSE 2
                    END,
                    created_at DESC,
                    id DESC
         ) AS n
    FROM public.channel_actions
   WHERE status IN ('queued', 'claimed', 'sending')
     AND source IN ('manual', 'inbox_reply')
)
UPDATE public.channel_actions a
   SET status = 'cancelled',
       completed_at = now(),
       error_message = 'Cancelled as a duplicate of a send already queued'
  FROM ranked r
 WHERE a.id = r.id
   AND r.n > 1;

ALTER TABLE public.channel_actions
  ADD COLUMN IF NOT EXISTS idempotency_key text;

COMMENT ON COLUMN public.channel_actions.idempotency_key IS
  'Optional client retry key. Unique per user when set, and matched in any status so a retry after the send returns the original action.';

CREATE UNIQUE INDEX IF NOT EXISTS channel_actions_idempotency_key
  ON public.channel_actions (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS channel_actions_manual_inflight_key
  ON public.channel_actions (user_id, lead_id, kind, md5(coalesce(body_text, '')))
  WHERE status IN ('queued', 'claimed', 'sending')
    AND source IN ('manual', 'inbox_reply');

INSERT INTO public.schema_contract (table_name, column_name, note) VALUES
  ('channel_actions', 'idempotency_key',
   'Optional client retry key. In-flight manual and inbox sends of the same body are unique as well.')
ON CONFLICT (table_name, column_name) DO NOTHING;

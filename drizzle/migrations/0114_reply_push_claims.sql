-- One row per reply that has been announced on someone's phone.
--
-- Mirrored to supabase/migrations/20261205000000_reply_push_claims.sql.
--
-- Several sweeps read the same mailbox: the five-minute clock, an agent run,
-- the Inbox page's own sync. Each decides a reply is new by what was stored
-- when it started, so two that overlap both announced the same reply, and a
-- sweep that died after notifying but before storing announced it again on
-- the next pass. inbox-sync now inserts a row here with ON CONFLICT DO
-- NOTHING before notifying, and only the sweep whose insert lands sends the
-- push. The edge function writes with the service role; people may read
-- their own rows and nothing else.

CREATE TABLE IF NOT EXISTS public.reply_push_claims (
  user_id uuid NOT NULL,
  gmail_message_id text NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, gmail_message_id)
);

REVOKE ALL ON public.reply_push_claims FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.reply_push_claims TO authenticated;
GRANT ALL ON public.reply_push_claims TO service_role;
ALTER TABLE public.reply_push_claims ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reply_push_claims_select_own ON public.reply_push_claims;
CREATE POLICY reply_push_claims_select_own ON public.reply_push_claims
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

ALTER TABLE public.reply_analysis ADD COLUMN IF NOT EXISTS agent_claimed_at timestamptz;

CREATE TABLE IF NOT EXISTS public.agent_reply_cutoff (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  shipped_at timestamptz NOT NULL
);
INSERT INTO public.agent_reply_cutoff (id, shipped_at) VALUES (1, now()) ON CONFLICT (id) DO NOTHING;
REVOKE ALL ON TABLE public.agent_reply_cutoff FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.agent_reply_cutoff TO authenticated;
GRANT ALL ON TABLE public.agent_reply_cutoff TO service_role;
ALTER TABLE public.agent_reply_cutoff ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "agent_reply_cutoff_read" ON public.agent_reply_cutoff;
CREATE POLICY "agent_reply_cutoff_read" ON public.agent_reply_cutoff FOR SELECT TO authenticated USING (true);

INSERT INTO public.schema_contract (table_name, column_name, note)
SELECT v.t, v.c, v.n FROM (VALUES
  ('agent_reply_cutoff','shipped_at','Replies recorded before this instant are not auto-answered'),
  ('reply_analysis','agent_claimed_at','Lease for claim_reply_for_agent')
) v(t,c,n)
WHERE NOT EXISTS (SELECT 1 FROM public.schema_contract s WHERE s.table_name=v.t AND s.column_name=v.c);

CREATE OR REPLACE FUNCTION public.claim_reply_for_agent(
  p_id uuid,
  p_user_id uuid,
  p_received_at timestamptz
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_shipped timestamptz;
  v_gmail_message_id text;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'claim_reply_for_agent is internal';
  END IF;
  IF p_id IS NULL OR p_user_id IS NULL OR p_received_at IS NULL THEN
    RETURN false;
  END IF;
  IF p_received_at < now() - interval '72 hours' THEN
    RETURN false;
  END IF;

  SELECT shipped_at INTO v_shipped FROM public.agent_reply_cutoff WHERE id = 1;
  IF v_shipped IS NULL THEN
    RETURN false;
  END IF;

  SELECT detected_signals->>'gmail_message_id' INTO v_gmail_message_id
    FROM public.reply_analysis WHERE id = p_id AND user_id = p_user_id;

  IF v_gmail_message_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || v_gmail_message_id, 0));
  END IF;

  UPDATE public.reply_analysis
     SET agent_claimed_at = now()
   WHERE id = p_id
     AND user_id = p_user_id
     AND coalesce(processed_by_agent, false) = false
     AND (agent_claimed_at IS NULL OR agent_claimed_at < now() - interval '15 minutes')
     AND coalesce(analyzed_at, created_at) >= v_shipped
     AND NOT EXISTS (
       SELECT 1 FROM public.reply_analysis other
        WHERE other.user_id = p_user_id
          AND other.id <> p_id
          AND other.detected_signals->>'gmail_message_id' IS NOT NULL
          AND other.detected_signals->>'gmail_message_id' = reply_analysis.detected_signals->>'gmail_message_id'
          AND (coalesce(other.processed_by_agent, false) = true
               OR (other.agent_claimed_at IS NOT NULL AND other.agent_claimed_at >= now() - interval '15 minutes'))
     )
  RETURNING id INTO v_id;

  RETURN v_id IS NOT NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_reply_for_agent(uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_reply_for_agent(uuid, uuid, timestamptz) TO service_role;
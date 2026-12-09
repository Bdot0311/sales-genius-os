-- Automatic follow-ups for cold threads.
--
-- A first touch sent from Outreach Studio (or the API/MCP, or bulk send) had
-- no follow-up unless the user built a sequence by hand: the "Auto-queue
-- follow-up" switch only saved one draft. Each account now gets one hidden
-- "Auto follow-ups" sequence. A first touch enrolls its lead at step 1 (the
-- touch already sent); the sequence dispatcher then queues step 2 on day 3 and
-- step 3 on day 7, written fresh at send time by the same generation and gates
-- every sequence uses. A reply or bounce stops it (process-sequence-step), and
-- it holds while the account has an open critical deliverability alert.

ALTER TABLE public.email_sequences ADD COLUMN IF NOT EXISTS auto_followup boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS email_sequences_one_auto_followup_per_user
  ON public.email_sequences (user_id) WHERE auto_followup;

-- Only the server may mark a sequence as the account's auto follow-up one.
CREATE OR REPLACE FUNCTION public.guard_auto_followup_flag()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user NOT IN ('service_role','postgres','supabase_admin') THEN
    IF TG_OP = 'INSERT' THEN NEW.auto_followup := false;
    ELSE NEW.auto_followup := OLD.auto_followup; END IF;
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS a_guard_auto_followup_flag ON public.email_sequences;
CREATE TRIGGER a_guard_auto_followup_flag BEFORE INSERT OR UPDATE ON public.email_sequences
  FOR EACH ROW EXECUTE FUNCTION public.guard_auto_followup_flag();

-- The Gmail thread a queued follow-up answers. process-scheduled-emails sends
-- into it (threadId + In-Reply-To/References) instead of starting a new email.
ALTER TABLE public.sent_emails ADD COLUMN IF NOT EXISTS reply_to_gmail_thread_id text;

CREATE OR REPLACE FUNCTION public.ensure_auto_followup_sequence(p_user_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  SELECT id INTO v_id FROM public.email_sequences WHERE user_id = p_user_id AND auto_followup;
  IF v_id IS NULL THEN
    INSERT INTO public.email_sequences (user_id, name, description, status, is_agent_followup, auto_followup)
    VALUES (p_user_id, 'Auto follow-ups',
            'Follows up in the same thread on day 3 and day 7 when a first touch gets no reply. Stops on a reply or bounce.',
            'active', true, true)
    ON CONFLICT DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      SELECT id INTO v_id FROM public.email_sequences WHERE user_id = p_user_id AND auto_followup;
    END IF;
  END IF;
  -- Step 1 stands for the first touch already sent and never runs. delay_days
  -- on a step is the wait before the next one: step 2 goes on day 3 (set by
  -- the enrollment), step 3 four days after that, on day 7.
  INSERT INTO public.sequence_steps (sequence_id, user_id, step_number, delay_days, subject_template, body_template, step_type, trigger_condition, is_active)
  VALUES
    (v_id, p_user_id, 1, 0, '(first touch)', '(sent from Outreach)', 'initial', 'on_enroll', false),
    (v_id, p_user_id, 2, 4, 'Re: {{subject}}', '(written at send time)', 'follow_up', 'on_delay', true),
    (v_id, p_user_id, 3, 0, 'Re: {{subject}}', '(written at send time)', 'follow_up', 'on_delay', true)
  ON CONFLICT (sequence_id, step_number) DO NOTHING;
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.enroll_auto_followup(p_user_id uuid, p_lead_id uuid, p_sent_at timestamptz DEFAULT now())
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_seq uuid; v_id uuid;
BEGIN
  IF p_user_id IS NULL OR p_lead_id IS NULL THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.leads WHERE id = p_lead_id AND user_id = p_user_id) THEN RETURN NULL; END IF;
  -- A lead already in a running sequence gets that sequence's follow-ups.
  IF EXISTS (SELECT 1 FROM public.sequence_enrollments WHERE lead_id = p_lead_id AND user_id = p_user_id AND status = 'active') THEN
    RETURN NULL;
  END IF;
  v_seq := public.ensure_auto_followup_sequence(p_user_id);
  INSERT INTO public.sequence_enrollments (sequence_id, lead_id, user_id, current_step, engagement_state, status, next_action_at)
  VALUES (v_seq, p_lead_id, p_user_id, 1, 'contacted', 'active', GREATEST(coalesce(p_sent_at, now()) + interval '3 days', now()))
  ON CONFLICT (sequence_id, lead_id) DO NOTHING
  RETURNING id INTO v_id;
  RETURN v_id;
END; $$;

REVOKE ALL ON FUNCTION public.ensure_auto_followup_sequence(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enroll_auto_followup(uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_auto_followup_sequence(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.enroll_auto_followup(uuid, uuid, timestamptz) TO service_role;

-- Cold first touches from the last 14 days get follow-ups too: those sent
-- from OutReign, and outreach the owner logged from Gmail (gmail_manual).
-- Mail captured automatically from Gmail (gmail_auto_capture) is left alone.
DO $backfill$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT DISTINCT ON (s.user_id, s.lead_id) s.user_id, s.lead_id, s.sent_at
      FROM public.sent_emails s
      JOIN public.leads l ON l.id = s.lead_id AND l.user_id = s.user_id
     WHERE (s.sent_by IS NULL OR s.sent_by = 'gmail_manual')
       AND s.sequence_id IS NULL
       AND s.status = 'sent'
       AND s.sent_at > now() - interval '14 days'
       AND s.replied_at IS NULL
       AND coalesce(l.engagement_state, '') <> 'replied'
       AND NOT EXISTS (
         SELECT 1 FROM public.sent_emails o
          WHERE o.user_id = s.user_id AND o.lead_id = s.lead_id
            AND (o.replied_at IS NOT NULL OR o.status = 'bounced'))
     ORDER BY s.user_id, s.lead_id, s.sent_at DESC
  LOOP
    PERFORM public.enroll_auto_followup(r.user_id, r.lead_id, r.sent_at);
  END LOOP;
END $backfill$;

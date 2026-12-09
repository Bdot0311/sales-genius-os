-- Always-on agents, part one: events.
--
-- Agents only ever ran on a schedule (enqueue_due_agent_missions), so a reply,
-- a bounce or a deliverability problem waited for the next daily run, or for
-- someone to open the app. Now each of those writes an agent event the moment
-- its row is inserted, and dispatch-agent-events hands it to the agent whose
-- job it is within a minute or two:
--
--   reply_received       -> the reply agent answers it (approval mode: drafted
--                           for approval; autopilot: sent), via agent-run's
--                           reply phase, with its usual grounding and checks
--   bounce               -> that lead's follow-ups stop and the lead is marked.
--                           smtp_code rides along: a hard label with a 4xx
--                           (or no code) is not proof the address is bad.
--   deliverability_alert -> a critical mailbox problem pauses that mailbox
--
-- The triggers never block the insert that fires them, and the unique key
-- makes a replayed insert a no-op.

CREATE TABLE IF NOT EXISTS public.agent_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('reply_received', 'bounce', 'deliverability_alert')),
  ref_id uuid NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'done', 'skipped', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  not_before timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  processed_at timestamptz,
  agent_config_id uuid,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agent_events_kind_ref_key UNIQUE (kind, ref_id)
);

CREATE INDEX IF NOT EXISTS agent_events_due_idx ON public.agent_events (not_before) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS agent_events_user_idx ON public.agent_events (user_id, created_at DESC);

ALTER TABLE public.agent_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users read own agent events" ON public.agent_events;
CREATE POLICY "Users read own agent events" ON public.agent_events
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
REVOKE ALL ON public.agent_events FROM anon, authenticated;
GRANT SELECT ON public.agent_events TO authenticated;
GRANT ALL ON public.agent_events TO service_role;

INSERT INTO public.schema_contract (table_name, column_name, note) VALUES
('agent_events', 'kind', 'What happened: reply_received, bounce or deliverability_alert'),
('agent_events', 'ref_id', 'The reply_threads, bounce_events or deliverability_alerts row'),
('agent_events', 'status', 'pending, processing, done, skipped or failed'),
('agent_events', 'result', 'What the agent did about it')
ON CONFLICT (table_name, column_name) DO NOTHING;

-- Two action types the code already writes were missing from the check, so
-- those audit rows were rejected: awaiting_reply (a reply waiting on an
-- answer) and outreach_scheduled. The event handlers add two more.
ALTER TABLE public.agent_actions DROP CONSTRAINT IF EXISTS agent_actions_action_type_check;
ALTER TABLE public.agent_actions ADD CONSTRAINT agent_actions_action_type_check CHECK (action_type = ANY (ARRAY[
  'sync', 'classify', 'reply_sent', 'meeting_booked', 'unsubscribed', 'closed_thread', 'skipped', 'error',
  'lead_found', 'awaiting_approval', 'outreach_sent', 'rejected',
  'awaiting_reply', 'outreach_scheduled', 'lead_stopped', 'mailbox_paused'
]));

-- Triggers -------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.agent_event_from_reply()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF coalesce(NEW.demo_seed, false) THEN
    RETURN NEW;
  END IF;
  BEGIN
    -- Two minutes' grace: inbox-sync classifies the reply and stores its
    -- analysis right after this insert, and the agent works from that.
    INSERT INTO public.agent_events (user_id, kind, ref_id, payload, not_before)
    VALUES (NEW.user_id, 'reply_received', NEW.id,
            jsonb_build_object('lead_id', NEW.lead_id, 'sender_email', NEW.sender_email),
            now() + interval '2 minutes')
    ON CONFLICT (kind, ref_id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'agent_event_from_reply: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_event_from_bounce()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    INSERT INTO public.agent_events (user_id, kind, ref_id, payload)
    VALUES (NEW.user_id, 'bounce', NEW.id,
            jsonb_build_object('bounce_type', NEW.bounce_type, 'to_email', NEW.to_email,
                               'smtp_code', NEW.smtp_code,
                               'sent_email_id', NEW.sent_email_id, 'sending_account_id', NEW.sending_account_id))
    ON CONFLICT (kind, ref_id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'agent_event_from_bounce: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.agent_event_from_alert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM 'active' THEN
    RETURN NEW;
  END IF;
  BEGIN
    INSERT INTO public.agent_events (user_id, kind, ref_id, payload)
    VALUES (NEW.user_id, 'deliverability_alert', NEW.id,
            jsonb_build_object('alert_type', NEW.alert_type, 'severity', NEW.severity,
                               'sending_account_id', NEW.sending_account_id, 'domain', NEW.domain))
    ON CONFLICT (kind, ref_id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'agent_event_from_alert: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.agent_event_from_reply() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.agent_event_from_bounce() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.agent_event_from_alert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS agent_event_on_reply ON public.reply_threads;
CREATE TRIGGER agent_event_on_reply AFTER INSERT ON public.reply_threads
  FOR EACH ROW EXECUTE FUNCTION public.agent_event_from_reply();

DROP TRIGGER IF EXISTS agent_event_on_bounce ON public.bounce_events;
CREATE TRIGGER agent_event_on_bounce AFTER INSERT ON public.bounce_events
  FOR EACH ROW EXECUTE FUNCTION public.agent_event_from_bounce();

DROP TRIGGER IF EXISTS agent_event_on_alert ON public.deliverability_alerts;
CREATE TRIGGER agent_event_on_alert AFTER INSERT ON public.deliverability_alerts
  FOR EACH ROW EXECUTE FUNCTION public.agent_event_from_alert();

-- Claim ----------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.claim_agent_events(p_limit integer DEFAULT 25)
RETURNS SETOF public.agent_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- A worker that died mid-event gets two more tries, then the event fails.
  UPDATE public.agent_events
     SET status = CASE WHEN attempts >= 3 THEN 'failed' ELSE 'pending' END,
         result = CASE WHEN attempts >= 3 THEN jsonb_build_object('error', 'Gave up after 3 tries') ELSE result END,
         processed_at = CASE WHEN attempts >= 3 THEN now() ELSE processed_at END
   WHERE status = 'processing' AND claimed_at < now() - interval '10 minutes';

  -- One call answers at most four users' replies (dispatch-agent-events,
  -- REPLY_USERS_PER_INVOCATION). Claiming every due reply would leave the
  -- rest 'processing' until this call released them, and a kill used to
  -- count that as an attempt. Rows looked at and not claimed stay pending;
  -- the lock lasts only for this statement.
  RETURN QUERY
  WITH picked AS (
    SELECT id, user_id, kind, created_at
    FROM public.agent_events
    WHERE status = 'pending' AND not_before <= now()
    ORDER BY created_at
    LIMIT greatest(1, least(coalesce(p_limit, 25), 100))
    FOR UPDATE SKIP LOCKED
  ),
  reply_users AS (
    SELECT user_id
    FROM picked
    WHERE kind = 'reply_received'
    GROUP BY user_id
    ORDER BY min(created_at)
    LIMIT 4
  )
  UPDATE public.agent_events e
     SET status = 'processing', attempts = e.attempts + 1, claimed_at = now()
   WHERE e.id IN (
     SELECT id FROM picked
      WHERE kind <> 'reply_received'
         OR user_id IN (SELECT user_id FROM reply_users)
   )
  RETURNING e.*;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_agent_events(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_agent_events(integer) TO service_role;

-- Dispatch ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.trigger_agent_events()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  config_url text;
  config_key text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.agent_events
     WHERE (status = 'pending' AND not_before <= now())
        OR (status = 'processing' AND claimed_at < now() - interval '10 minutes')
  ) THEN
    RETURN;
  END IF;
  SELECT setting_value->>'supabase_url' INTO config_url FROM public.admin_settings WHERE setting_key = 'supabase_config';
  config_key := public.internal_job_key();
  IF config_url IS NULL OR config_key IS NULL THEN
    RAISE WARNING 'trigger_agent_events: edge credentials missing; skipped';
    RETURN;
  END IF;
  PERFORM net.http_post(
    timeout_milliseconds := 120000,
    url := config_url || '/functions/v1/dispatch-agent-events',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || config_key),
    body := jsonb_build_object('batch', 25)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_agent_events() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trigger_agent_events() TO service_role;

DO $cron$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'dispatch-agent-events') THEN
    PERFORM cron.unschedule('dispatch-agent-events');
  END IF;
  PERFORM cron.schedule('dispatch-agent-events', '* * * * *', $cmd$ SELECT public.trigger_agent_events(); $cmd$);
END;
$cron$;

-- Watch the new job. 0100 holds the list; a database that already ran it
-- keeps its old copy, so swap the installed list as 0108 does.
DO $cron_list$
DECLARE
  def text;
  fixed text;
BEGIN
  BEGIN
    def := pg_get_functiondef('public._system_health_checks()'::regprocedure);
  EXCEPTION WHEN undefined_function THEN
    RETURN;
  END;
  IF position('cron_missing' IN def) = 0 OR position('dispatch-agent-events' IN def) > 0 THEN
    RETURN;
  END IF;
  fixed := regexp_replace(
    def,
    'unnest\(ARRAY\[[^]]*\]\)',
    $list$unnest(ARRAY['audit-free-tier-emails-daily','billing-expire-grace-periods','blacklist-sweep-daily','blog-mailchimp-recovery-hourly','cleanup-rl-buckets','compute-reputation-daily','deliverability-alerts-scan-daily','detect-suspicious-activity-15min','dispatch-agent-events','dispatch-agent-missions','dispatch-sequence-steps','import-tech-accounts-daily','lead-stage-no-response-sweep','lock-expired-trials-daily','process-agent-jobs','process-rescore-queue','process-scheduled-emails','reconcile-stripe-subscriptions-hourly','record-dataset-stats','refresh-hiring-signals','reset-daily-email-counters','run-scheduled-imports-hourly','send-trial-warnings-daily','seo-audit-crawl-weekly','seo-audit-perf-daily','seo-digest-weekly','sync-inboxes-every-10min','sync-internal-trigger-secret-daily','sync-opinly-posts-hourly','system-health-daily','visitor-resolve','warmup-orchestrator-hourly'])$list$
  );
  IF fixed <> def THEN
    EXECUTE fixed;
  END IF;
END
$cron_list$;

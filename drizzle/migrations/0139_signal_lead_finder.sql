-- Signal lead finder.
--
-- Finds companies whose own fresh job posts show they need what this user
-- sells, then the person who would buy it, and saves them as leads with the
-- post attached as the reason to write. What counts as a signal comes from the
-- user's own offer (signal_plans), never from a built-in default.
--
--   signal_plans            the plan a model wrote from the user's offer, with
--                           the hash of the offer it was written from
--   signal_finder_settings  on/off, leads per day, post window, scan position
--   signal_finder_seen      companies already checked for this user, so no
--                           company is looked up or saved twice
--
-- Billing: one credit per saved lead, taken by the finder itself. Lookups that
-- save nothing cost nothing (see fetch-external-leads, billing per_saved_lead).

CREATE TABLE IF NOT EXISTS public.signal_plans (
  user_id uuid PRIMARY KEY,
  status text NOT NULL DEFAULT 'needs_offer' CHECK (status IN ('ready', 'needs_offer', 'failed')),
  plan jsonb,
  offer_hash text,
  error text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.signal_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users read own signal plan" ON public.signal_plans;
CREATE POLICY "Users read own signal plan" ON public.signal_plans
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
REVOKE ALL ON public.signal_plans FROM anon, authenticated;
GRANT SELECT ON public.signal_plans TO authenticated;

CREATE TABLE IF NOT EXISTS public.signal_finder_settings (
  user_id uuid PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  leads_per_day integer NOT NULL DEFAULT 10 CHECK (leads_per_day BETWEEN 1 AND 50),
  window_days integer NOT NULL DEFAULT 14 CHECK (window_days BETWEEN 3 AND 30),
  scan_cursor integer NOT NULL DEFAULT 0,
  leads_day date,
  leads_today integer NOT NULL DEFAULT 0,
  next_run_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  last_run_at timestamptz,
  last_result jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS signal_finder_settings_due_idx
  ON public.signal_finder_settings (next_run_at) WHERE enabled;

ALTER TABLE public.signal_finder_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users read own signal finder settings" ON public.signal_finder_settings;
CREATE POLICY "Users read own signal finder settings" ON public.signal_finder_settings
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users insert own signal finder settings" ON public.signal_finder_settings;
CREATE POLICY "Users insert own signal finder settings" ON public.signal_finder_settings
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users update own signal finder settings" ON public.signal_finder_settings;
CREATE POLICY "Users update own signal finder settings" ON public.signal_finder_settings
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
REVOKE ALL ON public.signal_finder_settings FROM anon, authenticated;
GRANT SELECT ON public.signal_finder_settings TO authenticated;
-- Users choose only these; the scan position and counters are the finder's.
GRANT INSERT (user_id, enabled, leads_per_day, window_days) ON public.signal_finder_settings TO authenticated;
GRANT UPDATE (enabled, leads_per_day, window_days, updated_at) ON public.signal_finder_settings TO authenticated;

CREATE TABLE IF NOT EXISTS public.signal_finder_seen (
  user_id uuid NOT NULL,
  domain text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('saved', 'no_fit', 'no_post', 'no_email', 'already_lead', 'error')),
  post_title text,
  post_url text,
  lead_id uuid,
  checked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, domain)
);

ALTER TABLE public.signal_finder_seen ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users read own signal finder history" ON public.signal_finder_seen;
CREATE POLICY "Users read own signal finder history" ON public.signal_finder_seen
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
REVOKE ALL ON public.signal_finder_seen FROM anon, authenticated;
GRANT SELECT ON public.signal_finder_seen TO authenticated;

-- One user at a time, never the same user twice at once. A claim that is not
-- finished in 15 minutes (a crashed run) can be taken again.
CREATE OR REPLACE FUNCTION public.claim_signal_finder_user()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid;
BEGIN
  UPDATE public.signal_finder_settings s
     SET claimed_at = now()
   WHERE s.user_id = (
     SELECT user_id FROM public.signal_finder_settings
      WHERE enabled
        AND next_run_at <= now()
        AND (claimed_at IS NULL OR claimed_at < now() - interval '15 minutes')
      ORDER BY next_run_at
      LIMIT 1
      FOR UPDATE SKIP LOCKED
   )
  RETURNING s.user_id INTO v_user;
  RETURN v_user;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_signal_finder_user() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_signal_finder_user() TO service_role;

CREATE OR REPLACE FUNCTION public.trigger_signal_finder()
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
    SELECT 1 FROM public.signal_finder_settings
     WHERE enabled AND next_run_at <= now()
       AND (claimed_at IS NULL OR claimed_at < now() - interval '15 minutes')
  ) THEN
    RETURN;
  END IF;
  SELECT setting_value->>'supabase_url' INTO config_url FROM public.admin_settings WHERE setting_key = 'supabase_config';
  config_key := public.internal_job_key();
  IF config_url IS NULL OR config_key IS NULL THEN
    RAISE WARNING 'trigger_signal_finder: edge credentials missing; skipped';
    RETURN;
  END IF;
  PERFORM net.http_post(
    timeout_milliseconds := 150000,
    url := config_url || '/functions/v1/find-signal-leads',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || config_key),
    body := jsonb_build_object('users', 3)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_signal_finder() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trigger_signal_finder() TO service_role;

DO $cron$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'find-signal-leads') THEN
    PERFORM cron.unschedule('find-signal-leads');
  END IF;
  PERFORM cron.schedule('find-signal-leads', '*/10 * * * *', $cmd$ SELECT public.trigger_signal_finder(); $cmd$);
END;
$cron$;

-- Watch the new job, as 0136 did for dispatch-agent-events.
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
  IF position('cron_missing' IN def) = 0 OR position('find-signal-leads' IN def) > 0 THEN
    RETURN;
  END IF;
  fixed := regexp_replace(
    def,
    'unnest\(ARRAY\[[^]]*\]\)',
    $list$unnest(ARRAY['audit-free-tier-emails-daily','billing-expire-grace-periods','blacklist-sweep-daily','blog-mailchimp-recovery-hourly','cleanup-rl-buckets','compute-reputation-daily','deliverability-alerts-scan-daily','detect-suspicious-activity-15min','dispatch-agent-events','dispatch-agent-missions','dispatch-sequence-steps','find-signal-leads','import-tech-accounts-daily','lead-stage-no-response-sweep','lock-expired-trials-daily','process-agent-jobs','process-rescore-queue','process-scheduled-emails','reconcile-stripe-subscriptions-hourly','record-dataset-stats','refresh-hiring-signals','reset-daily-email-counters','run-scheduled-imports-hourly','send-trial-warnings-daily','seo-audit-crawl-weekly','seo-audit-perf-daily','seo-digest-weekly','sync-inboxes-every-10min','sync-internal-trigger-secret-daily','sync-opinly-posts-hourly','system-health-daily','visitor-resolve','warmup-orchestrator-hourly'])$list$
  );
  IF fixed <> def THEN
    EXECUTE fixed;
  END IF;
END
$cron_list$;

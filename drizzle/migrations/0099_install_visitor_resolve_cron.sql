-- Nothing has ever resolved a visitor, because the cron was never installed.
--
-- Mirrored to supabase/migrations/20261203000000_install_visitor_resolve_cron.sql.
--
-- The Visitors dashboard reads 1 page view, 1 session, 0 identified companies
-- and 0 Unknown. Zero of BOTH is the tell: a resolved visitor is either
-- matched to a company or recorded as Unknown, so a session that is neither
-- was never looked at.
--
-- visitor-ingest is deployed and working -- it answers its own 405 to a GET
-- and 200 to a preflight, and the events are landing. visitor-resolve is
-- deployed too. What is missing is the thing that calls one from the other.
--
-- 20261115180000_visitor_intelligence.sql creates trigger_visitor_resolve()
-- and schedules it every two minutes, and that file is in the legacy stream.
-- Only the Drizzle journal reaches the database, and the drizzle restore that
-- brought the visitor TABLES back (0059) carried neither the function nor the
-- schedule. So the tables exist, the endpoints exist, events accumulate, and
-- nothing drains them.
--
-- This is the same failure the reply-sweep note in AGENTS.md records: "legacy
-- migration files alone did not install the helpers and every scheduled pass
-- failed before polling Gmail." Same cause, different feature.
--
-- visitor_apply_retention is installed here as well, and not only for tidiness:
-- trigger_visitor_resolve calls it on its first line, so without it every
-- scheduled run would raise "function does not exist" and resolve nothing --
-- trading a silent no-op for a noisy one. It is also what expires raw IPs and
-- enforces each site's retention_days, which is a promise the product makes.

CREATE OR REPLACE FUNCTION public.visitor_apply_retention()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.visitor_resolve_jobs
     SET ip_raw = NULL
   WHERE ip_raw IS NOT NULL
     AND ip_raw_until IS NOT NULL
     AND ip_raw_until < now();

  DELETE FROM public.visitor_events e
    USING public.visitor_sites s
   WHERE e.site_id = s.id
     AND e.received_at < now() - make_interval(days => s.retention_days);

  DELETE FROM public.visitor_network_cache WHERE expires_at < now();
  DELETE FROM public.visitor_ip_cache WHERE expires_at < now();
END;
$$;

REVOKE ALL ON FUNCTION public.visitor_apply_retention() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.visitor_apply_retention() TO service_role;

CREATE OR REPLACE FUNCTION public.trigger_visitor_resolve()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  config_url text;
  config_key text;
BEGIN
  PERFORM public.visitor_apply_retention();
  IF to_regclass('public.admin_settings') IS NULL THEN
    RETURN;
  END IF;
  SELECT setting_value->>'supabase_url' INTO config_url
    FROM public.admin_settings
   WHERE setting_key = 'supabase_config';
  config_key := public.internal_job_key();
  IF config_url IS NULL OR config_key IS NULL THEN
    RAISE WARNING 'trigger_visitor_resolve: edge credentials missing; skipped';
    RETURN;
  END IF;
  PERFORM net.http_post(
    url := config_url || '/functions/v1/visitor-resolve',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || config_key
    ),
    body := '{"scheduled": true}'::jsonb
  );
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_visitor_resolve() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trigger_visitor_resolve() TO service_role;

-- Unschedule first so re-running this is safe, and keep both halves in their
-- own guarded block: a database without pg_cron must not fail the migration,
-- which is why the original wrote it this way.
DO $$
BEGIN
  PERFORM cron.unschedule('visitor-resolve');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

DO $$
BEGIN
  PERFORM cron.schedule(
    'visitor-resolve',
    '3-59/2 * * * *',
    $cmd$ SELECT public.trigger_visitor_resolve(); $cmd$
  );
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'visitor-resolve not scheduled: %', SQLERRM;
END $$;

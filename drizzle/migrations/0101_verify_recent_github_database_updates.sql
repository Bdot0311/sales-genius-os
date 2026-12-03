DO $verify$
BEGIN
  IF to_regprocedure('public.visitor_apply_retention()') IS NULL OR to_regprocedure('public.trigger_visitor_resolve()') IS NULL THEN
    RAISE EXCEPTION 'Recent visitor processing helpers are not installed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'visitor-resolve' AND active AND schedule = '3-59/2 * * * *') THEN
    RAISE EXCEPTION 'Recent visitor processing schedule is not installed';
  END IF;
  IF position('cron_missing' IN pg_get_functiondef('public._system_health_checks()'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Recent missing scheduled jobs health check is not installed';
  END IF;
END
$verify$;
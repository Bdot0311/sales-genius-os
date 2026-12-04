-- Existing public helpers only: no cron internals or schedule changes.
DO $repair$
DECLARE fn record; definition text;
BEGIN
  FOR fn IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f'
      AND p.proname IN ('deliverability_call_edge','notify_signup_via_edge',
        'trigger_agent_jobs','trigger_bulk_runs','trigger_hiring_refresh',
        'trigger_rescore_queue','trigger_visitor_resolve')
  LOOP
    definition := pg_get_functiondef(fn.oid);
    IF position('net.http_post(' IN definition) > 0 AND position('timeout_milliseconds' IN definition) = 0 THEN
      IF definition !~ 'net\.http_post\([[:space:]]*url[[:space:]]*:=' THEN
        RAISE EXCEPTION 'Callback helper has an unexpected argument shape';
      END IF;
      EXECUTE replace(definition,
        'net.http_post(', 'net.http_post(timeout_milliseconds := 120000, ');
    END IF;
  END LOOP;
END
$repair$;
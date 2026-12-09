-- sent_mail_capture_cursors (0131) is service-role only on purpose: RLS on, no
-- policies, no anon/authenticated grants. The daily health check's API grants
-- test only knew the older service-only tables, so it reported
-- "API access grants: 1 missing grants: sent_mail_capture_cursors" (critical)
-- although capture works. Add the table to that allowlist; the predicate still
-- requires RLS with no policies, full service_role access and no client writes.
DO $health$
DECLARE
  definition text;
  current_list text := 'c.relname IN (''stripe_credit_grants'', ''outbound_gate_canary'', ''visitor_resolve_jobs'', ''visitor_network_cache'', ''visitor_ip_cache'', ''appsumo_plan_config'', ''ai_coach_quota'')';
  with_cursors text := 'c.relname IN (''stripe_credit_grants'', ''outbound_gate_canary'', ''visitor_resolve_jobs'', ''visitor_network_cache'', ''visitor_ip_cache'', ''appsumo_plan_config'', ''ai_coach_quota'', ''sent_mail_capture_cursors'')';
BEGIN
  definition := pg_get_functiondef('public._system_health_checks()'::regprocedure);
  IF position(with_cursors IN definition) > 0 THEN
    RETURN;
  END IF;
  IF position(current_list IN definition) = 0 THEN
    RAISE EXCEPTION 'API grant health predicate changed; refusing to update sent mail cursor handling';
  END IF;
  EXECUTE replace(definition, current_list, with_cursors);
END;
$health$;

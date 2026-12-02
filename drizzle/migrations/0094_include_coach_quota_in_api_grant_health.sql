DO $health$
DECLARE
  definition text;
  current_list text := 'c.relname IN (''stripe_credit_grants'', ''outbound_gate_canary'', ''visitor_resolve_jobs'', ''visitor_network_cache'', ''visitor_ip_cache'', ''appsumo_plan_config'')';
  with_quota text := 'c.relname IN (''stripe_credit_grants'', ''outbound_gate_canary'', ''visitor_resolve_jobs'', ''visitor_network_cache'', ''visitor_ip_cache'', ''appsumo_plan_config'', ''ai_coach_quota'')';
BEGIN
  definition := pg_get_functiondef('public._system_health_checks()'::regprocedure);
  IF position(with_quota IN definition) > 0 THEN
    RETURN;
  END IF;
  IF position(current_list IN definition) = 0 THEN
    RAISE EXCEPTION 'API grant health predicate changed; refusing to update coach quota handling';
  END IF;
  EXECUTE replace(definition, current_list, with_quota);
END;
$health$;
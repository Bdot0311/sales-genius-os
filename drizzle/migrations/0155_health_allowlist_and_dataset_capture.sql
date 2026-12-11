-- Two fixes found from the admin Health and Dataset pages on Dec 11, 2026.
--
-- 1. The training dataset never collected a single example. Every send calls
--    capture_send_snapshot, which passes leads.employee_count to
--    outcome_company_size_band(int, text). employee_count is text, so the call
--    failed with "function outcome_company_size_band(text, text) does not
--    exist" on every send. captureSendSnapshot never throws (the email is
--    already out), so the error only reached the function logs and no
--    snapshot was ever saved: 0 of 311 sends had one.
--    Add a text overload that reads a plain whole number and otherwise falls
--    back to the company_size text, as the int version already does.
--
-- 2. The health check flagged tables that are service-only on purpose
--    (RLS on, no policies, no client grants): signup_human_passes (0153) on
--    "API access grants", and channel_sessions, channel_proxies,
--    sent_mail_capture_cursors and signup_human_passes on "Tables have access
--    policies" (0145 only added the channel tables to the grants list).
--    blocked_signup_domains is read only by guard_bot_signup (security
--    definer), so it loses the default anon/authenticated grants and joins
--    both lists.
--    Patched in place, as 0100 and 0145 explain; if a list has changed, a
--    notice is left and the health check keeps saying so.

CREATE OR REPLACE FUNCTION public.outcome_company_size_band(p_employees text, p_raw text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT public.outcome_company_size_band(
    CASE WHEN btrim(coalesce(p_employees, '')) ~ '^[0-9]{1,9}$' THEN btrim(p_employees)::int END,
    p_raw)
$$;

-- Earlier sends: snapshot them now, marked 'backfill' because the lead may have
-- changed since. dataset_readiness leaves backfilled rows out of the trainable
-- counts and shows them apart. sent_by is passed through so the snapshot's
-- copy update doesn't wipe 'gmail_manual'.
DO $backfill$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT id, user_id, sent_by FROM public.sent_emails
     WHERE status = 'sent' AND lead_id IS NOT NULL AND snapshot_id IS NULL
  LOOP
    BEGIN
      PERFORM public.capture_send_snapshot(r.id, r.user_id,
        jsonb_strip_nulls(jsonb_build_object('sent_by', r.sent_by)), 'backfill');
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'snapshot backfill skipped %: %', r.id, SQLERRM;
    END;
  END LOOP;
END
$backfill$;

REVOKE ALL ON public.blocked_signup_domains FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.blocked_signup_domains TO service_role;

DO $health$
DECLARE
  def text;
  grants_old text := 'c.relname IN (''stripe_credit_grants'', ''outbound_gate_canary'', ''visitor_resolve_jobs'', ''visitor_network_cache'', ''visitor_ip_cache'', ''appsumo_plan_config'', ''ai_coach_quota'', ''sent_mail_capture_cursors'', ''channel_sessions'', ''channel_proxies'')';
  grants_new text := 'c.relname IN (''stripe_credit_grants'', ''outbound_gate_canary'', ''visitor_resolve_jobs'', ''visitor_network_cache'', ''visitor_ip_cache'', ''appsumo_plan_config'', ''ai_coach_quota'', ''sent_mail_capture_cursors'', ''channel_sessions'', ''channel_proxies'', ''signup_human_passes'', ''blocked_signup_domains'')';
  rls_old text := 'c.relname IN (''stripe_credit_grants'',''outbound_gate_canary'',''visitor_resolve_jobs'',''visitor_network_cache'',''visitor_ip_cache'',''appsumo_plan_config'',''ai_coach_quota'')';
  rls_new text := 'c.relname IN (''stripe_credit_grants'',''outbound_gate_canary'',''visitor_resolve_jobs'',''visitor_network_cache'',''visitor_ip_cache'',''appsumo_plan_config'',''ai_coach_quota'',''sent_mail_capture_cursors'',''channel_sessions'',''channel_proxies'',''signup_human_passes'',''blocked_signup_domains'')';
  fixed text;
BEGIN
  IF to_regprocedure('public._system_health_checks()') IS NULL THEN
    RETURN;
  END IF;
  def := pg_get_functiondef('public._system_health_checks()'::regprocedure);
  fixed := def;
  IF position(grants_new IN fixed) = 0 THEN
    IF position(grants_old IN fixed) > 0 THEN
      fixed := replace(fixed, grants_old, grants_new);
    ELSE
      RAISE NOTICE 'API grant health list changed; service-only tables not added';
    END IF;
  END IF;
  IF position(rls_new IN fixed) = 0 THEN
    IF position(rls_old IN fixed) > 0 THEN
      fixed := replace(fixed, rls_old, rls_new);
    ELSE
      RAISE NOTICE 'Access policy health list changed; service-only tables not added';
    END IF;
  END IF;
  IF fixed <> def THEN
    EXECUTE fixed;
  END IF;
END
$health$;

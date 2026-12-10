-- Three names were corrected against the live scheduler on 2026-12-03 rather
-- than trusted from the migrations:
--
--   process-rescore-queue-backfill and retire-rescore-backfill are one-shots.
--   The second exists to unschedule the first and then itself, so both being
--   absent is them having worked.
--
--   sync-inboxes runs as sync-inboxes-every-10min. The migration schedules the
--   short name and something later rescheduled it; the job is there, the name
--   in the code is not what it ended up as.
--
-- Watching any of those three would have warned forever about jobs that are
-- fine, and a check that cries wolf is a check people stop reading.
--
-- Say which scheduled jobs are missing, instead of only which ones failed.
--
-- Mirrored to supabase/migrations/20261203020000_health_reports_missing_crons.sql.
--
-- The existing cron check counts FAILED runs in the last 24 hours. A job that
-- was never scheduled cannot fail, so it passes -- which is how visitor
-- resolution sat dead while the panel read healthy, and how the reply sweeps
-- did the same before it. Twice now, the silent half has been the expensive
-- half.
--
-- This reports the other direction: every job name the repository schedules
-- anywhere, minus the ones cron.job actually holds. A warning rather than a
-- failure, because some of these names are old and may be deliberately gone.
-- The point is to make the set visible once, so the dead ones can be deleted
-- from the list and the missing ones installed.
--
-- src/lib/cron-stream.test.ts keeps the list in step with the code: it fails
-- when a schedule exists in a migration and not here.
--
-- Patched in place rather than restated. This function is rewritten by
-- several migrations, so copying its body would freeze whichever version
-- happened to be current. Re-running is a no-op once the check is present.

DO $health$
DECLARE def text := pg_get_functiondef('public._system_health_checks()'::regprocedure);
BEGIN
  IF position('cron_failures' IN def) = 0 THEN
    RAISE EXCEPTION 'Health check is not in the expected shape';
  END IF;
  IF position('cron_missing' IN def) > 0 THEN
    RETURN;
  END IF;

  EXECUTE replace(
    def,
    '  RETURN jsonb_build_object(''generated_at'', now(), ''checks'', checks);',
$new$  BEGIN
    SELECT count(*), coalesce(string_agg(expected, ', ' ORDER BY expected), '')
      INTO v_count, v_detail
      FROM unnest(ARRAY['audit-free-tier-emails-daily','billing-expire-grace-periods','blacklist-sweep-daily','blog-mailchimp-recovery-hourly','cleanup-rl-buckets','compute-reputation-daily','deliverability-alerts-scan-daily','detect-suspicious-activity-15min','dispatch-agent-events','dispatch-agent-missions','dispatch-sequence-steps','find-signal-leads','import-tech-accounts-daily','lead-stage-no-response-sweep','lock-expired-trials-daily','process-agent-jobs','process-rescore-queue','process-scheduled-emails','reconcile-stripe-subscriptions-hourly','record-dataset-stats','refresh-hiring-signals','reset-daily-email-counters','run-scheduled-imports-hourly','send-trial-warnings-daily','seo-audit-crawl-weekly','seo-audit-perf-daily','seo-digest-weekly','sync-inboxes-every-10min','sync-internal-trigger-secret-daily','sync-opinly-posts-hourly','system-health-daily','visitor-resolve','warmup-orchestrator-hourly']) AS expected
     WHERE NOT EXISTS (SELECT 1 FROM cron.job j WHERE j.jobname = expected);
    checks := checks || jsonb_build_object(
      'id','cron_missing','label','Scheduled jobs installed','severity','warning',
      'status', CASE WHEN v_count = 0 THEN 'pass' ELSE 'warn' END,
      'detail', CASE WHEN v_count = 0 THEN 'Every job the code schedules exists'
                     ELSE v_count || ' never scheduled: ' || v_detail END);
  EXCEPTION WHEN OTHERS THEN
    checks := checks || jsonb_build_object('id','cron_missing','label','Scheduled jobs installed','severity','warning','status','unknown','detail','Scheduler table unavailable');
  END;

  RETURN jsonb_build_object('generated_at', now(), 'checks', checks);$new$
  );
END
$health$;

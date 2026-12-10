-- Re-apply the corrected list of watched scheduled jobs.
--
-- Mirrored to supabase/migrations/20261204210000_reapply_watched_cron_list.sql.
--
-- #430 corrected the list in 0100 itself, after 0100 had already been
-- published once. A database that ran the first version keeps it: 0100
-- returns early once the cron_missing check exists, and the edit to an
-- applied migration never runs. So the health panel can still warn about
-- two one-shot jobs that finished on purpose and about sync-inboxes, which
-- runs under the name sync-inboxes-every-10min.
--
-- This swaps whatever list the installed check holds for the one in 0100
-- now. It changes nothing else in the function, and running it again, or on
-- a database that already has the corrected list, is a no-op.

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
  IF position('cron_missing' IN def) = 0 THEN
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

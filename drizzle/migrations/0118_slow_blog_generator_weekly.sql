-- Mirrored from supabase/migrations/20261205090000_slow_blog_generator_weekly.sql.
-- That file never reached the database because only the drizzle journal runs on Publish (AGENTS.md).
--
-- Publish one AI-written blog post a week instead of about ten a month.
--
-- Two cron jobs called generate-blog-post: auto-generate-blog-post on Tuesdays
-- and Fridays, and generate-blog-post-biweekly on the 1st and 15th. On a young
-- domain that volume produced near-duplicate articles (four ICP guides, two on
-- SPF/DKIM/DMARC, two on Salesloft alternatives, three on all-in-one stacks)
-- that competed for the same searches and sat unindexed. The duplicates were
-- folded into one page per topic in src/data/retired-posts.ts, and
-- generate-blog-post now skips topics an article already covers.
--
-- Tuesday only for the first job; the second is paused, not deleted, so either
-- can be restored with cron.alter_job. Both statements are no-ops when a job
-- does not exist.
-- Guarded like 0099: a database without pg_cron must not fail the migration.
DO $$
BEGIN
  PERFORM cron.alter_job(jobid, schedule := '5 9 * * 2')
  FROM cron.job
  WHERE jobname = 'auto-generate-blog-post';
EXCEPTION WHEN OTHERS THEN
  NULL;
END;
$$;
--> statement-breakpoint
DO $$
BEGIN
  PERFORM cron.alter_job(jobid, active := false)
  FROM cron.job
  WHERE jobname = 'generate-blog-post-biweekly';
EXCEPTION WHEN OTHERS THEN
  NULL;
END;
$$;

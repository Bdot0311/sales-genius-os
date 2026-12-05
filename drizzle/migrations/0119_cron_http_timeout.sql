-- Mirrored to supabase/migrations/20261205160000_cron_http_timeout.sql.
--
-- Give background calls 60 seconds to answer instead of pg_net's default 5.
--
-- The daily health check (cron_http_failures, 0100 family) reported 11 failed
-- background calls on 2026-12-05. Every one was "Timeout of 5000 ms reached":
-- some spent the whole 5 s waiting on DNS, so the job never ran, and the rest
-- reached the function but it was still working when pg_net stopped waiting.
-- Only the blog jobs (0007, 0078) passed a longer timeout; every other caller
-- used the 5 s default.
--
-- public.cron_http_post takes the same named arguments as net.http_post with a
-- 60 s default, and this migration points every scheduled job command and
-- every public function that calls net.http_post without its own timeout at
-- it. Callers that already pass timeout_milliseconds are left alone. Patched in
-- place, as 0100 does, because many of these jobs were created outside the
-- migration stream. Re-running is a no-op.

CREATE OR REPLACE FUNCTION public.cron_http_post(
  url text,
  body jsonb DEFAULT '{}'::jsonb,
  params jsonb DEFAULT '{}'::jsonb,
  headers jsonb DEFAULT '{"Content-Type": "application/json"}'::jsonb,
  timeout_milliseconds integer DEFAULT 60000
) RETURNS bigint
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, extensions
AS $$
BEGIN
  RETURN net.http_post(
    url := url,
    body := body,
    params := params,
    headers := headers,
    timeout_milliseconds := timeout_milliseconds
  );
END;
$$;

-- SECURITY INVOKER adds no rights: a caller still needs EXECUTE on net.http_post.
-- Every caller in this repo is SECURITY DEFINER or a cron job, so both run as
-- the owner. Keep it off the public API so no one can call it over RPC.
REVOKE ALL ON FUNCTION public.cron_http_post(text, jsonb, jsonb, jsonb, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cron_http_post(text, jsonb, jsonb, jsonb, integer) TO service_role;

DO $timeout$
DECLARE
  j record;
  f record;
  def text;
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    FOR j IN
      SELECT jobid, command FROM cron.job
       WHERE command LIKE '%net.http_post(%'
         AND command NOT LIKE '%timeout_milliseconds%'
    LOOP
      PERFORM cron.alter_job(j.jobid, command := replace(j.command, 'net.http_post(', 'public.cron_http_post('));
    END LOOP;
  END IF;

  FOR f IN
    SELECT p.oid
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.prokind = 'f'
       AND p.proname <> 'cron_http_post'
       AND p.prosrc LIKE '%net.http_post(%'
       AND p.prosrc NOT LIKE '%timeout_milliseconds%'
  LOOP
    def := pg_get_functiondef(f.oid);
    EXECUTE replace(def, 'net.http_post(', 'public.cron_http_post(');
  END LOOP;
END
$timeout$;

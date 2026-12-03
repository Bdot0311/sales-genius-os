-- A scheduled job that calls an edge function records "succeeded" no matter
-- what the edge function answers.
--
-- Mirrored to supabase/migrations/20261203040000_health_reports_cron_http_failures.sql.
--
-- net.http_post queues a request and returns an id. The cron command finishes
-- there, so cron.job_run_details stores status = succeeded and the row count
-- of the queue insert. Whether the function replied 200, 401 or 500 is decided
-- minutes later by a background worker and written to net._http_response,
-- which nothing reads. Every one of the roughly thirty jobs in this database
-- that calls an edge function has that property.
--
-- Found on 2026-12-03: five responses in two minutes, three 200, one 500 and
-- one 401, while every matching cron run read "succeeded". A 401 means the
-- function rejected the internal key and did no work at all -- the agent
-- queue, the rescore queue or visitor resolution stopping dead, with a green
-- panel above it.
--
-- The existing cron_failures check counts failed RUNS, so it cannot see this:
-- the run did not fail. cron_missing, added in 0100, sees a job that was never
-- scheduled. This is the third way a scheduled job can be dead, and the only
-- one left unwatched: scheduled, running, and refused on arrival.
--
-- Every pg_net caller in this database targets this project's own functions
-- (checked across every migration that calls net.http_post), so a non-2xx here
-- is always our own job failing, never a customer endpoint being down. That is
-- what makes it safe to report as a failure rather than a warning.
--
-- The window is six hours because pg_net expires response rows; asking for
-- more would quietly report on an empty table.
--
-- Patched in place rather than restated, for the reason 0100 gives: several
-- migrations rewrite this function and copying its body would freeze whichever
-- version happened to be current. Re-running is a no-op once present.

DO $health$
DECLARE def text := pg_get_functiondef('public._system_health_checks()'::regprocedure);
BEGIN
  IF position('cron_missing' IN def) = 0 THEN
    RAISE EXCEPTION 'Health check is missing cron_missing; apply 0100 first';
  END IF;
  IF position('cron_http_failures' IN def) > 0 THEN
    RETURN;
  END IF;

  EXECUTE replace(
    def,
    '  RETURN jsonb_build_object(''generated_at'', now(), ''checks'', checks);',
$new$  BEGIN
    SELECT coalesce(sum(n), 0)::bigint, coalesce(string_agg(code || ': ' || n, ', ' ORDER BY code), '')
      INTO v_count, v_detail
      FROM (
        SELECT coalesce(status_code::text, 'no reply') AS code, count(*) AS n
          FROM net._http_response
         WHERE created > now() - interval '6 hours'
           AND (status_code IS NULL OR status_code < 200 OR status_code >= 300)
         GROUP BY 1
      ) t;
    checks := checks || jsonb_build_object(
      'id','cron_http_failures','label','Background calls answered (6h)','severity','critical',
      'status', CASE WHEN v_count = 0 THEN 'pass' ELSE 'fail' END,
      'detail', CASE WHEN v_count = 0 THEN 'Every background call returned 2xx'
                     ELSE v_count || ' background calls were refused or failed -- ' || v_detail END);
  EXCEPTION WHEN OTHERS THEN
    checks := checks || jsonb_build_object('id','cron_http_failures','label','Background calls answered (6h)','severity','warning','status','unknown','detail','Request history unavailable');
  END;

  RETURN jsonb_build_object('generated_at', now(), 'checks', checks);$new$
  );
END
$health$;

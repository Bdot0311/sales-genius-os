-- One in-flight draft cap per workspace, one cron pass, and usage that a
-- retried draft can release instead of charging twice.

ALTER TABLE public.ai_usage_events
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS released_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS ai_usage_events_idempotency_idx
  ON public.ai_usage_events (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL AND released_at IS NULL;

INSERT INTO public.schema_contract (table_name, column_name, note)
VALUES
  ('ai_usage_events', 'idempotency_key', 'Same key records one charge until release_ai_usage'),
  ('ai_usage_events', 'released_at', 'Set when a retried draft refunds the charge')
ON CONFLICT (table_name, column_name) DO NOTHING;

CREATE OR REPLACE FUNCTION public.record_ai_usage(
  p_fn text,
  p_provider text,
  p_model text,
  p_prompt_tokens integer,
  p_completion_tokens integer,
  p_cost_usd numeric,
  p_user_id uuid,
  p_idempotency_key text
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_credits integer := 0;
  v_remaining integer;
  v_next integer;
  v_exempt boolean := false;
BEGIN
  IF p_user_id IS NOT NULL AND p_idempotency_key IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.ai_usage_events
       WHERE user_id = p_user_id
         AND idempotency_key = p_idempotency_key
         AND released_at IS NULL
    ) THEN
      RETURN 0;
    END IF;
    DELETE FROM public.ai_usage_events
     WHERE user_id = p_user_id
       AND idempotency_key = p_idempotency_key
       AND released_at IS NOT NULL;
  END IF;

  v_credits := GREATEST(0, CEIL(COALESCE(p_cost_usd, 0) / 0.002))::integer;

  IF p_user_id IS NOT NULL THEN
    SELECT COALESCE(billing_exempt, false), COALESCE(search_credits_remaining, 0)
      INTO v_exempt, v_remaining
      FROM public.subscriptions
     WHERE user_id = p_user_id
     FOR UPDATE;

    IF COALESCE(v_exempt, false) OR public.has_role(p_user_id, 'admin') THEN
      v_credits := 0;
    ELSIF v_credits > 0 AND v_remaining IS NOT NULL THEN
      v_next := GREATEST(0, v_remaining - v_credits);
      UPDATE public.subscriptions
         SET search_credits_remaining = v_next
       WHERE user_id = p_user_id;

      INSERT INTO public.search_transactions (user_id, type, amount, balance_after, description)
      VALUES (p_user_id, 'usage', -v_credits, v_next, 'AI usage: ' || p_fn);
    END IF;
  END IF;

  INSERT INTO public.ai_usage_events (
    user_id, fn, provider, model, prompt_tokens, completion_tokens, cost_usd, credits_charged, idempotency_key
  ) VALUES (
    p_user_id, p_fn, p_provider, p_model,
    COALESCE(p_prompt_tokens, 0), COALESCE(p_completion_tokens, 0),
    COALESCE(p_cost_usd, 0), v_credits, NULLIF(p_idempotency_key, '')
  );

  RETURN v_credits;
END;
$$;

REVOKE ALL ON FUNCTION public.record_ai_usage(text, text, text, integer, integer, numeric, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_ai_usage(text, text, text, integer, integer, numeric, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.release_ai_usage(
  p_user_id uuid,
  p_idempotency_key text
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_credits integer := 0;
  v_remaining integer;
BEGIN
  IF p_user_id IS NULL OR p_idempotency_key IS NULL OR p_idempotency_key = '' THEN
    RETURN 0;
  END IF;

  SELECT COALESCE(credits_charged, 0) INTO v_credits
    FROM public.ai_usage_events
   WHERE user_id = p_user_id
     AND idempotency_key = p_idempotency_key
     AND released_at IS NULL
   FOR UPDATE;

  IF NOT FOUND OR v_credits <= 0 THEN
    UPDATE public.ai_usage_events
       SET released_at = now()
     WHERE user_id = p_user_id
       AND idempotency_key = p_idempotency_key
       AND released_at IS NULL;
    RETURN 0;
  END IF;

  SELECT COALESCE(search_credits_remaining, 0) INTO v_remaining
    FROM public.subscriptions
   WHERE user_id = p_user_id
   FOR UPDATE;

  UPDATE public.subscriptions
     SET search_credits_remaining = COALESCE(v_remaining, 0) + v_credits
   WHERE user_id = p_user_id;

  INSERT INTO public.search_transactions (user_id, type, amount, balance_after, description)
  VALUES (
    p_user_id, 'usage', v_credits, COALESCE(v_remaining, 0) + v_credits,
    'AI usage released: ' || p_idempotency_key
  );

  UPDATE public.ai_usage_events
     SET released_at = now(), credits_charged = 0
   WHERE user_id = p_user_id
     AND idempotency_key = p_idempotency_key
     AND released_at IS NULL;

  RETURN v_credits;
END;
$$;

REVOKE ALL ON FUNCTION public.release_ai_usage(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.release_ai_usage(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.retry_failed_agent_drafts()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  UPDATE public.agent_job_items i
     SET status = 'pending',
         claimed_at = NULL,
         finished_at = NULL,
         not_before = NULL,
         error = NULL,
         attempts = 0
    FROM public.agent_jobs j
   WHERE i.job_id = j.id
     AND j.user_id = auth.uid()
     AND j.kind = 'draft'
     AND i.status = 'failed';
  GET DIAGNOSTICS n = ROW_COUNT;

  UPDATE public.agent_jobs
     SET status = 'running', finished_at = NULL
   WHERE user_id = auth.uid()
     AND kind = 'draft'
     AND status IN ('done', 'running', 'queued')
     AND EXISTS (
       SELECT 1 FROM public.agent_job_items i
        WHERE i.job_id = agent_jobs.id AND i.status = 'pending'
     );

  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.retry_failed_agent_drafts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.retry_failed_agent_drafts() TO authenticated;

-- At most two draft rows are claimable per workspace while any of that
-- workspace's drafts are already in flight. The fair-queue shape is unchanged.
CREATE OR REPLACE FUNCTION public.claim_agent_job_items(p_limit integer DEFAULT 8)
RETURNS SETOF public.agent_job_items
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH tenants AS (
    SELECT c.user_id, min(c.created_at) AS oldest
      FROM public.agent_job_items c
      JOIN public.agent_jobs j ON j.id = c.job_id
     WHERE c.status = 'pending'
       AND (c.not_before IS NULL OR c.not_before <= now())
       AND j.status IN ('queued', 'running')
     GROUP BY c.user_id
  ),
  seated AS (
    SELECT t.user_id,
           row_number() OVER (
             ORDER BY CASE
                        WHEN r.last_served_at > now() - interval '10 minutes'
                          THEN r.served_count
                        ELSE 0
                      END,
                      t.oldest,
                      t.user_id
           ) AS seat
      FROM tenants t
      LEFT JOIN public.queue_tenant_turn r
        ON r.queue = 'agent_job_items' AND r.user_id = t.user_id
  ),
  candidates AS (
    SELECT x.id,
           row_number() OVER (ORDER BY x.turn, s.seat, x.id) AS ord
      FROM seated s
     CROSS JOIN LATERAL (
       SELECT c.id,
              row_number() OVER (ORDER BY c.created_at, c.id) AS turn
         FROM public.agent_job_items c
         JOIN public.agent_jobs j ON j.id = c.job_id
        WHERE c.status = 'pending'
          AND (c.not_before IS NULL OR c.not_before <= now())
          AND c.user_id = s.user_id
          AND j.status IN ('queued', 'running')
          AND (
            j.kind IS DISTINCT FROM 'draft'
            OR (
              SELECT count(*)::int
                FROM public.agent_job_items inf
                JOIN public.agent_jobs ij ON ij.id = inf.job_id
               WHERE inf.user_id = c.user_id
                 AND inf.status = 'claimed'
                 AND ij.kind = 'draft'
            ) < 2
          )
        ORDER BY c.created_at, c.id
        LIMIT GREATEST(p_limit, 1) * 8
     ) x
  ),
  locked AS (
    SELECT c.id
      FROM public.agent_job_items c
      JOIN candidates cd ON cd.id = c.id
     WHERE c.status = 'pending'
       AND (c.not_before IS NULL OR c.not_before <= now())
     ORDER BY cd.ord
     LIMIT GREATEST(p_limit, 1)
     FOR UPDATE OF c SKIP LOCKED
  ),
  claimed AS (
    UPDATE public.agent_job_items i
       SET status = 'claimed', claimed_at = now(), attempts = i.attempts + 1
     WHERE i.id IN (SELECT id FROM locked)
    RETURNING i.*
  ),
  served AS (
    INSERT INTO public.queue_tenant_turn AS q (queue, user_id, served_count, last_served_at)
    SELECT 'agent_job_items', u.user_id, u.rows_claimed, clock_timestamp()
      FROM (SELECT user_id, count(*) AS rows_claimed FROM claimed GROUP BY user_id) u
    ON CONFLICT (queue, user_id) DO UPDATE
       SET served_count = CASE
                            WHEN q.last_served_at > clock_timestamp() - interval '10 minutes'
                              THEN q.served_count + excluded.served_count
                            ELSE excluded.served_count
                          END,
           last_served_at = clock_timestamp()
    RETURNING 1
  )
  SELECT * FROM claimed;
$$;

REVOKE ALL ON FUNCTION public.claim_agent_job_items(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_agent_job_items(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.trigger_agent_jobs()
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  config_url text; config_key text; pending_ct integer; passes integer; i integer;
BEGIN
  BEGIN
    PERFORM public.trigger_bulk_runs();
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'trigger_bulk_runs failed: %', SQLERRM;
  END;

  PERFORM public.release_stale_agent_job_items();

  SELECT count(*) INTO pending_ct
    FROM public.agent_job_items i
    JOIN public.agent_jobs j ON j.id = i.job_id
   WHERE i.status = 'pending'
     AND (i.not_before IS NULL OR i.not_before <= now())
     AND j.status IN ('queued', 'running');
  IF pending_ct = 0 THEN RETURN; END IF;

  SELECT setting_value->>'supabase_url' INTO config_url FROM admin_settings WHERE setting_key = 'supabase_config';
  config_key := public.internal_job_key();
  IF config_url IS NULL OR config_key IS NULL THEN
    RAISE WARNING 'trigger_agent_jobs: edge credentials missing; skipped';
    RETURN;
  END IF;

  -- Two passes, not three. Each worker then starts at most two drafts, so a
  -- throttle does not stack another full batch on top of the one already running.
  passes := LEAST(GREATEST(CEIL(pending_ct / 8.0)::integer, 1), 2);
  FOR i IN 1..passes LOOP
    PERFORM net.http_post(
      url := config_url || '/functions/v1/process-agent-jobs',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || config_key),
      body := jsonb_build_object('batch', 8)
    );
  END LOOP;
END;
$function$;

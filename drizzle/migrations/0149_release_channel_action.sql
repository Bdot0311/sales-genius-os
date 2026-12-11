-- Hand a claimed outbox row back to queued without burning an attempt.
--
-- claim_channel_actions (0145) claims every due row on every connection this
-- worker leases, several per connection, and increments attempts. A claim the
-- gateway will not send has to return to queued immediately: left claimed, it
-- counts against the daily and weekly caps for 15 minutes and, after three
-- expiries, is failed even though nothing was sent.
--
-- release_channel_action touches only status 'claimed' for this worker. A
-- 'sending' row has passed channel_action_still_sendable and may already have
-- been handed to the channel, so it is never put back on the queue.
--
-- claim_channel_actions_for_connections is the idle-account claim. It does
-- not replace claim_channel_actions. It takes at most one due row per
-- connection, and only for the ids the caller passes (the accounts that are
-- idle). The expiry sweep is repeated here so a crashed claim is still
-- requeued or failed when the gateway no longer calls the original function.
-- 'sending' is still failed for a person to confirm, never requeued.

CREATE OR REPLACE FUNCTION public.release_channel_action(p_action_id uuid, p_worker_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'release_channel_action is internal';
  END IF;
  -- The claim incremented attempts. Giving the row back undoes that, so a
  -- release is not one of the three expiries that fail an unsent action.
  UPDATE public.channel_actions
     SET status = 'queued',
         claimed_at = NULL,
         claimed_by = NULL,
         attempts = GREATEST(attempts - 1, 0)
   WHERE id = p_action_id
     AND status = 'claimed'
     AND claimed_by = p_worker_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count > 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_channel_actions_for_connections(
  p_worker_id text,
  p_connection_ids uuid[] DEFAULT ARRAY[]::uuid[],
  p_limit integer DEFAULT 10
)
RETURNS SETOF public.channel_actions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ids uuid[] := COALESCE(p_connection_ids, ARRAY[]::uuid[]);
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'claim_channel_actions_for_connections is internal';
  END IF;

  PERFORM 1
    FROM public.channel_connections c
   WHERE c.worker_id = p_worker_id
     AND c.status = 'active'
     AND c.lease_expires_at > now()
   ORDER BY c.id
     FOR UPDATE;

  UPDATE public.channel_actions a
     SET status = CASE WHEN a.attempts >= 3 THEN 'failed' ELSE 'queued' END,
         claimed_at = CASE WHEN a.attempts >= 3 THEN a.claimed_at ELSE NULL END,
         claimed_by = CASE WHEN a.attempts >= 3 THEN a.claimed_by ELSE NULL END,
         completed_at = CASE WHEN a.attempts >= 3 THEN now() ELSE a.completed_at END,
         error_message = CASE WHEN a.attempts >= 3
              THEN 'Claim expired 3 times before the send started'
              ELSE a.error_message END
   WHERE a.status = 'claimed'
     AND a.claimed_at < now() - interval '15 minutes'
     AND a.connection_id IN (
           SELECT c.id FROM public.channel_connections c
            WHERE c.worker_id = p_worker_id
              AND c.status = 'active'
              AND c.lease_expires_at > now()
         );

  UPDATE public.channel_actions a
     SET status = 'failed',
         completed_at = now(),
         error_message = 'Marked sending but the worker did not finish; confirm whether it went out before queueing it again'
   WHERE a.status = 'sending'
     AND a.claimed_at < now() - interval '15 minutes'
     AND a.connection_id IN (
           SELECT c.id FROM public.channel_connections c
            WHERE c.worker_id = p_worker_id
              AND c.status = 'active'
              AND c.lease_expires_at > now()
         );

  RETURN QUERY
  WITH due AS MATERIALIZED (
    SELECT a.id, a.connection_id, a.kind, a.run_after
      FROM public.channel_actions a
      JOIN public.channel_connections c ON c.id = a.connection_id
     WHERE a.status = 'queued'
       AND a.run_after <= now()
       AND c.id = ANY(v_ids)
       AND c.status = 'active'
       AND c.worker_id = p_worker_id
       AND c.lease_expires_at > now()
       AND public.channel_within_hours(c.id)
       AND public.channel_action_has_consent(a.user_id, a.lead_id, a.kind, a.source)
       AND (a.enrollment_id IS NULL OR EXISTS (
             SELECT 1 FROM public.sequence_enrollments e
              WHERE e.id = a.enrollment_id AND e.status = 'active'))
  ),
  room AS MATERIALIZED (
    SELECT k.connection_id, k.kind,
           public.channel_actions_remaining(k.connection_id, k.kind) AS left_n
      FROM (SELECT DISTINCT connection_id, kind FROM due) k
  ),
  eligible AS (
    SELECT d.id, d.connection_id, d.run_after
      FROM due d
      JOIN room r
        ON r.connection_id = d.connection_id
       AND r.kind = d.kind
     WHERE r.left_n > 0
  ),
  one_each AS (
    SELECT DISTINCT ON (connection_id) id, run_after
      FROM eligible
     ORDER BY connection_id, run_after, id
  ),
  picked AS (
    SELECT id
      FROM one_each
     ORDER BY run_after, id
     LIMIT greatest(0, least(coalesce(p_limit, 10), 50))
  )
  UPDATE public.channel_actions a
     SET status = 'claimed', claimed_at = now(), claimed_by = p_worker_id, attempts = a.attempts + 1
    FROM picked
   WHERE a.id = picked.id
     AND a.status = 'queued'
  RETURNING a.*;
END;
$$;

REVOKE ALL ON FUNCTION public.release_channel_action(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_channel_actions_for_connections(text, uuid[], integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_channel_action(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_channel_actions_for_connections(text, uuid[], integer) TO service_role;

INSERT INTO public.schema_contract (table_name, column_name, note) VALUES
('channel_actions', 'claimed_by', 'release_channel_action returns a claimed row to queued only when claimed_by is this worker. sending is never released')
ON CONFLICT (table_name, column_name) DO NOTHING;

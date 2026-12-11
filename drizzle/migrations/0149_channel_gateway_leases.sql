-- Multichannel phase 1, part 3: Channel Gateway leases (MULTICHANNEL_SPEC.md §1.3, §1.6).
--
-- Each WhatsApp socket or LinkedIn browser context must run in exactly one
-- gateway replica. A replica takes a connection with lease_channel_connections,
-- renews it every 30 seconds while the session is alive, and gives it back on
-- shutdown. A lease that is not renewed lapses after p_ttl_seconds and another
-- replica picks the connection up, restoring the session from channel_sessions.
-- Both functions are internal: only the gateway's service-role key calls them.

CREATE OR REPLACE FUNCTION public.lease_channel_connections(
  p_worker_id     text,
  p_pool          text,
  p_channel       text,
  p_max           integer,
  p_ttl_seconds   integer DEFAULT 90,
  p_connection_id uuid DEFAULT NULL
)
RETURNS SETOF public.channel_connections
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ttl interval := make_interval(secs => greatest(30, least(coalesce(p_ttl_seconds, 90), 600)));
  v_held integer;
  v_room integer;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'lease_channel_connections is internal';
  END IF;
  IF p_worker_id IS NULL OR length(p_worker_id) = 0 THEN
    RAISE EXCEPTION 'worker id is required';
  END IF;

  -- Renew what this worker already holds, unless the owner stopped it.
  RETURN QUERY
  WITH renewed AS (
    UPDATE public.channel_connections c
       SET lease_expires_at = now() + v_ttl,
           last_heartbeat_at = now()
     WHERE c.worker_id = p_worker_id
       AND c.channel = p_channel
       AND c.status IN ('active', 'pending', 'awaiting_qr', 'pending_verification')
       AND c.lease_expires_at > now()
    RETURNING c.*
  )
  SELECT * FROM renewed;

  SELECT count(*) INTO v_held
    FROM public.channel_connections c
   WHERE c.worker_id = p_worker_id
     AND c.channel = p_channel
     AND c.status IN ('active', 'pending', 'awaiting_qr', 'pending_verification')
     AND c.lease_expires_at > now();
  v_room := greatest(0, coalesce(p_max, 0) - v_held);
  IF v_room = 0 AND p_connection_id IS NULL THEN
    RETURN;
  END IF;

  -- Take free or lapsed connections in this pool. SKIP LOCKED lets two
  -- replicas lease at the same moment without taking the same row.
  RETURN QUERY
  WITH free AS (
    SELECT c.id
      FROM public.channel_connections c
     WHERE c.channel = p_channel
       AND c.worker_pool = coalesce(p_pool, 'shared')
       AND c.status IN ('active', 'pending', 'awaiting_qr', 'pending_verification')
       AND (c.worker_id IS NULL OR c.lease_expires_at IS NULL OR c.lease_expires_at <= now())
       -- Unattended takes only connected accounts. A sign-in in progress is
       -- taken only by the replica that /connect asked, by id.
       AND (c.status = 'active' OR p_connection_id IS NOT NULL)
       AND (p_connection_id IS NULL OR c.id = p_connection_id)
       AND NOT c.demo_seed
     ORDER BY c.lease_expires_at NULLS FIRST, c.created_at
     LIMIT CASE WHEN p_connection_id IS NULL THEN v_room ELSE 1 END
       FOR UPDATE SKIP LOCKED
  )
  UPDATE public.channel_connections c
     SET worker_id = p_worker_id,
         lease_expires_at = now() + v_ttl,
         last_heartbeat_at = now()
    FROM free
   WHERE c.id = free.id
  RETURNING c.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_channel_connection(p_connection_id uuid, p_worker_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'release_channel_connection is internal';
  END IF;
  UPDATE public.channel_connections
     SET worker_id = NULL, lease_expires_at = NULL
   WHERE id = p_connection_id
     AND worker_id = p_worker_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.lease_channel_connections(text, text, text, integer, integer, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_channel_connection(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lease_channel_connections(text, text, text, integer, integer, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_channel_connection(uuid, text) TO service_role;

INSERT INTO public.schema_contract (table_name, column_name, note) VALUES
('channel_connections', 'lease_expires_at', 'Set by lease_channel_connections; a gateway replica holds the account until then and renews it every 30 s')
ON CONFLICT (table_name, column_name) DO NOTHING;

-- Multichannel phase 3: dedicated gateway pools, granted per workspace by an admin (D4,
-- MULTICHANNEL_SPEC.md §4.5) and KEK rotation support (§4.2).
--
-- channel_worker_pools  an admin puts one workspace on a named pool. Every
--                       WhatsApp and LinkedIn account of that workspace, now
--                       and later, is leased only by gateway replicas started
--                       with WORKER_POOL=<pool>. No row = the shared pool.
-- lease renewal         now also requires the pool to match, so moving a
--                       workspace makes the old replica let go of its accounts
--                       and a replica of the new pool restore them.
--
-- KEK rotation needs no schema change: channel_sessions and channel_proxies
-- already carry key_version. The channel-admin function re-wraps each row's
-- data key under the current KEK.

CREATE TABLE IF NOT EXISTS public.channel_worker_pools (
  user_id    uuid PRIMARY KEY,
  pool       text NOT NULL CHECK (pool ~ '^[a-z0-9][a-z0-9-]{2,39}$' AND pool <> 'shared'),
  note       text,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.channel_worker_pools ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.channel_worker_pools FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.channel_worker_pools TO service_role;

-- New accounts land in their workspace's pool whichever path inserts them.
CREATE OR REPLACE FUNCTION public.channel_connection_default_pool()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.worker_pool IS NULL OR NEW.worker_pool = 'shared' THEN
    SELECT p.pool INTO NEW.worker_pool
      FROM public.channel_worker_pools p
     WHERE p.user_id = NEW.user_id;
    NEW.worker_pool := coalesce(NEW.worker_pool, 'shared');
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.channel_connection_default_pool() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS channel_connections_default_pool ON public.channel_connections;
CREATE TRIGGER channel_connections_default_pool
  BEFORE INSERT ON public.channel_connections
  FOR EACH ROW EXECUTE FUNCTION public.channel_connection_default_pool();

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
       -- A connection moved to another pool is not renewed here, so this
       -- replica drops it and a replica of the new pool takes it.
       AND c.worker_pool = coalesce(p_pool, 'shared')
       AND c.status IN ('active', 'pending', 'awaiting_qr', 'pending_verification')
       AND c.lease_expires_at > now()
    RETURNING c.*
  )
  SELECT * FROM renewed;

  SELECT count(*) INTO v_held
    FROM public.channel_connections c
   WHERE c.worker_id = p_worker_id
     AND c.channel = p_channel
     AND c.worker_pool = coalesce(p_pool, 'shared')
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

REVOKE ALL ON FUNCTION public.lease_channel_connections(text, text, text, integer, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lease_channel_connections(text, text, text, integer, integer, uuid) TO service_role;

DO $health$
DECLARE
  def text;
  grants_old text := 'c.relname IN (''stripe_credit_grants'', ''outbound_gate_canary'', ''visitor_resolve_jobs'', ''visitor_network_cache'', ''visitor_ip_cache'', ''appsumo_plan_config'', ''ai_coach_quota'', ''sent_mail_capture_cursors'', ''channel_sessions'', ''channel_proxies'', ''signup_human_passes'', ''blocked_signup_domains'')';
  grants_new text := 'c.relname IN (''stripe_credit_grants'', ''outbound_gate_canary'', ''visitor_resolve_jobs'', ''visitor_network_cache'', ''visitor_ip_cache'', ''appsumo_plan_config'', ''ai_coach_quota'', ''sent_mail_capture_cursors'', ''channel_sessions'', ''channel_proxies'', ''signup_human_passes'', ''blocked_signup_domains'', ''channel_worker_pools'')';
  rls_old text := 'c.relname IN (''stripe_credit_grants'',''outbound_gate_canary'',''visitor_resolve_jobs'',''visitor_network_cache'',''visitor_ip_cache'',''appsumo_plan_config'',''ai_coach_quota'',''sent_mail_capture_cursors'',''channel_sessions'',''channel_proxies'',''signup_human_passes'',''blocked_signup_domains'')';
  rls_new text := 'c.relname IN (''stripe_credit_grants'',''outbound_gate_canary'',''visitor_resolve_jobs'',''visitor_network_cache'',''visitor_ip_cache'',''appsumo_plan_config'',''ai_coach_quota'',''sent_mail_capture_cursors'',''channel_sessions'',''channel_proxies'',''signup_human_passes'',''blocked_signup_domains'',''channel_worker_pools'')';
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
      RAISE NOTICE 'API grant health list changed; channel_worker_pools not added';
    END IF;
  END IF;
  IF position(rls_new IN fixed) = 0 THEN
    IF position(rls_old IN fixed) > 0 THEN
      fixed := replace(fixed, rls_old, rls_new);
    ELSE
      RAISE NOTICE 'Access policy health list changed; channel_worker_pools not added';
    END IF;
  END IF;
  IF fixed <> def THEN
    EXECUTE fixed;
  END IF;
END
$health$;

INSERT INTO public.schema_contract (table_name, column_name, note) VALUES
('channel_worker_pools', 'pool', 'Gateway pool for every WhatsApp and LinkedIn account of this workspace; set by an admin, service role only')
ON CONFLICT (table_name, column_name) DO NOTHING;

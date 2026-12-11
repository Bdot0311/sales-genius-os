-- Multichannel outreach, phase 1, part one: the database.
--
-- See MULTICHANNEL_SPEC.md (decisions D1-D6). This migration adds:
--
--   channel_connections      one WhatsApp number or LinkedIn account per row,
--                            owned by the workspace owner, with limits, lease
--                            and proxy source (D2), worker pool (D4)
--   channel_sessions         encrypted session blobs (service role only)
--   channel_proxies          encrypted BYOP / managed proxies (service role only)
--   lead_channel_identities  the link from a WhatsApp number or LinkedIn
--                            profile to exactly one lead, with WhatsApp consent (D1)
--   channel_actions          outbox the gateway claims; one row per send
--   channel_messages         every WhatsApp / LinkedIn message, lead_id NOT NULL
--   lead_conversation_events one time-ordered view over email + channels
--
-- and wires a reply on any channel into the existing stop-on-reply path:
-- cancel_queued_sequence_mail now also cancels queued channel actions, and an
-- inbound channel message raises an agent event of its own kind.
--
-- Nothing here sends anything. The gateway and the edge functions that use
-- these tables arrive in later parts.

-- ---------------------------------------------------------------------------
-- Plan limits (D4). Mirrors CHANNEL_CONNECTION_LIMITS in
-- supabase/functions/_shared/plan-limits.ts; src/lib/multichannel.test.ts
-- checks the two agree. Explore is plan id 'free' and is email only.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.channel_connection_limit(p_owner uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE coalesce((SELECT s.plan FROM public.subscriptions s
                         WHERE s.user_id = p_owner
                         ORDER BY s.updated_at DESC NULLS LAST
                         LIMIT 1), 'free')
           WHEN 'starter' THEN 1
           WHEN 'growth'  THEN 3
           WHEN 'pro'     THEN 3
           WHEN 'elite'   THEN 3
           WHEN 'agency'  THEN 10
           ELSE 0
         END;
$$;
REVOKE ALL ON FUNCTION public.channel_connection_limit(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.channel_connection_limit(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- Proxies (D2): BYOP now, managed pool later, same table.
-- host/port/username/password are encrypted together (AES-256-GCM); the data
-- key is wrapped by a key held in Supabase Vault. See _shared/channel-crypto.ts.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.channel_proxies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,                                    -- NULL = OutReign managed pool
  source text NOT NULL CHECK (source IN ('byop', 'managed')),
  protocol text NOT NULL CHECK (protocol IN ('http', 'https', 'socks5')),
  label text,
  country_code text NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
  key_version integer NOT NULL,
  wrapped_dek bytea NOT NULL,
  ciphertext bytea NOT NULL,
  iv bytea NOT NULL,
  auth_tag bytea NOT NULL,
  host_hint text,
  sticky_session text,
  assigned_connection_id uuid UNIQUE,
  last_exit_ip inet,
  last_checked_at timestamptz,
  healthy boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT channel_proxies_owner_matches_source CHECK (
    (source = 'byop' AND user_id IS NOT NULL) OR source = 'managed'
  )
);

-- ---------------------------------------------------------------------------
-- Connections.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.channel_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,                           -- workspace owner
  connected_by uuid,                               -- team member who connected it
  channel text NOT NULL CHECK (channel IN ('whatsapp', 'linkedin')),
  provider text NOT NULL CHECK (provider IN ('baileys', 'playwright', 'whatsapp_cloud')),
  display_name text,
  external_account_id text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN (
    'pending', 'awaiting_qr', 'pending_verification', 'active', 'paused',
    'restricted', 'logged_out', 'error', 'disconnected')),
  status_detail text,
  verification_kind text CHECK (verification_kind IN ('email_pin', 'sms_pin', 'app_approval', 'captcha')),
  verification_expires_at timestamptz,
  qr_payload text,
  qr_expires_at timestamptz,
  sign_in_method text CHECK (sign_in_method IN ('qr', 'pairing_code', 'credentials', 'li_at')),
  timezone text NOT NULL DEFAULT 'America/New_York',
  working_hours jsonb NOT NULL DEFAULT '{"start":"09:00","end":"18:00","days":[1,2,3,4,5]}'::jsonb,
  daily_limits jsonb NOT NULL DEFAULT '{}'::jsonb,
  counters_date date,
  counters jsonb NOT NULL DEFAULT '{}'::jsonb,
  weekly_invites integer NOT NULL DEFAULT 0,
  weekly_invites_week date,
  warmup_started_at timestamptz,
  worker_pool text NOT NULL DEFAULT 'shared',
  worker_id text,
  lease_expires_at timestamptz,
  last_heartbeat_at timestamptz,
  proxy_id uuid REFERENCES public.channel_proxies(id) ON DELETE SET NULL,
  proxy_source text CHECK (proxy_source IN ('byop', 'managed')),
  risk_accepted_at timestamptz,
  risk_terms_version text,
  demo_seed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT channel_connections_account_key UNIQUE (user_id, channel, external_account_id),
  -- D3: no LinkedIn account without the risk acknowledgment.
  CONSTRAINT channel_connections_linkedin_risk CHECK (
    channel <> 'linkedin' OR risk_accepted_at IS NOT NULL
  ),
  CONSTRAINT channel_connections_proxy_source_set CHECK (
    proxy_id IS NULL OR proxy_source IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS channel_connections_owner_idx ON public.channel_connections (user_id, channel);
CREATE INDEX IF NOT EXISTS channel_connections_lease_idx ON public.channel_connections (worker_pool, lease_expires_at)
  WHERE status IN ('active', 'pending', 'awaiting_qr', 'pending_verification');

-- D4: plan limit enforced in the database as a backstop to channel-connect.
CREATE OR REPLACE FUNCTION public.channel_connections_enforce_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit integer;
  v_count integer;
BEGIN
  IF NEW.status = 'disconnected' OR coalesce(NEW.demo_seed, false) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status <> 'disconnected' THEN
    RETURN NEW;
  END IF;
  v_limit := public.channel_connection_limit(NEW.user_id);
  SELECT count(*) INTO v_count
    FROM public.channel_connections c
   WHERE c.user_id = NEW.user_id
     AND c.channel = NEW.channel
     AND c.status <> 'disconnected'
     AND c.id <> NEW.id
     AND NOT c.demo_seed;
  IF v_count >= v_limit THEN
    RAISE EXCEPTION 'channel_limit_reached: % allows % % connection(s)', 'this plan', v_limit, NEW.channel
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS channel_connections_limit ON public.channel_connections;
CREATE TRIGGER channel_connections_limit
  BEFORE INSERT OR UPDATE OF status ON public.channel_connections
  FOR EACH ROW EXECUTE FUNCTION public.channel_connections_enforce_limit();

CREATE OR REPLACE FUNCTION public.channel_connections_touch()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS channel_connections_touch ON public.channel_connections;
CREATE TRIGGER channel_connections_touch
  BEFORE UPDATE ON public.channel_connections
  FOR EACH ROW EXECUTE FUNCTION public.channel_connections_touch();

-- ---------------------------------------------------------------------------
-- Encrypted sessions: Baileys auth state / Playwright storageState.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.channel_sessions (
  connection_id uuid PRIMARY KEY REFERENCES public.channel_connections(id) ON DELETE CASCADE,
  key_version integer NOT NULL,
  wrapped_dek bytea NOT NULL,
  ciphertext bytea NOT NULL,
  iv bytea NOT NULL,
  auth_tag bytea NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Lead identities on other channels (the linking key) and WhatsApp consent (D1).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lead_channel_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('whatsapp', 'linkedin')),
  external_id text NOT NULL,
  linkedin_slug text,
  match_method text NOT NULL CHECK (match_method IN
    ('lead_field', 'identity', 'manual', 'auto_created', 'outbound_action')),
  consent_source text CHECK (consent_source IN ('inbound_first', 'form_opt_in', 'manual_approval')),
  consent_recorded_at timestamptz,
  consent_recorded_by uuid,
  consent_evidence text,
  connection_degree smallint,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lead_channel_identities_key UNIQUE (user_id, channel, external_id),
  CONSTRAINT lead_channel_identities_consent_whatsapp CHECK (consent_source IS NULL OR channel = 'whatsapp')
);
CREATE INDEX IF NOT EXISTS lead_channel_identities_lead_idx ON public.lead_channel_identities (lead_id);
CREATE INDEX IF NOT EXISTS lead_channel_identities_slug_idx ON public.lead_channel_identities (user_id, channel, linkedin_slug);

-- Backfill LinkedIn identities from leads that already hold a profile URL.
-- WhatsApp numbers are backfilled by the ingest code, which parses phone
-- numbers properly; SQL cannot.
INSERT INTO public.lead_channel_identities (user_id, lead_id, channel, external_id, linkedin_slug, match_method)
SELECT DISTINCT ON (l.user_id, slug) l.user_id, l.id, 'linkedin', slug, slug, 'lead_field'
  FROM (
    SELECT l.*, lower(substring(l.linkedin_url from '(?i)linkedin\.com/in/([^/?#]+)')) AS slug
      FROM public.leads l
     WHERE l.linkedin_url IS NOT NULL
       AND coalesce(l.demo_seed, false) = false
  ) l
 WHERE l.slug IS NOT NULL AND l.slug <> ''
 ORDER BY l.user_id, slug, l.created_at DESC
ON CONFLICT (user_id, channel, external_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Sequence steps get a channel. step_type stays the step's role.
-- ---------------------------------------------------------------------------
ALTER TABLE public.sequence_steps
  ADD COLUMN IF NOT EXISTS channel text NOT NULL DEFAULT 'email',
  ADD COLUMN IF NOT EXISTS channel_config jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.sequence_steps DROP CONSTRAINT IF EXISTS sequence_steps_channel_check;
ALTER TABLE public.sequence_steps ADD CONSTRAINT sequence_steps_channel_check
  CHECK (channel IN ('email', 'linkedin_connect', 'linkedin_dm', 'linkedin_profile_view', 'whatsapp'));
COMMENT ON COLUMN public.sequence_steps.channel IS
  'How the step is delivered. Role stays in step_type. Values live in supabase/functions/_shared/sequence-steps.ts (STEP_CHANNELS).';

-- ---------------------------------------------------------------------------
-- The action outbox the gateway claims.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.channel_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL REFERENCES public.channel_connections(id) ON DELETE CASCADE,
  enrollment_id uuid REFERENCES public.sequence_enrollments(id) ON DELETE SET NULL,
  sequence_id uuid REFERENCES public.email_sequences(id) ON DELETE SET NULL,
  sequence_step integer,
  kind text NOT NULL CHECK (kind IN
    ('whatsapp_message', 'linkedin_connect', 'linkedin_dm', 'linkedin_profile_view')),
  body_text text,
  source text NOT NULL CHECK (source IN ('sequence', 'agent', 'manual', 'inbox_reply')),
  approval_id uuid,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN
    ('draft', 'queued', 'claimed', 'sent', 'failed', 'cancelled', 'skipped')),
  run_after timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  claimed_by text,
  attempts integer NOT NULL DEFAULT 0,
  error_message text,
  completed_at timestamptz,
  external_message_id text,
  demo_seed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT channel_actions_step_once UNIQUE (enrollment_id, sequence_step)
);
CREATE INDEX IF NOT EXISTS channel_actions_due_idx ON public.channel_actions (connection_id, run_after)
  WHERE status = 'queued';
CREATE INDEX IF NOT EXISTS channel_actions_lead_idx ON public.channel_actions (lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS channel_actions_enrollment_idx ON public.channel_actions (enrollment_id)
  WHERE status IN ('queued', 'draft', 'claimed');

-- ---------------------------------------------------------------------------
-- Messages: the normalized inbox for WhatsApp and LinkedIn.
-- lead_id is NOT NULL on purpose: ingest always resolves or creates a lead.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.channel_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL REFERENCES public.channel_connections(id) ON DELETE CASCADE,
  identity_id uuid REFERENCES public.lead_channel_identities(id) ON DELETE SET NULL,
  channel text NOT NULL CHECK (channel IN ('whatsapp', 'linkedin')),
  direction text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  kind text NOT NULL DEFAULT 'message'
    CHECK (kind IN ('message', 'connection_request', 'connection_accepted', 'system')),
  external_thread_id text,
  external_message_id text NOT NULL,
  body_text text,
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
  action_id uuid REFERENCES public.channel_actions(id) ON DELETE SET NULL,
  read boolean NOT NULL DEFAULT false,
  classification text,
  delivered_at timestamptz,
  read_by_lead_at timestamptz,
  occurred_at timestamptz NOT NULL,
  demo_seed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT channel_messages_external_key UNIQUE (connection_id, external_message_id)
);
CREATE INDEX IF NOT EXISTS channel_messages_lead_idx ON public.channel_messages (lead_id, occurred_at);
CREATE INDEX IF NOT EXISTS channel_messages_inbox_idx ON public.channel_messages (user_id, direction, read, occurred_at DESC);

-- ---------------------------------------------------------------------------
-- Row level security.
-- Owners and their active team members read; only the service role writes,
-- apart from marking messages read. Sessions and proxies have no customer
-- policies or grants at all.
-- ---------------------------------------------------------------------------
ALTER TABLE public.channel_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_proxies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_channel_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.channel_sessions, public.channel_proxies FROM anon, authenticated;
GRANT ALL ON public.channel_sessions, public.channel_proxies TO service_role;

REVOKE ALL ON public.channel_connections, public.lead_channel_identities,
  public.channel_actions, public.channel_messages FROM anon, authenticated;
GRANT ALL ON public.channel_connections, public.lead_channel_identities,
  public.channel_actions, public.channel_messages TO service_role;

-- qr_payload and the lease columns stay server-side: customers read the
-- connection through a column list, never SELECT *.
GRANT SELECT (id, user_id, connected_by, channel, provider, display_name, status, status_detail,
  verification_kind, verification_expires_at, qr_payload, qr_expires_at, sign_in_method, timezone,
  working_hours, daily_limits, counters_date, counters, warmup_started_at, proxy_source,
  risk_accepted_at, created_at, updated_at, demo_seed)
  ON public.channel_connections TO authenticated;
GRANT SELECT ON public.lead_channel_identities, public.channel_actions, public.channel_messages TO authenticated;
GRANT UPDATE (read) ON public.channel_messages TO authenticated;

DROP POLICY IF EXISTS "Workspace reads channel connections" ON public.channel_connections;
CREATE POLICY "Workspace reads channel connections" ON public.channel_connections
  FOR SELECT TO authenticated USING (user_id = public.agent_mission_workspace_owner());
DROP POLICY IF EXISTS "Workspace reads lead channel identities" ON public.lead_channel_identities;
CREATE POLICY "Workspace reads lead channel identities" ON public.lead_channel_identities
  FOR SELECT TO authenticated USING (user_id = public.agent_mission_workspace_owner());
DROP POLICY IF EXISTS "Workspace reads channel actions" ON public.channel_actions;
CREATE POLICY "Workspace reads channel actions" ON public.channel_actions
  FOR SELECT TO authenticated USING (user_id = public.agent_mission_workspace_owner());
DROP POLICY IF EXISTS "Workspace reads channel messages" ON public.channel_messages;
CREATE POLICY "Workspace reads channel messages" ON public.channel_messages
  FOR SELECT TO authenticated USING (user_id = public.agent_mission_workspace_owner());
DROP POLICY IF EXISTS "Workspace marks channel messages read" ON public.channel_messages;
CREATE POLICY "Workspace marks channel messages read" ON public.channel_messages
  FOR UPDATE TO authenticated
  USING (user_id = public.agent_mission_workspace_owner())
  WITH CHECK (user_id = public.agent_mission_workspace_owner());

-- ---------------------------------------------------------------------------
-- Throttling (spec §4.3). Defaults and maxima mirror CHANNEL_ACTION_LIMITS in
-- supabase/functions/_shared/channel-limits.ts.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.channel_action_limit(p_connection_id uuid, p_kind text)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c public.channel_connections%ROWTYPE;
  v_default integer;
  v_max integer;
  v_wanted integer;
  v_ramp numeric;
BEGIN
  SELECT * INTO c FROM public.channel_connections WHERE id = p_connection_id;
  IF NOT FOUND THEN RETURN 0; END IF;
  SELECT d, m INTO v_default, v_max FROM (VALUES
    ('linkedin_connect', 15, 25),
    ('linkedin_dm', 40, 70),
    ('linkedin_profile_view', 50, 80),
    ('whatsapp_message', 15, 30)
  ) AS t(k, d, m) WHERE k = p_kind;
  IF v_default IS NULL THEN RETURN 0; END IF;
  v_wanted := least(v_max, greatest(0, coalesce((c.daily_limits ->> p_kind)::integer, v_default)));
  -- Warm-up: 30% on day one, +10% a day, full after a week.
  v_ramp := least(1.0, 0.3 + 0.1 * greatest(0, extract(day FROM now() - coalesce(c.warmup_started_at, now()))));
  RETURN greatest(1, floor(v_wanted * v_ramp))::integer;
END;
$$;

CREATE OR REPLACE FUNCTION public.channel_under_cap(p_connection_id uuid, p_kind text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c public.channel_connections%ROWTYPE;
  v_today date;
  v_used integer;
BEGIN
  SELECT * INTO c FROM public.channel_connections WHERE id = p_connection_id;
  IF NOT FOUND THEN RETURN false; END IF;
  v_today := (now() AT TIME ZONE c.timezone)::date;
  v_used := CASE WHEN c.counters_date = v_today THEN coalesce((c.counters ->> p_kind)::integer, 0) ELSE 0 END;
  IF v_used >= public.channel_action_limit(p_connection_id, p_kind) THEN
    RETURN false;
  END IF;
  -- LinkedIn's own weekly invitation ceiling.
  IF p_kind = 'linkedin_connect'
     AND c.weekly_invites_week = date_trunc('week', now() AT TIME ZONE c.timezone)::date
     AND c.weekly_invites >= 100 THEN
    RETURN false;
  END IF;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.channel_within_hours(p_connection_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c public.channel_connections%ROWTYPE;
  v_local timestamp;
  v_dow integer;
BEGIN
  SELECT * INTO c FROM public.channel_connections WHERE id = p_connection_id;
  IF NOT FOUND THEN RETURN false; END IF;
  v_local := now() AT TIME ZONE c.timezone;
  v_dow := extract(isodow FROM v_local)::integer;  -- 1 = Monday
  IF NOT (c.working_hours -> 'days') @> to_jsonb(v_dow) THEN
    RETURN false;
  END IF;
  RETURN v_local::time >= coalesce((c.working_hours ->> 'start')::time, '09:00')
     AND v_local::time <  coalesce((c.working_hours ->> 'end')::time, '18:00');
END;
$$;

-- Counts a performed action against today's and this week's caps.
CREATE OR REPLACE FUNCTION public.channel_record_action(p_connection_id uuid, p_kind text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tz text;
  v_today date;
  v_week date;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'channel_record_action is internal';
  END IF;
  SELECT timezone INTO v_tz FROM public.channel_connections WHERE id = p_connection_id;
  IF v_tz IS NULL THEN RETURN; END IF;
  v_today := (now() AT TIME ZONE v_tz)::date;
  v_week := date_trunc('week', now() AT TIME ZONE v_tz)::date;
  UPDATE public.channel_connections c
     SET counters = CASE WHEN c.counters_date = v_today
                         THEN jsonb_set(c.counters, ARRAY[p_kind],
                                        to_jsonb(coalesce((c.counters ->> p_kind)::integer, 0) + 1))
                         ELSE jsonb_build_object(p_kind, 1) END,
         counters_date = v_today,
         weekly_invites = CASE WHEN p_kind <> 'linkedin_connect' THEN c.weekly_invites
                               WHEN c.weekly_invites_week = v_week THEN c.weekly_invites + 1
                               ELSE 1 END,
         weekly_invites_week = CASE WHEN p_kind = 'linkedin_connect' THEN v_week ELSE c.weekly_invites_week END
   WHERE c.id = p_connection_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- WhatsApp consent gate (D1). Sequence and agent WhatsApp sends need
-- consent; inbox replies and the user's own manual sends do not.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.channel_action_has_consent(
  p_user_id uuid, p_lead_id uuid, p_kind text, p_source text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_kind <> 'whatsapp_message'
      OR p_source IN ('inbox_reply', 'manual')
      OR EXISTS (SELECT 1 FROM public.lead_channel_identities i
                  WHERE i.user_id = p_user_id
                    AND i.lead_id = p_lead_id
                    AND i.channel = 'whatsapp'
                    AND i.consent_source IS NOT NULL);
$$;

-- ---------------------------------------------------------------------------
-- The gateway's claim. Only actions on connections this worker leases, due,
-- inside working hours, under caps, with consent, on a still-active enrollment.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_channel_actions(p_worker_id text, p_limit integer DEFAULT 10)
RETURNS SETOF public.channel_actions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'claim_channel_actions is internal';
  END IF;

  -- Claims left behind by a crashed worker go back in the queue.
  UPDATE public.channel_actions
     SET status = 'queued', claimed_at = NULL, claimed_by = NULL
   WHERE status = 'claimed'
     AND claimed_at < now() - interval '15 minutes';

  RETURN QUERY
  WITH due AS (
    SELECT a.id
      FROM public.channel_actions a
      JOIN public.channel_connections c ON c.id = a.connection_id
     WHERE a.status = 'queued'
       AND a.run_after <= now()
       AND c.status = 'active'
       AND c.worker_id = p_worker_id
       AND c.lease_expires_at > now()
       AND public.channel_within_hours(c.id)
       AND public.channel_under_cap(c.id, a.kind)
       AND public.channel_action_has_consent(a.user_id, a.lead_id, a.kind, a.source)
       AND (a.enrollment_id IS NULL OR EXISTS (
             SELECT 1 FROM public.sequence_enrollments e
              WHERE e.id = a.enrollment_id AND e.status = 'active'))
     ORDER BY a.run_after
     LIMIT greatest(1, least(coalesce(p_limit, 10), 50))
     FOR UPDATE OF a SKIP LOCKED
  )
  UPDATE public.channel_actions a
     SET status = 'claimed', claimed_at = now(), claimed_by = p_worker_id, attempts = a.attempts + 1
    FROM due
   WHERE a.id = due.id
  RETURNING a.*;
END;
$$;

-- D6: the last check, after the human-delay jitter and right before sending.
CREATE OR REPLACE FUNCTION public.channel_action_still_sendable(p_action_id uuid, p_worker_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  a public.channel_actions%ROWTYPE;
  v_conn_status text;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'channel_action_still_sendable is internal';
  END IF;
  SELECT * INTO a FROM public.channel_actions WHERE id = p_action_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Action no longer exists');
  END IF;
  IF a.status <> 'claimed' OR a.claimed_by IS DISTINCT FROM p_worker_id THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Action is ' || a.status);
  END IF;
  SELECT status INTO v_conn_status FROM public.channel_connections WHERE id = a.connection_id;
  IF v_conn_status IS DISTINCT FROM 'active' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Connection is ' || coalesce(v_conn_status, 'gone'));
  END IF;
  IF a.enrollment_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.sequence_enrollments e WHERE e.id = a.enrollment_id AND e.status = 'active') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Sequence stopped for this lead');
  END IF;
  IF NOT public.channel_action_has_consent(a.user_id, a.lead_id, a.kind, a.source) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'No WhatsApp consent on file');
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.channel_action_limit(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.channel_under_cap(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.channel_within_hours(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.channel_record_action(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.channel_action_has_consent(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_channel_actions(text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.channel_action_still_sendable(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.channel_action_limit(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.channel_under_cap(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.channel_within_hours(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.channel_record_action(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.channel_action_has_consent(uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_channel_actions(text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.channel_action_still_sendable(uuid, text) TO service_role;

-- ---------------------------------------------------------------------------
-- A reply on any channel stops every channel.
-- apply_reply_to_sequence already calls this for every enrollment of the lead,
-- so extending it is enough: queued and drafted channel actions are cancelled
-- with the queued email.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_queued_sequence_mail(
  p_enrollment_id uuid,
  p_reason        text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer := 0;
  v_channel integer := 0;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'cancel_queued_sequence_mail is internal';
  END IF;

  UPDATE public.sent_emails
     SET status = 'cancelled',
         error_message = left(coalesce(p_reason, 'Sequence stopped'), 500)
   WHERE enrollment_id = p_enrollment_id
     AND status = 'scheduled';
  GET DIAGNOSTICS v_count = ROW_COUNT;

  -- 'claimed' is cancelled too; the gateway's last check
  -- (channel_action_still_sendable) refuses to send it.
  UPDATE public.channel_actions
     SET status = 'cancelled',
         error_message = left(coalesce(p_reason, 'Sequence stopped'), 500),
         completed_at = now()
   WHERE enrollment_id = p_enrollment_id
     AND status IN ('queued', 'draft', 'claimed');
  GET DIAGNOSTICS v_channel = ROW_COUNT;

  RETURN v_count + v_channel;
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_queued_sequence_mail(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_queued_sequence_mail(uuid, text) TO service_role;

-- ---------------------------------------------------------------------------
-- Inbound channel messages raise an agent event of their own kind, so the
-- existing reply_received handler (which reads reply_threads) is untouched.
-- ---------------------------------------------------------------------------
ALTER TABLE public.agent_events DROP CONSTRAINT IF EXISTS agent_events_kind_check;
ALTER TABLE public.agent_events ADD CONSTRAINT agent_events_kind_check
  CHECK (kind IN ('reply_received', 'bounce', 'deliverability_alert', 'channel_reply_received'));

CREATE OR REPLACE FUNCTION public.agent_event_from_channel_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF coalesce(NEW.demo_seed, false) OR NEW.direction <> 'inbound' OR NEW.kind <> 'message' THEN
    RETURN NEW;
  END IF;
  BEGIN
    INSERT INTO public.agent_events (user_id, kind, ref_id, payload, not_before)
    VALUES (NEW.user_id, 'channel_reply_received', NEW.id,
            jsonb_build_object('lead_id', NEW.lead_id, 'channel', NEW.channel,
                               'connection_id', NEW.connection_id),
            now() + interval '2 minutes')
    ON CONFLICT (kind, ref_id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'agent_event_from_channel_message: %', SQLERRM;
  END;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS channel_messages_agent_event ON public.channel_messages;
CREATE TRIGGER channel_messages_agent_event
  AFTER INSERT ON public.channel_messages
  FOR EACH ROW EXECUTE FUNCTION public.agent_event_from_channel_message();

-- ---------------------------------------------------------------------------
-- One time-ordered conversation per lead, every channel. Read by the inbox,
-- the lead timeline and _shared/lead-conversation.ts for the AI SDR.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.lead_conversation_events
WITH (security_invoker = true) AS
  SELECT s.user_id, s.lead_id, 'email'::text AS channel, 'outbound'::text AS direction,
         'message'::text AS kind, s.id AS source_id, 'sent_emails'::text AS source_table,
         coalesce(s.gmail_thread_id, s.reply_to_gmail_thread_id) AS thread_key,
         s.subject, s.body_text, coalesce(s.sent_at, s.created_at) AS occurred_at,
         true AS read
    FROM public.sent_emails s
   WHERE s.lead_id IS NOT NULL AND s.status = 'sent'
  UNION ALL
  SELECT r.user_id, r.lead_id, 'email', 'inbound', 'message', r.id, 'reply_threads',
         NULL, r.subject, r.reply_body, r.replied_at, r.read
    FROM public.reply_threads r
   WHERE r.lead_id IS NOT NULL
  UNION ALL
  SELECT m.user_id, m.lead_id, m.channel, m.direction, m.kind, m.id, 'channel_messages',
         m.external_thread_id, NULL, m.body_text, m.occurred_at, m.read
    FROM public.channel_messages m;
REVOKE ALL ON public.lead_conversation_events FROM anon;
GRANT SELECT ON public.lead_conversation_events TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Health: channel_sessions and channel_proxies are service-only on purpose
-- (RLS on, no policies, no client grants). Add them to the API-grants
-- allowlist so the daily health check doesn't report them as missing grants.
-- Unlike 0134 this never fails the migration: if the predicate has changed,
-- it leaves a notice and the health check will say so instead.
-- ---------------------------------------------------------------------------
DO $health$
DECLARE
  definition text;
  current_list text := 'c.relname IN (''stripe_credit_grants'', ''outbound_gate_canary'', ''visitor_resolve_jobs'', ''visitor_network_cache'', ''visitor_ip_cache'', ''appsumo_plan_config'', ''ai_coach_quota'', ''sent_mail_capture_cursors'')';
  with_channels text := 'c.relname IN (''stripe_credit_grants'', ''outbound_gate_canary'', ''visitor_resolve_jobs'', ''visitor_network_cache'', ''visitor_ip_cache'', ''appsumo_plan_config'', ''ai_coach_quota'', ''sent_mail_capture_cursors'', ''channel_sessions'', ''channel_proxies'')';
BEGIN
  IF to_regprocedure('public._system_health_checks()') IS NULL THEN
    RETURN;
  END IF;
  definition := pg_get_functiondef('public._system_health_checks()'::regprocedure);
  IF position(with_channels IN definition) > 0 THEN
    RETURN;
  END IF;
  IF position(current_list IN definition) = 0 THEN
    RAISE NOTICE 'API grant health predicate changed; channel tables not added to its allowlist';
    RETURN;
  END IF;
  EXECUTE replace(definition, current_list, with_channels);
END;
$health$;

INSERT INTO public.schema_contract (table_name, column_name, note) VALUES
('channel_connections', 'status', 'pending, awaiting_qr, pending_verification, active, paused, restricted, logged_out, error or disconnected'),
('channel_connections', 'proxy_source', 'byop or managed (D2); NULL when no proxy is used'),
('channel_connections', 'worker_pool', 'Gateway pool that may lease this connection; shared unless Agency is given a dedicated pool'),
('lead_channel_identities', 'consent_source', 'WhatsApp only: inbound_first, form_opt_in or manual_approval. NULL blocks sequence WhatsApp steps (D1)'),
('channel_actions', 'source', 'sequence, agent, manual or inbox_reply; inbox_reply and manual skip the WhatsApp consent gate'),
('channel_actions', 'status', 'draft, queued, claimed, sent, failed, cancelled or skipped'),
('channel_messages', 'lead_id', 'Always set: ingest resolves or creates the lead before inserting')
ON CONFLICT (table_name, column_name) DO NOTHING;

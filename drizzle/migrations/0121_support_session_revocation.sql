-- Mirrored to supabase/migrations/20261208153000_support_session_revocation.sql.
--
-- A support sign-in is a real GoTrue session for the customer. Revoking the
-- grant, completing it, or letting it expire has to kill that session on the
-- server. The browser's setTimeout cannot: the refresh token keeps renewing
-- after the tab is gone.
--
-- The session id from the issued access token is stored on the audit row.
-- Revoke and complete delete that session (and its refresh tokens) in the
-- same transaction as the grant update. Expiry is sessions.not_after, which
-- GoTrue refuses to refresh past (Session.CheckValidity → SessionPastNotAfter),
-- and support_auth_session_state deletes the row when a live check finds the
-- grant already over. A customer's own sessions are never in this column, so
-- they are not deleted.
--
-- Additive: one nullable column, new functions, one trigger. Existing grant
-- rows and events are unchanged.

ALTER TABLE public.support_access_events
  ADD COLUMN IF NOT EXISTS auth_session_id uuid;

COMMENT ON COLUMN public.support_access_events.auth_session_id IS
  'GoTrue auth.sessions id created for this support sign-in. Null on events that are not sign-ins. Deleted with the grant; the audit row keeps the id.';

CREATE UNIQUE INDEX IF NOT EXISTS support_access_events_auth_session_id_idx
  ON public.support_access_events (auth_session_id)
  WHERE auth_session_id IS NOT NULL;

-- Deletes one recorded support session. Refuses any id that is not on an
-- audit row, so it cannot be pointed at a customer's own login.
CREATE OR REPLACE FUNCTION public.delete_recorded_support_session(p_session_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF p_session_id IS NULL THEN
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.support_access_events e WHERE e.auth_session_id = p_session_id
  ) THEN
    RETURN;
  END IF;
  IF to_regclass('auth.sessions') IS NULL THEN
    RAISE EXCEPTION 'support session revocation needs auth.sessions';
  END IF;
  IF to_regclass('auth.refresh_tokens') IS NOT NULL THEN
    DELETE FROM auth.refresh_tokens WHERE session_id = p_session_id;
  END IF;
  IF to_regclass('auth.mfa_amr_claims') IS NOT NULL THEN
    DELETE FROM auth.mfa_amr_claims WHERE session_id = p_session_id;
  END IF;
  DELETE FROM auth.sessions WHERE id = p_session_id;
END;
$$;

-- A session we just minted is unusable past a minute until attach extends it
-- to the grant expiry. A crash between verify and attach cannot leave a
-- refresh token that outlives the grant.
CREATE OR REPLACE FUNCTION public.pin_new_auth_session(p_session_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  pinned int;
BEGIN
  IF p_session_id IS NULL OR p_user_id IS NULL THEN
    RETURN false;
  END IF;
  IF to_regclass('auth.sessions') IS NULL THEN
    RETURN false;
  END IF;
  UPDATE auth.sessions
     SET not_after = now() + interval '60 seconds'
   WHERE id = p_session_id
     AND user_id = p_user_id
     AND created_at > now() - interval '2 minutes'
     AND (not_after IS NULL OR not_after > now() + interval '60 seconds');
  GET DIAGNOSTICS pinned = ROW_COUNT;
  RETURN pinned > 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.attach_support_auth_session(p_event_id uuid, p_session_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_user uuid;
  v_expires timestamptz;
  v_live boolean;
BEGIN
  IF p_event_id IS NULL OR p_session_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT g.user_id,
         g.expires_at,
         (g.revoked_at IS NULL AND g.completed_at IS NULL AND g.expires_at > now())
    INTO v_user, v_expires, v_live
    FROM public.support_access_events e
    JOIN public.support_access_grants g ON g.id = e.grant_id
   WHERE e.id = p_event_id
     AND e.auth_session_id IS NULL
   FOR UPDATE OF e;

  IF NOT FOUND OR v_live IS NOT TRUE THEN
    RETURN false;
  END IF;

  -- The minted session has to be the customer's, not some other account.
  IF NOT EXISTS (
    SELECT 1 FROM auth.sessions s
     WHERE s.id = p_session_id AND s.user_id = v_user
  ) THEN
    RETURN false;
  END IF;

  BEGIN
    UPDATE public.support_access_events
       SET auth_session_id = p_session_id
     WHERE id = p_event_id
       AND auth_session_id IS NULL;
    IF NOT FOUND THEN
      RETURN false;
    END IF;
  EXCEPTION WHEN unique_violation THEN
    RETURN false;
  END;

  UPDATE auth.sessions
     SET not_after = v_expires
   WHERE id = p_session_id
     AND user_id = v_user;
  IF NOT FOUND THEN
    UPDATE public.support_access_events SET auth_session_id = NULL WHERE id = p_event_id;
    RETURN false;
  END IF;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_support_auth_session(p_session_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF p_session_id IS NULL THEN
    RETURN false;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.support_access_events e WHERE e.auth_session_id = p_session_id
  ) THEN
    RETURN false;
  END IF;
  PERFORM public.delete_recorded_support_session(p_session_id);
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_support_sessions_for_grant(p_grant_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  sid uuid;
  n integer := 0;
BEGIN
  IF p_grant_id IS NULL THEN
    RETURN 0;
  END IF;
  FOR sid IN
    SELECT e.auth_session_id
      FROM public.support_access_events e
     WHERE e.grant_id = p_grant_id
       AND e.auth_session_id IS NOT NULL
  LOOP
    PERFORM public.delete_recorded_support_session(sid);
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$$;

-- Called with the service role after the caller's JWT has been verified.
-- The session id comes from that token, not from a client argument the
-- function itself trusts: the edge function is what reads the claim.
-- A dead grant deletes the session here, so a closed tab is not required.
CREATE OR REPLACE FUNCTION public.support_auth_session_state(p_session_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_grant uuid;
  v_user uuid;
  v_expires timestamptz;
  v_revoked timestamptz;
  v_completed timestamptz;
BEGIN
  IF p_session_id IS NULL THEN
    RETURN jsonb_build_object('support', false);
  END IF;

  SELECT e.grant_id, g.user_id, g.expires_at, g.revoked_at, g.completed_at
    INTO v_grant, v_user, v_expires, v_revoked, v_completed
    FROM public.support_access_events e
    JOIN public.support_access_grants g ON g.id = e.grant_id
   WHERE e.auth_session_id = p_session_id
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('support', false);
  END IF;

  IF v_revoked IS NOT NULL OR v_completed IS NOT NULL OR v_expires <= now() THEN
    PERFORM public.delete_recorded_support_session(p_session_id);
    RETURN jsonb_build_object('support', true, 'live', false);
  END IF;

  UPDATE auth.sessions
     SET not_after = v_expires
   WHERE id = p_session_id
     AND (not_after IS NULL OR not_after IS DISTINCT FROM v_expires);

  RETURN jsonb_build_object(
    'support', true,
    'live', true,
    'grantId', v_grant,
    'customerId', v_user,
    'expiresAt', v_expires,
    'sessionId', p_session_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_support_sessions_on_grant_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RETURN NEW;
  END IF;

  IF (NEW.revoked_at IS NOT NULL AND OLD.revoked_at IS NULL)
     OR (NEW.completed_at IS NOT NULL AND OLD.completed_at IS NULL)
     OR (NEW.expires_at <= now() AND OLD.expires_at IS DISTINCT FROM NEW.expires_at)
  THEN
    PERFORM public.revoke_support_sessions_for_grant(NEW.id);
  ELSIF NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    UPDATE auth.sessions s
       SET not_after = NEW.expires_at
      FROM public.support_access_events e
     WHERE e.grant_id = NEW.id
       AND e.auth_session_id = s.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS support_grant_revoke_sessions ON public.support_access_grants;
CREATE TRIGGER support_grant_revoke_sessions
  AFTER UPDATE ON public.support_access_grants
  FOR EACH ROW
  EXECUTE FUNCTION public.revoke_support_sessions_on_grant_change();

REVOKE ALL ON FUNCTION public.delete_recorded_support_session(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pin_new_auth_session(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.attach_support_auth_session(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.revoke_support_auth_session(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.revoke_support_sessions_for_grant(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.support_auth_session_state(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.revoke_support_sessions_on_grant_change() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.pin_new_auth_session(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.attach_support_auth_session(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.revoke_support_auth_session(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.support_auth_session_state(uuid) TO service_role;

-- Mirrored to supabase/migrations/20261130183000_active_sequence_limit.sql.
--
-- The active-sequence allowance lived only in the browser. AiSequenceBuilder
-- and SequencesList count email_sequences where status = 'active' for the
-- signed-in user and compare that to PLAN_FEATURES.activeSequences. A direct
-- insert, or two builds that both read "one slot left", both wrote. The
-- allowance is per owner (user_id), which is the same set the page counts.
--
-- The numbers below are that table. SQL cannot import it, so
-- src/lib/active-sequence-limit.test.ts fails when the two disagree. -1 is
-- unlimited (pro, agency, and the legacy elite id, which every other plan
-- path treats as pro). Anything else, including a missing subscription, is
-- the free allowance of zero: an unknown plan is a reason to refuse, not a
-- reason to skip the cap.
--
-- The lock is taken before the count and held to the end of the transaction,
-- the same shape as claim_ai_coach_message and claim_visitor_rule_run. The
-- next insert waits, then sees this one. service_role is not a way around it:
-- those functions still enforce the number when the service role calls them,
-- and an edge function writing an active sequence for a customer is the same
-- write. An admin owner is unlimited, which is what the page already does
-- with isAdmin. has_role is named only when it exists, so a database without
-- the role table still enforces the plan.

CREATE OR REPLACE FUNCTION public.active_sequence_limit(p_plan text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE COALESCE(p_plan, 'free')
    WHEN 'free' THEN 0
    WHEN 'starter' THEN 1
    WHEN 'growth' THEN 3
    WHEN 'pro' THEN -1
    WHEN 'elite' THEN -1
    WHEN 'agency' THEN -1
    ELSE 0
  END;
$$;

REVOKE ALL ON FUNCTION public.active_sequence_limit(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.active_sequence_limit(text) TO service_role;

CREATE OR REPLACE FUNCTION public.enforce_active_sequence_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plan text;
  v_limit integer;
  v_active integer;
  v_admin boolean := false;
BEGIN
  -- Already active, or not becoming active. A rename, a pause, and a draft
  -- insert do not take a slot. The trigger is also limited to status, so a
  -- name edit never reaches here; the status check covers an update that
  -- sets status = 'active' on a row that already is.
  IF NEW.status IS DISTINCT FROM 'active' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IS NOT DISTINCT FROM 'active' THEN
    RETURN NEW;
  END IF;

  -- AI SDR per-lead follow-ups (is_agent_followup) are agent plumbing, not
  -- user campaigns: they neither take a slot nor get refused one.
  IF COALESCE(to_jsonb(NEW)->>'is_agent_followup', 'false')::boolean THEN
    RETURN NEW;
  END IF;

  -- The page treats an admin as unlimited. Skip the lookup when the role
  -- helper is not installed (a local test database, or a database that has
  -- not created app_role yet) rather than failing every activation.
  IF to_regtype('public.app_role') IS NOT NULL
     AND to_regprocedure('public.has_role(uuid, public.app_role)') IS NOT NULL THEN
    EXECUTE 'SELECT public.has_role($1, ''admin''::public.app_role)'
      INTO v_admin
      USING NEW.user_id;
    IF COALESCE(v_admin, false) THEN
      RETURN NEW;
    END IF;
  END IF;

  -- One lock per owner. Two activations of the same account wait here; two
  -- different accounts do not.
  PERFORM pg_advisory_xact_lock(hashtextextended('active-sequences:' || NEW.user_id::text, 0));

  SELECT s.plan::text
    INTO v_plan
    FROM public.subscriptions s
   WHERE s.user_id = NEW.user_id
   LIMIT 1;

  v_limit := public.active_sequence_limit(v_plan);
  IF v_limit < 0 THEN
    RETURN NEW;
  END IF;

  -- Rows this statement already inserted are visible, so one insert of many
  -- active sequences cannot slip past a limit of one. The row in hand is not
  -- in the table yet.
  SELECT count(*)::integer
    INTO v_active
    FROM public.email_sequences
   WHERE user_id = NEW.user_id
     AND status = 'active'
     AND NOT COALESCE((to_jsonb(email_sequences)->>'is_agent_followup')::boolean, false)
     AND id IS DISTINCT FROM NEW.id;

  IF v_active >= v_limit THEN
    RAISE EXCEPTION 'ACTIVE_SEQUENCE_LIMIT limit=%', v_limit
      USING ERRCODE = 'P0401',
            DETAIL = format('ACTIVE_SEQUENCE_LIMIT limit=%s', v_limit),
            HINT = 'Pause an active sequence or upgrade to add another.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_active_sequence_limit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_active_sequence_limit() TO service_role;

DROP TRIGGER IF EXISTS enforce_active_sequence_limit ON public.email_sequences;
CREATE TRIGGER enforce_active_sequence_limit
  BEFORE INSERT OR UPDATE OF status
  ON public.email_sequences
  FOR EACH ROW
  WHEN (NEW.status = 'active')
  EXECUTE FUNCTION public.enforce_active_sequence_limit();

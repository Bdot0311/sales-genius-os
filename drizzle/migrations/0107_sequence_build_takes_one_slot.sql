-- Mirrored to supabase/migrations/20261204200000_sequence_build_takes_one_slot.sql.
--
-- Since #389 the AI sequence builder writes one sequence per prospect, and
-- since #391 the database caps active sequences per plan. Together they
-- mean a Starter account (one active sequence) can AI-sequence exactly one
-- prospect: a build for ten people is ten active rows and the cap refuses
-- the second. The allowance was meant to count campaigns, and one build is
-- one campaign, so the sequences a build writes now share a build_id and
-- take one slot between them.
--
-- What keeps build_id from being a way around the cap:
--   * Membership is fixed when the rows are written. A row only joins a
--     build that was inserted in the same transaction (the builder writes
--     all of a build's rows in one statement), and build_id cannot be
--     changed afterwards. So an existing build cannot absorb a new campaign
--     later on.
--   * A build is still a slot. The first row of a new build is counted and
--     refused like any other activation when the plan is full.
--   * Resuming one sequence of a build whose other members are still active
--     is free, because the build already holds its slot. Resuming a build
--     whose members are all paused takes a slot again.
-- Rows written before this migration have no build_id and count one each,
-- exactly as before.

ALTER TABLE public.email_sequences ADD COLUMN IF NOT EXISTS build_id uuid;

COMMENT ON COLUMN public.email_sequences.build_id IS
  'Shared by the per-prospect sequences one AI build wrote. The active-sequence allowance counts a build once.';

CREATE INDEX IF NOT EXISTS idx_email_sequences_user_build
  ON public.email_sequences (user_id, build_id)
  WHERE build_id IS NOT NULL;

-- build_id is set once, on insert.
CREATE OR REPLACE FUNCTION public.keep_sequence_build_id()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.build_id := OLD.build_id;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.keep_sequence_build_id() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS a_keep_sequence_build_id ON public.email_sequences;
CREATE TRIGGER a_keep_sequence_build_id
  BEFORE UPDATE OF build_id
  ON public.email_sequences
  FOR EACH ROW
  WHEN (NEW.build_id IS DISTINCT FROM OLD.build_id)
  EXECUTE FUNCTION public.keep_sequence_build_id();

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
  v_xact xid := (pg_current_xact_id()::text::bigint % 4294967296)::text::xid;
BEGIN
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

  IF to_regtype('public.app_role') IS NOT NULL
     AND to_regprocedure('public.has_role(uuid, public.app_role)') IS NOT NULL THEN
    EXECUTE 'SELECT public.has_role($1, ''admin''::public.app_role)'
      INTO v_admin
      USING NEW.user_id;
    IF COALESCE(v_admin, false) THEN
      RETURN NEW;
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('active-sequences:' || NEW.user_id::text, 0));

  -- A row joining a build that is already active shares its slot. On insert
  -- the other member has to be one this transaction wrote, so a build can
  -- only be formed in one go; on update the membership was already fixed.
  IF NEW.build_id IS NOT NULL AND EXISTS (
    SELECT 1
      FROM public.email_sequences s
     WHERE s.user_id = NEW.user_id
       AND s.build_id = NEW.build_id
       AND s.status = 'active'
       AND s.id IS DISTINCT FROM NEW.id
       AND (TG_OP = 'UPDATE' OR s.xmin = v_xact)
  ) THEN
    RETURN NEW;
  END IF;

  SELECT s.plan::text
    INTO v_plan
    FROM public.subscriptions s
   WHERE s.user_id = NEW.user_id
   LIMIT 1;

  v_limit := public.active_sequence_limit(v_plan);
  IF v_limit < 0 THEN
    RETURN NEW;
  END IF;

  -- One slot per build, one per sequence written outside a build.
  SELECT count(DISTINCT COALESCE(e.build_id, e.id))::integer
    INTO v_active
    FROM public.email_sequences e
   WHERE e.user_id = NEW.user_id
     AND e.status = 'active'
     AND NOT COALESCE((to_jsonb(e)->>'is_agent_followup')::boolean, false)
     AND e.id IS DISTINCT FROM NEW.id;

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

INSERT INTO public.schema_contract (table_name, column_name, note)
VALUES ('email_sequences', 'build_id', 'Shared by the sequences one AI build wrote; the active-sequence cap counts a build once')
ON CONFLICT (table_name, column_name) DO NOTHING;

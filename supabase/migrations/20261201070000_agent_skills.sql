-- Agent Skills: premade skills on every plan, custom ones capped per plan.
--
-- A skill is instruction text a user invokes by name, the way `/skill` works
-- in a coding agent. The premade ones are bundled in
-- _shared/skills.generated.ts and need no table: they are the same for
-- everyone and are compiled from .claude/skills. This table is only the
-- custom ones an owner writes.
--
-- Mirrored to drizzle/migrations/0088_agent_skills.sql. Both streams, because
-- a column that exists in one and not the other is what left is_agent_followup
-- missing from the live database while the bundle already filtered on it.

CREATE TABLE IF NOT EXISTS public.agent_skills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  slug text NOT NULL,
  name text NOT NULL,
  description text,
  body text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  -- Matches isValidSlug in _shared/agent-skills.ts. Two to sixty-four
  -- characters, no leading or trailing hyphen, because "/-foo" and "/foo-"
  -- are ambiguous to the mention parser.
  CONSTRAINT agent_skills_slug_format CHECK (slug ~ '^[a-z0-9][a-z0-9-]{0,62}[a-z0-9]$'),

  -- The premade names are reserved. Resolution needs no precedence rule if a
  -- row can never carry one of these, and either precedence would surprise
  -- someone: an owner who writes "objection-replies" either silently
  -- overrides a bundled framework or is silently ignored.
  -- src/lib/agent-skills.test.ts fails when this list and PREMADE_SLUGS
  -- disagree, the same way the plan numbers below are held to PLAN_FEATURES.
  CONSTRAINT agent_skills_slug_not_reserved CHECK (slug NOT IN (
    'anti-ai-slop-writing', 'b2b-cold-email-copywriting', 'cold-email-4-sequence',
    'cold-email-strategist', 'cold-email-templates-34', 'email-writing-frameworks',
    'frontal-messaging-templates', 'objection-replies', 'outreach-messaging',
    'six-email-sequence'
  )),

  CONSTRAINT agent_skills_name_len CHECK (char_length(name) BETWEEN 1 AND 120),
  -- A body has to fit in a prompt beside the lead data the request is about.
  -- 20k characters is longer than any bundled skill and still leaves room.
  CONSTRAINT agent_skills_body_len CHECK (char_length(body) BETWEEN 1 AND 20000)
);

CREATE UNIQUE INDEX IF NOT EXISTS agent_skills_owner_slug
  ON public.agent_skills (user_id, slug);
CREATE INDEX IF NOT EXISTS agent_skills_owner_enabled
  ON public.agent_skills (user_id) WHERE enabled;

CREATE OR REPLACE FUNCTION public.agent_skills_touch()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS agent_skills_touch ON public.agent_skills;
CREATE TRIGGER agent_skills_touch BEFORE UPDATE ON public.agent_skills
  FOR EACH ROW EXECUTE FUNCTION public.agent_skills_touch();

-- Workspace owner: the team owner when this user is an active member, else
-- themselves. Named for this feature, like agent_mission_workspace_owner and
-- visitor_workspace_owner, rather than refactoring two live RLS paths onto a
-- shared helper as a side effect of adding a table.
CREATE OR REPLACE FUNCTION public.agent_skills_workspace_owner()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  owner uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;
  IF to_regclass('public.team_members') IS NOT NULL THEN
    EXECUTE $q$
      SELECT team_owner_id FROM public.team_members
       WHERE member_user_id = $1 AND status = 'active' LIMIT 1
    $q$ INTO owner USING auth.uid();
  END IF;
  RETURN COALESCE(owner, auth.uid());
END;
$$;

-- The allowance, as PLAN_FEATURES.customSkills states it. SQL cannot import
-- that table, so src/lib/agent-skills.test.ts fails when the two disagree.
-- -1 is unlimited. The legacy "elite" id is pro, as every other plan path
-- treats it. An unknown plan is a reason to refuse, not to skip the cap.
CREATE OR REPLACE FUNCTION public.custom_skill_limit(p_plan text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE COALESCE(p_plan, 'free')
    WHEN 'free' THEN 0
    WHEN 'starter' THEN 3
    WHEN 'growth' THEN 10
    WHEN 'pro' THEN -1
    WHEN 'elite' THEN -1
    WHEN 'agency' THEN -1
    ELSE 0
  END;
$$;

REVOKE ALL ON FUNCTION public.custom_skill_limit(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.custom_skill_limit(text) TO service_role;

-- The cap in the database, not only in the page. Same shape as
-- enforce_active_sequence_limit: the lock is taken before the count and held
-- to the end of the transaction, so two inserts of the same account wait
-- rather than both reading "one slot left". service_role is not a way around
-- it, because an edge function writing a skill for a customer is the same
-- write. An admin owner is unlimited, which is what the page does.
CREATE OR REPLACE FUNCTION public.enforce_custom_skill_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plan text;
  v_limit integer;
  v_count integer;
  v_admin boolean := false;
BEGIN
  IF to_regtype('public.app_role') IS NOT NULL
     AND to_regprocedure('public.has_role(uuid, public.app_role)') IS NOT NULL THEN
    EXECUTE 'SELECT public.has_role($1, ''admin''::public.app_role)'
      INTO v_admin USING NEW.user_id;
    IF COALESCE(v_admin, false) THEN
      RETURN NEW;
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('custom-skills:' || NEW.user_id::text, 0));

  SELECT s.plan::text INTO v_plan
    FROM public.subscriptions s WHERE s.user_id = NEW.user_id LIMIT 1;

  v_limit := public.custom_skill_limit(v_plan);
  IF v_limit < 0 THEN
    RETURN NEW;
  END IF;

  SELECT count(*)::integer INTO v_count
    FROM public.agent_skills
   WHERE user_id = NEW.user_id AND id IS DISTINCT FROM NEW.id;

  IF v_count >= v_limit THEN
    RAISE EXCEPTION 'CUSTOM_SKILL_LIMIT limit=%', v_limit
      USING ERRCODE = 'P0402',
            DETAIL = format('CUSTOM_SKILL_LIMIT limit=%s', v_limit),
            HINT = 'Delete a custom skill or upgrade to write another.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_custom_skill_limit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_custom_skill_limit() TO service_role;

-- INSERT only. An edit of an existing skill does not consume a slot, and
-- counting it would refuse a rename once an owner is at the cap.
DROP TRIGGER IF EXISTS enforce_custom_skill_limit ON public.agent_skills;
CREATE TRIGGER enforce_custom_skill_limit
  BEFORE INSERT ON public.agent_skills
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_custom_skill_limit();

ALTER TABLE public.agent_skills ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS agent_skills_rw ON public.agent_skills;
CREATE POLICY agent_skills_rw ON public.agent_skills
  FOR ALL TO authenticated
  USING (user_id = public.agent_skills_workspace_owner())
  WITH CHECK (user_id = public.agent_skills_workspace_owner());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.agent_skills TO authenticated, service_role;

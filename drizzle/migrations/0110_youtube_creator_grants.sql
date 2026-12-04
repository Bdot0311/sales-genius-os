-- YouTube creator search is off for every workspace until an admin turns it
-- on for one.
--
-- Mirrored to supabase/migrations/20261204230000_youtube_creator_grants.sql.
--
-- The same per-workspace grant as agent_mission_grants and
-- visitor_workspace_grants: one row per workspace owner, and the search
-- answers only while that row is enabled. A teammate is covered by their
-- team owner's row. The youtube-creators edge function reads and writes this
-- table with the service role, so the admin card and the Leads tab need no
-- client types for it; the policies below are the backstop for a direct
-- call. The search spends the owner's own YouTube Data API quota, which is
-- why it is granted one workspace at a time rather than put on a plan.

CREATE TABLE IF NOT EXISTS public.youtube_creator_grants (
  user_id uuid PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  enabled_by uuid,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON public.youtube_creator_grants FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.youtube_creator_grants TO authenticated;
GRANT ALL ON public.youtube_creator_grants TO service_role;
ALTER TABLE public.youtube_creator_grants ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.youtube_creator_grants_touch()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS youtube_creator_grants_touch ON public.youtube_creator_grants;
CREATE TRIGGER youtube_creator_grants_touch BEFORE UPDATE ON public.youtube_creator_grants
  FOR EACH ROW EXECUTE FUNCTION public.youtube_creator_grants_touch();

-- Workspace owner: the team owner when this user is an active member, else
-- themselves. Named for this feature, like agent_mission_workspace_owner.
CREATE OR REPLACE FUNCTION public.youtube_creator_workspace_owner()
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

REVOKE ALL ON FUNCTION public.youtube_creator_workspace_owner() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.youtube_creator_workspace_owner() TO authenticated, service_role;

-- A workspace can see its own grant; only an admin can change one.
DROP POLICY IF EXISTS youtube_creator_grants_select ON public.youtube_creator_grants;
CREATE POLICY youtube_creator_grants_select ON public.youtube_creator_grants
  FOR SELECT TO authenticated
  USING (user_id = public.youtube_creator_workspace_owner());

DO $admin$
BEGIN
  IF to_regprocedure('public.has_role(uuid, public.app_role)') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS youtube_creator_grants_admin ON public.youtube_creator_grants';
    EXECUTE $p$
      CREATE POLICY youtube_creator_grants_admin ON public.youtube_creator_grants
        FOR ALL TO authenticated
        USING (public.has_role(auth.uid(), 'admin'))
        WITH CHECK (public.has_role(auth.uid(), 'admin'))
    $p$;
  END IF;
END
$admin$;

-- A custom skill is private to the person who wrote it.
--
-- Mirrored to supabase/migrations/20261204220000_custom_skills_creator_only.sql.
--
-- 0090 let every active invited teammate read, rewrite and delete the team
-- owner's custom skills, because its row policy compared user_id with
-- agent_skills_workspace_owner(): the team owner when the caller is an
-- active member, else the caller. The page and the agent never relied on
-- that. agent-skills and agent-chat already list, save, delete and invoke
-- only rows whose user_id is the signed-in user. The wider policy was only
-- reachable by calling the table directly with a teammate's sign-in, and it
-- let that teammate change instructions the owner's agent follows.
--
-- The rule is now the one the product states: premade skills are bundled in
-- the edge functions and the same for everyone, and a custom skill is seen,
-- edited, deleted and used only by the user who created it. Nobody else in
-- the workspace, owner included, can reach it.
--
-- Existing rows keep their user_id, which every save path has always set to
-- the writer, so no skill changes hands. agent_skills_workspace_owner() is
-- left installed and unused rather than dropped, so a database that still
-- runs an older copy of a function that names it does not fail.

DROP POLICY IF EXISTS agent_skills_rw ON public.agent_skills;
DROP POLICY IF EXISTS agent_skills_creator_only ON public.agent_skills;
CREATE POLICY agent_skills_creator_only ON public.agent_skills
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

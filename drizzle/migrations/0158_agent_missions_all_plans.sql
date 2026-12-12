-- Agent missions for every plan (his call, Dec 11 2026): no per-workspace
-- admin grant any more. The agentMissions feature flag stays as the kill
-- switch, and each plan's own caps still apply in the runner (leads a day,
-- auto-send from Starter up; agent-mission-logic.ts PLAN_AGENT_CAPS).
-- agent_mission_grants is left in place, unused, so nothing is lost.
CREATE OR REPLACE FUNCTION public.agent_missions_enabled()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  owner uuid;
  flag boolean := false;
BEGIN
  owner := public.agent_mission_workspace_owner();
  IF owner IS NULL OR to_regclass('public.feature_flags') IS NULL THEN
    RETURN false;
  END IF;
  SELECT coalesce(is_enabled, false) INTO flag FROM public.feature_flags WHERE name = 'agentMissions';
  RETURN coalesce(flag, false);
END;
$$;

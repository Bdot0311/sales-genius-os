-- Mirrored to supabase/migrations/20261208160000_agent_teams.sql.
--
-- Agent teams: on plans with more than one agent build, one agent can lead
-- and the others report to it. The lead hands an employee a task with
-- delegate_to_agent; the employee works in its own chat thread, and its
-- report is posted back into the lead's thread so the lead keeps the context.
--
-- Additive: two nullable columns and one table. Existing agents and threads
-- are unchanged (no agent reports to anyone until the owner sets it).

ALTER TABLE public.agent_configs
  ADD COLUMN IF NOT EXISTS reports_to uuid REFERENCES public.agent_configs(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.agent_configs.reports_to IS
  'Lead agent this build works for. Null for a lead or a standalone agent. One level only: a lead never reports to anyone.';

CREATE INDEX IF NOT EXISTS agent_configs_reports_to_idx
  ON public.agent_configs (reports_to) WHERE reports_to IS NOT NULL;

-- One level, same owner, never itself, and a lead cannot become an employee.
CREATE OR REPLACE FUNCTION public.check_agent_reports_to()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  lead_row record;
BEGIN
  IF NEW.reports_to IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.reports_to = NEW.id THEN
    RAISE EXCEPTION 'An agent cannot report to itself';
  END IF;
  SELECT id, user_id, reports_to INTO lead_row
    FROM public.agent_configs WHERE id = NEW.reports_to;
  IF lead_row.id IS NULL OR lead_row.user_id <> NEW.user_id THEN
    RAISE EXCEPTION 'Lead agent not found';
  END IF;
  IF lead_row.reports_to IS NOT NULL THEN
    RAISE EXCEPTION 'That agent already reports to another agent, so it cannot lead';
  END IF;
  IF EXISTS (SELECT 1 FROM public.agent_configs WHERE reports_to = NEW.id) THEN
    RAISE EXCEPTION 'This agent leads other agents, so it cannot report to one';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS agent_configs_reports_to_check ON public.agent_configs;
CREATE TRIGGER agent_configs_reports_to_check
  BEFORE INSERT OR UPDATE OF reports_to ON public.agent_configs
  FOR EACH ROW EXECUTE FUNCTION public.check_agent_reports_to();

ALTER TABLE public.agent_chat_threads
  ADD COLUMN IF NOT EXISTS team_parent_thread_id uuid REFERENCES public.agent_chat_threads(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.agent_chat_threads.team_parent_thread_id IS
  'For an employee agent''s thread: the lead agent''s thread that handed it the work.';

CREATE TABLE IF NOT EXISTS public.agent_team_handoffs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  lead_agent_id uuid REFERENCES public.agent_configs(id) ON DELETE SET NULL,
  employee_agent_id uuid REFERENCES public.agent_configs(id) ON DELETE SET NULL,
  lead_thread_id uuid REFERENCES public.agent_chat_threads(id) ON DELETE CASCADE,
  employee_thread_id uuid REFERENCES public.agent_chat_threads(id) ON DELETE SET NULL,
  task text NOT NULL,
  context text,
  chain_depth integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed')),
  result text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  -- Filled by the single caller that wakes the lead for this hand-off.
  -- Null is the claim: the update that sets it is the only one allowed to wake.
  wake_claimed_at timestamptz
);

CREATE INDEX IF NOT EXISTS agent_team_handoffs_lead_thread_idx
  ON public.agent_team_handoffs (lead_thread_id, created_at DESC);
CREATE INDEX IF NOT EXISTS agent_team_handoffs_employee_thread_idx
  ON public.agent_team_handoffs (employee_thread_id);
CREATE INDEX IF NOT EXISTS agent_team_handoffs_lead_agent_idx
  ON public.agent_team_handoffs (lead_agent_id, created_at DESC);

COMMENT ON COLUMN public.agent_team_handoffs.wake_claimed_at IS
  'Set by the one caller that wakes the lead for this hand-off. A null value is the claim: the update that fills it is the only one allowed to wake, so a finishing employee and the lead turn cannot both wake.';

ALTER TABLE public.agent_team_handoffs ENABLE ROW LEVEL SECURITY;

-- Owners read their own team's work. Writes come only from agent-chat
-- (service role), so there is no insert/update/delete policy.
DROP POLICY IF EXISTS "Owners read their agent team handoffs" ON public.agent_team_handoffs;
CREATE POLICY "Owners read their agent team handoffs"
  ON public.agent_team_handoffs FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

GRANT SELECT ON public.agent_team_handoffs TO authenticated;
GRANT ALL ON public.agent_team_handoffs TO service_role;

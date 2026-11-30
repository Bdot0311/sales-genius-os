CREATE OR REPLACE FUNCTION public.guard_agent_followup_flag()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_user NOT IN ('service_role','postgres','supabase_admin') THEN
    IF TG_OP = 'INSERT' THEN NEW.is_agent_followup := false;
    ELSE NEW.is_agent_followup := OLD.is_agent_followup; END IF;
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS a_guard_agent_followup_flag ON public.email_sequences;
CREATE TRIGGER a_guard_agent_followup_flag BEFORE INSERT OR UPDATE ON public.email_sequences
  FOR EACH ROW EXECUTE FUNCTION public.guard_agent_followup_flag();
-- Mirrored to supabase/migrations/20261208200000_custom_leads_keep_delegate.sql.
--
-- Custom builds that already lead a team stopped being able to hand work off
-- once leading required the delegate_to_agent tick. Preset roles still receive
-- team tools from having employees. A custom build only does when that tool is
-- in allowed_tools.
--
-- The owner's plan is public.subscriptions.plan, the column agent-chat reads
-- in resolveAgentTier. growth, pro, elite and agency may lead; free and
-- starter may not. No subscription row is free, same as that reader. The
-- runtime cap still removes the tool on a plan that does not allow it, so
-- this only restores the tick where that cap would keep it.
--
-- Idempotent: a row that already lists the tool is left alone, and a second
-- run matches nothing.

UPDATE public.agent_configs AS lead
SET allowed_tools = COALESCE(lead.allowed_tools, ARRAY[]::text[]) || ARRAY['delegate_to_agent']::text[]
WHERE lead.role = 'custom'
  AND NOT ('delegate_to_agent' = ANY (COALESCE(lead.allowed_tools, ARRAY[]::text[])))
  AND EXISTS (
    SELECT 1
    FROM public.agent_configs AS employee
    WHERE employee.reports_to = lead.id
      AND employee.user_id = lead.user_id
  )
  AND EXISTS (
    SELECT 1
    FROM public.subscriptions AS sub
    WHERE sub.user_id = lead.user_id
      AND sub.plan IN (
        'growth'::public.subscription_plan,
        'pro'::public.subscription_plan,
        'elite'::public.subscription_plan,
        'agency'::public.subscription_plan
      )
  );

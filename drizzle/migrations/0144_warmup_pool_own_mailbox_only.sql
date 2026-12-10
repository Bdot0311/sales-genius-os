DROP POLICY IF EXISTS "Users can insert own warmup pool membership" ON public.warmup_pool;
CREATE POLICY "Users can insert own warmup pool membership" ON public.warmup_pool
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (select auth.uid())
    AND sending_account_id IN (SELECT id FROM public.sending_accounts WHERE user_id = (select auth.uid()))
  );
DROP POLICY IF EXISTS "Users can update own warmup pool membership" ON public.warmup_pool;
CREATE POLICY "Users can update own warmup pool membership" ON public.warmup_pool
  FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid()))
  WITH CHECK (
    user_id = (select auth.uid())
    AND sending_account_id IN (SELECT id FROM public.sending_accounts WHERE user_id = (select auth.uid()))
  );
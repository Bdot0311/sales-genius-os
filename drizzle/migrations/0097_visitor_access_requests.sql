CREATE TABLE public.visitor_access_requests (
  user_id uuid PRIMARY KEY,
  email text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, DELETE ON public.visitor_access_requests TO authenticated;
GRANT ALL ON public.visitor_access_requests TO service_role;
ALTER TABLE public.visitor_access_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own or admin read" ON public.visitor_access_requests FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id OR (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Own insert" ON public.visitor_access_requests FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "Admin delete" ON public.visitor_access_requests FOR DELETE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')));
INSERT INTO public.schema_contract (table_name, column_name) VALUES ('visitor_access_requests','user_id') ON CONFLICT DO NOTHING;
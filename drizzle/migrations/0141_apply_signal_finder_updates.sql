GRANT ALL ON public.signal_plans, public.signal_finder_settings, public.signal_finder_seen TO service_role;
INSERT INTO public.schema_contract (table_name, column_name, note)
SELECT table_name, column_name, 'Required by Signal Finder plan, settings and history' FROM information_schema.columns
WHERE table_schema = 'public' AND table_name IN ('signal_plans', 'signal_finder_settings', 'signal_finder_seen')
ON CONFLICT (table_name, column_name) DO NOTHING;
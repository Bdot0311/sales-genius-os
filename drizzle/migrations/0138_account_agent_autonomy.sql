ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS agent_autonomy text NOT NULL DEFAULT 'approval';
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_agent_autonomy_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_agent_autonomy_check CHECK (agent_autonomy IN ('approval','autonomous'));
INSERT INTO public.schema_contract (table_name, column_name) VALUES ('profiles','agent_autonomy') ON CONFLICT DO NOTHING;
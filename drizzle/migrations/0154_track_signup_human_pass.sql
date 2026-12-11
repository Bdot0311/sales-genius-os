INSERT INTO public.schema_contract (table_name, column_name, note)
VALUES
  ('signup_human_passes', 'email', 'Address that passed the human check before an account could be opened'),
  ('signup_human_passes', 'expires_at', 'When that human-check pass stops being valid')
ON CONFLICT (table_name, column_name) DO NOTHING;
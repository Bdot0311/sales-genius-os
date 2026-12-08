INSERT INTO public.schema_contract (table_name, column_name, note) VALUES
('agent_configs', 'reports_to', 'Agent team lead assignment'),
('agent_chat_threads', 'team_parent_thread_id', 'Agent employee thread parent'),
('agent_team_handoffs', 'id', 'Agent team hand-off persistence'),
('agent_team_handoffs', 'wake_claimed_at', 'Single claim to resume the lead agent')
ON CONFLICT (table_name, column_name) DO NOTHING;
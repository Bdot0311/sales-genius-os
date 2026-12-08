GRANT ALL ON public.sent_mail_capture_cursors TO service_role;
REVOKE ALL ON public.sent_mail_capture_cursors FROM anon, authenticated;
INSERT INTO public.schema_contract (table_name, column_name, note) VALUES
('sent_mail_capture_cursors', 'integration_id', 'Mailbox identity for Gmail sent-mail capture'),
('sent_mail_capture_cursors', 'user_id', 'Owner of Gmail capture progress'),
('sent_mail_capture_cursors', 'last_internal_date', 'Safe Gmail capture progress watermark'),
('sent_mail_capture_cursors', 'updated_at', 'Capture progress freshness')
ON CONFLICT (table_name, column_name) DO NOTHING;
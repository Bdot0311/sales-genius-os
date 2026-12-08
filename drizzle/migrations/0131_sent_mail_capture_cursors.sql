-- inbox-sync now logs mail in each connected Gmail's Sent folder that went to
-- a saved lead (sent by hand, from Claude or another AI tool), so replies are
-- caught. This keeps, per mailbox, how far that Sent folder has been read.
-- Written only by the service role inside inbox-sync.
CREATE TABLE IF NOT EXISTS public.sent_mail_capture_cursors (
  integration_id uuid PRIMARY KEY REFERENCES public.integrations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  last_internal_date bigint NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE public.sent_mail_capture_cursors ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.sent_mail_capture_cursors FROM anon, authenticated;

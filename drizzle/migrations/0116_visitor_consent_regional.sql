-- Lets a site ask for consent only from visitors in Europe ('regional').
--
-- Mirrored to supabase/migrations/20261205030000_visitor_consent_regional.sql.
--
-- #458 wrote this change only to the legacy stream, which never reaches the
-- database, so saving "Only Europe" failed on visitor_sites_consent_mode_check.
-- Idempotent: safe if the constraint was already widened by hand.
ALTER TABLE public.visitor_sites DROP CONSTRAINT IF EXISTS visitor_sites_consent_mode_check;
--> statement-breakpoint
ALTER TABLE public.visitor_sites
  ADD CONSTRAINT visitor_sites_consent_mode_check CHECK (consent_mode IN ('required', 'not_required', 'regional'));

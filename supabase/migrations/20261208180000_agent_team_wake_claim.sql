-- Mirrored to supabase/migrations/20261208180000_agent_team_wake_claim.sql.
--
-- A finishing employee and the lead's own turn can both decide to wake the
-- lead. wake_claimed_at is the claim: the update that fills a null value is
-- the only one allowed to wake.
--
-- Additive, and separate from 0123. That migration creates the hand-offs
-- table. This adds the column, so a publish that already applied 0123 still
-- gains the claim. CREATE TABLE IF NOT EXISTS would not add a column to a
-- table that already exists.

ALTER TABLE public.agent_team_handoffs
  ADD COLUMN IF NOT EXISTS wake_claimed_at timestamptz;

COMMENT ON COLUMN public.agent_team_handoffs.wake_claimed_at IS
  'Set by the one caller that wakes the lead for this hand-off. A null value is the claim: the update that fills it is the only one allowed to wake, so a finishing employee and the lead turn cannot both wake.';

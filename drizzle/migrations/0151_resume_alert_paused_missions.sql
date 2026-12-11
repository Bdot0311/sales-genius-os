-- Missions paused by an open deliverability alert never came back.
--
-- An earlier mission runner paused the whole mission while a bounce or
-- blacklist alert was open ("Paused because a deliverability alert is still
-- open."). The runner since then only holds sends on an open alert and lets
-- search and drafting carry on, so nothing pauses a mission for that reason
-- any more, and nothing resumed the ones it had already paused: they stayed
-- off after the alert closed, Reply Manager and Follow-Up included.
--
-- Resume exactly those. next_run_at goes to now(): the claim takes one window
-- per mission (the current one), so each resumed mission runs once today and
-- then goes back to its own schedule, with no burst of missed windows. A mission the user
-- paused, or one paused for any other reason, is left alone. Sends stay held
-- while a critical alert is still open, as the runner already does.
UPDATE public.agent_missions m
SET status = 'active',
    pause_reason = NULL,
    next_run_at = now(),
    updated_at = now()
WHERE m.status = 'paused'
  AND m.pause_reason = 'Paused because a deliverability alert is still open.';

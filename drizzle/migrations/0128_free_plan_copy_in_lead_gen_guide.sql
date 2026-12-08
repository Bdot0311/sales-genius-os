-- The free Explore plan includes 100 live lead searches a month (see /pricing).
-- The B2B lead generation guide, stored in blog_posts, still said the free tier
-- used sample data only. Replace that one sentence; nothing else changes, and a
-- second run is a no-op because the old sentence is gone.
UPDATE public.blog_posts
SET content = replace(
  content,
  'You can try the free tier with sample data, or upgrade to run real searches and live outbound.',
  'You can try the free tier with 100 live lead searches a month, or upgrade to reveal verified emails and run live outbound.'
)
WHERE slug = 'b2b-lead-generation-guide-2026'
  AND content LIKE '%You can try the free tier with sample data, or upgrade to run real searches and live outbound.%';

/**
 * Is a proposed blog topic already covered by an article?
 *
 * The generator used to publish whatever the queue held next, and the refill
 * asked the model not to repeat a topic using nothing but the last 200 queue
 * keywords. It never saw the articles. The result was four guides to building
 * an ICP, two to SPF/DKIM/DMARC, two to Salesloft alternatives and three to
 * all-in-one stacks, all competing for the same searches on a young domain,
 * where overlap like that leaves pages unindexed. Those were folded into one
 * page per topic (src/data/retired-posts.ts); this keeps it from happening
 * again.
 *
 * The test is deliberately plain: a topic duplicates an article when most of
 * its significant words already appear in that article's title. Titles of
 * retired articles still count, because their rows stay in the table and
 * their URLs redirect to a page on the same subject.
 */

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "b2b", "be", "best", "by", "can", "do", "does",
  "for", "from", "get", "guide", "how", "in", "into", "is", "it", "its", "of", "on",
  "or", "small", "step", "steps", "team", "teams", "that", "the", "to", "top", "use",
  "using", "vs", "what", "when", "which", "why", "with", "without", "you", "your",
  "complete", "ultimate", "actually", "really", "ranked", "comparison", "compared",
  "scratch", "simple", "quick", "easy", "basic", "beginner", "beginners",
  // Audience words narrow a topic without making it a new one.
  "startup", "startups", "founder", "founders",
]);

/** Pages outside the blog that already own a search topic. */
export const COVERED_TOPICS: readonly string[] = [
  "apollo alternative",
  "outreign vs apollo",
  "outreign vs instantly",
  "outreign vs lusha",
  "outreign vs zoominfo",
  "outreign vs rocketreach",
  "lemlist alternative",
  "smartlead alternative",
  "hunter alternative",
  "clay alternative",
  "salesloft alternative",
  "mailshake alternative",
  "woodpecker alternative",
  "snov.io alternative",
  "ai sdr agent",
  "cold email software",
  "sales operations software",
  "stop emails going to spam",
  "prospect research",
];

/** The words that carry a phrase's subject, lowercased and roughly singular. */
export function topicWords(phrase: string): Set<string> {
  return new Set(
    phrase
      .toLowerCase()
      .replace(/\b(19|20)\d{2}\b/g, " ")
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 1 && !STOP_WORDS.has(word) && !/^\d+$/.test(word))
      .map((word) => (word.length > 4 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word)),
  );
}

/** Share of the topic's words found in the title, 0 to 1. */
export function overlapScore(topic: string, title: string): number {
  const want = topicWords(topic);
  if (want.size === 0) return 0;
  const have = topicWords(title);
  let shared = 0;
  for (const word of want) if (have.has(word)) shared++;
  return shared / want.size;
}

/**
 * The covered title a topic duplicates, or null.
 *
 * Needs at least two shared words, so a one-word overlap ("email") never
 * counts, and three quarters of the topic's words, so "cold email for
 * agencies" is not blocked by "cold email software for founders".
 */
export function duplicateOf(topic: string, titles: readonly string[]): string | null {
  const wanted = topicWords(topic).size;
  let best: { title: string; score: number } | null = null;
  for (const title of titles) {
    const score = overlapScore(topic, title);
    const shared = Math.round(score * wanted);
    if (shared >= 2 && score >= 0.75 && (!best || score > best.score)) best = { title, score };
  }
  return best?.title ?? null;
}

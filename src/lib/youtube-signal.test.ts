import { describe, expect, it } from "vitest";
import {
  channelIdFromHtml,
  channelIdFromUrl,
  feedUrlForChannel,
  newestWithinWindow,
  parseChannelFeed,
  youtubeChannelLinkFrom,
  youtubeSignalKey,
} from "../../supabase/functions/_shared/youtube-signal.ts";

/**
 * A company's own channel, as a dated signal.
 *
 * Shapes here are taken from real responses, not invented: the feed is the
 * Atom document youtube.com/feeds/videos.xml serves, and the canonical link
 * is what a /@handle page returns.
 */
describe("finding the channel on a company's own page", () => {
  it("takes a channel link in any of the four forms", () => {
    expect(youtubeChannelLinkFrom('<a href="https://www.youtube.com/channel/UCl3nWS_0BoF6mENXDdkQuZA">yt</a>'))
      .toBe("https://www.youtube.com/channel/UCl3nWS_0BoF6mENXDdkQuZA");
    expect(youtubeChannelLinkFrom('<a href="https://youtube.com/@JohnMBarrows">'))
      .toBe("https://www.youtube.com/@JohnMBarrows");
    expect(youtubeChannelLinkFrom('<a href="https://www.youtube.com/c/Veritasium">'))
      .toBe("https://www.youtube.com/c/Veritasium");
    expect(youtubeChannelLinkFrom('<a href="https://www.youtube.com/user/veritasium">'))
      .toBe("https://www.youtube.com/user/veritasium");
  });

  it("ignores an embedded video, which is not their channel", () => {
    // Embedding someone else's video is far more common than linking your own
    // channel, and is no evidence the company has one.
    expect(youtubeChannelLinkFrom('<iframe src="https://www.youtube.com/embed/hzCPga2u85I">')).toBeNull();
    expect(youtubeChannelLinkFrom('<a href="https://www.youtube.com/watch?v=hzCPga2u85I">')).toBeNull();
    expect(youtubeChannelLinkFrom('<a href="https://youtu.be/hzCPga2u85I">')).toBeNull();
  });

  it("finds nothing in a page with no YouTube at all", () => {
    expect(youtubeChannelLinkFrom("<html><body>no video here</body></html>")).toBeNull();
    expect(youtubeChannelLinkFrom("")).toBeNull();
  });
});

describe("resolving a handle to a channel id", () => {
  it("prefers the canonical link, in either attribute order", () => {
    const a = '<link rel="canonical" href="https://www.youtube.com/channel/UCl3nWS_0BoF6mENXDdkQuZA">';
    const b = '<link href="https://www.youtube.com/channel/UCl3nWS_0BoF6mENXDdkQuZA" rel="canonical">';
    expect(channelIdFromHtml(a)).toBe("UCl3nWS_0BoF6mENXDdkQuZA");
    expect(channelIdFromHtml(b)).toBe("UCl3nWS_0BoF6mENXDdkQuZA");
  });

  it("falls back to the embedded id when no canonical is served", () => {
    expect(channelIdFromHtml('{"externalId":"UCl3nWS_0BoF6mENXDdkQuZA"}')).toBe("UCl3nWS_0BoF6mENXDdkQuZA");
  });

  it("needs no fetch when the link already carries the id", () => {
    expect(channelIdFromUrl("https://www.youtube.com/channel/UCl3nWS_0BoF6mENXDdkQuZA"))
      .toBe("UCl3nWS_0BoF6mENXDdkQuZA");
    expect(channelIdFromUrl("https://www.youtube.com/@JohnMBarrows")).toBeNull();
  });

  it("refuses something that is not a channel id", () => {
    expect(channelIdFromHtml('<link rel="canonical" href="https://www.youtube.com/@JohnMBarrows">')).toBeNull();
    expect(channelIdFromHtml("")).toBeNull();
  });

  it("builds the feed url", () => {
    expect(feedUrlForChannel("UCl3nWS_0BoF6mENXDdkQuZA"))
      .toBe("https://www.youtube.com/feeds/videos.xml?channel_id=UCl3nWS_0BoF6mENXDdkQuZA");
  });
});

/** Trimmed from the real feed, including the channel-level title and date. */
const FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom">
 <title>John Barrows</title>
 <published>2013-12-02T19:23:36+00:00</published>
 <entry>
  <yt:videoId>hzCPga2u85I</yt:videoId>
  <title>Accountability &amp; the Battle of Coaching</title>
  <published>2026-12-01T13:00:10+00:00</published>
 </entry>
 <entry>
  <yt:videoId>abcDEF12345</yt:videoId>
  <title>Revive Your Stalled Deals</title>
  <published>2026-11-30T17:00:12+00:00</published>
 </entry>
</feed>`;

describe("reading the feed", () => {
  it("returns the uploads, newest first", () => {
    const ups = parseChannelFeed(FEED);
    expect(ups.map((u) => u.videoId)).toEqual(["hzCPga2u85I", "abcDEF12345"]);
    expect(ups[0].url).toBe("https://www.youtube.com/watch?v=hzCPga2u85I");
  });

  it("dates each upload, not the channel", () => {
    // The feed's own <published> is when the CHANNEL was created and sits
    // before any entry. Taking the first one in the document would date every
    // signal to 2013 and make every claim about recency false.
    const ups = parseChannelFeed(FEED);
    expect(ups[0].publishedAt.startsWith("2026-12-01")).toBe(true);
    expect(ups.some((u) => u.publishedAt.startsWith("2013"))).toBe(false);
  });

  it("decodes entities in a title, which goes into an email", () => {
    expect(parseChannelFeed(FEED)[0].title).toBe("Accountability & the Battle of Coaching");
  });

  it("survives junk without throwing", () => {
    expect(parseChannelFeed("")).toEqual([]);
    expect(parseChannelFeed("<html>not a feed</html>")).toEqual([]);
    expect(parseChannelFeed("<feed><entry><title>no id or date</title></entry></feed>")).toEqual([]);
  });
});

describe("only a recent upload is a signal", () => {
  const now = Date.parse("2026-12-02T00:00:00Z");
  const upload = (iso: string) => ({ videoId: "v", title: "t", url: "u", publishedAt: iso });

  it("takes the newest inside the window", () => {
    const got = newestWithinWindow([upload("2026-12-01T00:00:00Z"), upload("2026-01-01T00:00:00Z")], 120, now);
    expect(got?.publishedAt).toBe("2026-12-01T00:00:00Z");
  });

  it("returns nothing for a channel that went quiet", () => {
    // "I saw your recent video" about a two-year-old upload is exactly the
    // claim this product exists to not make.
    expect(newestWithinWindow([upload("2024-01-01T00:00:00Z")], 120, now)).toBeNull();
  });

  it("ignores a date in the future", () => {
    // A scheduled premiere is dated ahead; opening an email on it would
    // reference something the reader has not published.
    expect(newestWithinWindow([upload("2027-06-01T00:00:00Z")], 120, now)).toBeNull();
  });

  it("keys a signal per video so a re-run writes nothing new", () => {
    expect(youtubeSignalKey("UCabc", "vid1")).toBe("youtube:UCabc:vid1");
    expect(youtubeSignalKey("UCabc", "vid1")).not.toBe(youtubeSignalKey("UCabc", "vid2"));
  });
});

import { toSignalFacts } from "../../supabase/functions/_shared/signal-facts.ts";

/**
 * The signal has to survive the renderer, which is where it would have been
 * dropped silently: the default case reads metadata.headline, and a video has
 * a title.
 */
describe("the signal reaches the brief", () => {
  const event = (metadata: Record<string, unknown>, occurred_at: string) => ({
    signal_type: "youtube_video",
    occurred_at,
    source: "youtube:channel",
    metadata,
  });
  const recent = new Date(Date.now() - 3 * 86_400_000).toISOString();

  it("renders the title as the fact, in the prospect's own words", () => {
    const facts = toSignalFacts([
      event({ title: "Revive Your Stalled Deals", url: "https://www.youtube.com/watch?v=abc" }, recent),
    ]);
    expect(facts).toHaveLength(1);
    expect(facts[0].fact).toContain('Published "Revive Your Stalled Deals" on YouTube');
    expect(facts[0].source).toBe("https://www.youtube.com/watch?v=abc");
    expect(facts[0].occurred_at).toBe(recent);
  });

  it("is dated, so the writer may say when", () => {
    const facts = toSignalFacts([event({ title: "A talk", url: "https://x" }, recent)]);
    // The renderer appends its own relative-time suffix; the point is that it
    // has one at all, because an undated fact cannot carry "recently".
    expect(facts[0].fact).toMatch(/\(.+\)$/);
  });

  it("drops an event with no title rather than inventing one", () => {
    expect(toSignalFacts([event({ url: "https://x" }, recent)])).toEqual([]);
  });

  it("would have been dropped without its own case", () => {
    // Proof the default branch cannot serve this: it requires `headline`.
    const viaDefault = toSignalFacts([
      { signal_type: "something_else", occurred_at: recent, source: "x", metadata: { title: "A talk" } },
    ]);
    expect(viaDefault).toEqual([]);
  });
});

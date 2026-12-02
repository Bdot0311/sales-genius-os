/**
 * A company's own YouTube channel, as a dated signal.
 *
 * The detectors that earn replies all share a shape: a specific thing, with a
 * date and a citable source. A Form D last month, a Head of Growth posted
 * three weeks ago. "You published 'Revive Your Stalled Deals' on Monday" is
 * the same shape, and for an ICP built around YouTube it is the most current
 * thing a prospect has said in public.
 *
 * It costs nothing. A channel's uploads are a public Atom feed --
 * /feeds/videos.xml?channel_id=UC... -- with no key, no quota and no provider,
 * so this is free per lead the way refresh_signals is, rather than a leg on
 * the paid waterfall.
 *
 * Discovery is free too, and was already happening. research-lead fetches the
 * lead's own site, and a company that has a channel nearly always links it in
 * the footer. lead-research.ts already recognises those links -- in order to
 * discard them, so a channel page is never mistaken for the company's own
 * site. The link we need was being seen and thrown away on every run.
 *
 * Everything here is pure. The network calls live in research-lead, which
 * already has the page HTML and already writes signal_events, so no new edge
 * function is introduced for something that is three fetches and a parse.
 */

/** The signal_events.signal_type this writes. */
export const YOUTUBE_SIGNAL_TYPE = "youtube_video";

/** signal_events.source, matching the "ats:provider" convention. */
export const YOUTUBE_SIGNAL_SOURCE = "youtube:channel";

/**
 * A channel id is always UC + 22 characters. Pinning the shape keeps a
 * mis-parse from becoming a feed request for something that is not a channel.
 */
const CHANNEL_ID = /UC[A-Za-z0-9_-]{22}/;

/**
 * The channel-ish link forms, and deliberately not /watch or youtu.be.
 *
 * A page embedding someone else's video is not evidence that the company has
 * a channel, and an embed is far more common than a channel link. Only a link
 * that names a channel counts: /channel/UC..., /@handle, /c/name, /user/name.
 */
const CHANNEL_LINK =
  /https?:\/\/(?:www\.)?youtube\.com\/(?:channel\/(UC[A-Za-z0-9_-]{22})|@([A-Za-z0-9._-]{3,30})|c\/([A-Za-z0-9._-]{2,80})|user\/([A-Za-z0-9._-]{2,80}))/i;

/**
 * The first channel link on a page, normalised.
 *
 * Returns the URL to resolve, not the id: only the /channel/ form carries an
 * id, and the other three need one cheap fetch to find out.
 */
export function youtubeChannelLinkFrom(html: string): string | null {
  if (!html) return null;
  const m = html.match(CHANNEL_LINK);
  if (!m) return null;
  if (m[1]) return `https://www.youtube.com/channel/${m[1]}`;
  if (m[2]) return `https://www.youtube.com/@${m[2]}`;
  if (m[3]) return `https://www.youtube.com/c/${m[3]}`;
  return `https://www.youtube.com/user/${m[4]}`;
}

/** The id, when the link already carries one and no fetch is needed. */
export function channelIdFromUrl(url: string): string | null {
  const m = url.match(/\/channel\/(UC[A-Za-z0-9_-]{22})/);
  return m ? m[1] : null;
}

/**
 * The id from a channel page's HTML.
 *
 * The canonical link is the stable answer -- YouTube serves
 * <link rel="canonical" href=".../channel/UC..."> on a handle page -- and
 * "externalId" in the embedded JSON is the fallback for a layout that omits
 * it. Neither is an API, so both are checked rather than assumed.
 */
export function channelIdFromHtml(html: string): string | null {
  if (!html) return null;
  const canonical = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i)?.[1]
    ?? html.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical["']/i)?.[1];
  if (canonical) {
    const id = channelIdFromUrl(canonical);
    if (id) return id;
  }
  return html.match(/"(?:externalId|channelId)":"(UC[A-Za-z0-9_-]{22})"/)?.[1] ?? null;
}

export function feedUrlForChannel(channelId: string): string {
  return `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
}

export interface YoutubeUpload {
  videoId: string;
  title: string;
  url: string;
  publishedAt: string;
}

const decode = (s: string): string =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/**
 * The uploads in a channel feed, newest first.
 *
 * The feed's own <title> and <published> describe the CHANNEL and appear
 * before any entry, so parsing runs per <entry> rather than over the whole
 * document -- taking the first <published> in the file would date every
 * signal to the day the channel was created.
 */
export function parseChannelFeed(xml: string): YoutubeUpload[] {
  if (!xml) return [];
  const out: YoutubeUpload[] = [];
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const entry = m[1];
    const videoId = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1]?.trim();
    const title = entry.match(/<title>([\s\S]*?)<\/title>/)?.[1]?.trim();
    const published = entry.match(/<published>([^<]+)<\/published>/)?.[1]?.trim();
    if (!videoId || !title || !published) continue;
    const when = Date.parse(published);
    if (Number.isNaN(when)) continue;
    out.push({
      videoId,
      title: decode(title),
      url: `https://www.youtube.com/watch?v=${videoId}`,
      publishedAt: new Date(when).toISOString(),
    });
  }
  return out.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
}

/**
 * The newest upload inside the freshness window, or nothing.
 *
 * A channel that last posted two years ago is not a signal, and saying "I saw
 * your recent video" about it is the kind of claim this product exists to not
 * make. The window is the caller's, so it stays the same number
 * signal-facts.ts already enforces.
 */
export function newestWithinWindow(
  uploads: YoutubeUpload[],
  windowDays: number,
  now: number = Date.now(),
): YoutubeUpload | null {
  const cutoff = now - windowDays * 86_400_000;
  for (const u of uploads) {
    const t = Date.parse(u.publishedAt);
    if (t >= cutoff && t <= now + 86_400_000) return u;
  }
  return null;
}

/** Stable per video, so re-running research never writes the same one twice. */
export function youtubeSignalKey(channelId: string, videoId: string): string {
  return `youtube:${channelId}:${videoId}`;
}

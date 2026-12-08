// YouTube creator search: the parts that do not touch the network.
//
// Kept apart from the edge function so vitest can check them without Deno.
// The function calls the YouTube Data API v3 with the owner's own key and
// passes the two responses here to be turned into rows the Leads page shows.

/**
 * Channels asked of YouTube per search.list call. 50 is the API's most, and
 * it costs the same 100 quota units as asking for 5, so asking for fewer
 * only means more calls for the same list.
 */
export const MAX_CREATORS = 50;

/**
 * How many channels one load tries to show. A follower floor drops most of a
 * page (a 10k floor kept 7 of 25 for "B2B Sales"), so the function keeps
 * reading further pages until it has this many or reaches MAX_SEARCH_CALLS.
 */
export const PAGE_TARGET = 25;

/** The most search.list calls one load makes while filling a page. */
export const MAX_SEARCH_CALLS = 3;

/** Quota one search.list call (100) plus its channels.list call (1) costs. */
export const UNITS_PER_SEARCH_CALL = 101;

/**
 * Whether one load should read another page of YouTube results: only while
 * fewer than `target` channels are kept, YouTube has another page, and the
 * call budget is not spent.
 */
export function shouldFetchMore(kept: number, target: number, calls: number, nextPageToken: string | null): boolean {
  return kept < target && nextPageToken !== null && calls < MAX_SEARCH_CALLS;
}

/**
 * Which page token to hand back after one search page.
 *
 * Filling the ask partway through a page used to advance to the following
 * page, so the unread channels on this page were never offered again. When
 * this page had a token, hand that token back and the next call reads it
 * again (channels already saved are skipped). The first page has no token;
 * the following page is returned and `skippedRestOfPage` says the tail of
 * this one was not saved.
 */
export function nextCreatorPage(
  requestedToken: string | null,
  nextToken: string | null,
  cutShort: boolean,
): { token: string | null; skippedRestOfPage: boolean } {
  if (!cutShort) return { token: nextToken, skippedRestOfPage: false };
  if (requestedToken) return { token: requestedToken, skippedRestOfPage: false };
  return { token: nextToken, skippedRestOfPage: true };
}

/** The name of the secret the edge function reads the key from. */
export const YOUTUBE_KEY_SECRET = "YOUTUBE_API_KEY";

export interface Creator {
  channel_id: string;
  title: string;
  handle: string | null;
  url: string;
  description: string;
  thumbnail: string | null;
  country: string | null;
  /** null when the channel hides its count. */
  subscribers: number | null;
  videos: number | null;
  views: number | null;
  /** Addresses written in the channel's own public description. Not verified. */
  emails: string[];
  /** Links written in the channel's own public description. */
  links: string[];
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const LINK = /https?:\/\/[^\s<>"')]+/g;

/**
 * Business emails a creator wrote in their own channel description.
 *
 * Lower-cased and de-duplicated. Image-file lookalikes ("logo@2x.png") are
 * dropped because the pattern matches them and they are never an address.
 */
export function emailsIn(text: string): string[] {
  const found = new Set<string>();
  for (const raw of text.match(EMAIL) ?? []) {
    const email = raw.replace(/\.+$/, "").toLowerCase();
    if (/\.(png|jpe?g|gif|webp|svg)$/.test(email)) continue;
    found.add(email);
  }
  return [...found];
}

export function linksIn(text: string): string[] {
  const found = new Set<string>();
  for (const raw of text.match(LINK) ?? []) found.add(raw.replace(/[.,;:!?]+$/, ""));
  return [...found].slice(0, 10);
}

/** Channel ids from a search.list response, in the order YouTube ranked them. */
export function channelIdsFromSearch(search: unknown): string[] {
  const items = Array.isArray(obj(search).items) ? (obj(search).items as unknown[]) : [];
  const ids: string[] = [];
  for (const item of items) {
    const id = str(obj(obj(item).id).channelId) ?? str(obj(obj(item).snippet).channelId);
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * Rows from a channels.list response, kept in the search's ranking order.
 * A channel the second call did not return is left out rather than shown
 * with blanks.
 */
export function creatorsFromChannels(channels: unknown, order: string[]): Creator[] {
  const items = Array.isArray(obj(channels).items) ? (obj(channels).items as unknown[]) : [];
  const byId = new Map<string, Creator>();
  for (const item of items) {
    const it = obj(item);
    const id = str(it.id);
    if (!id) continue;
    const snippet = obj(it.snippet);
    const stats = obj(it.statistics);
    const description = typeof snippet.description === "string" ? snippet.description : "";
    const handle = str(snippet.customUrl);
    const thumbs = obj(snippet.thumbnails);
    byId.set(id, {
      channel_id: id,
      title: str(snippet.title) ?? id,
      handle,
      url: handle && handle.startsWith("@")
        ? `https://www.youtube.com/${handle}`
        : `https://www.youtube.com/channel/${id}`,
      description,
      thumbnail: str(obj(thumbs.default).url) ?? str(obj(thumbs.medium).url),
      country: str(snippet.country),
      subscribers: stats.hiddenSubscriberCount === true ? null : num(stats.subscriberCount),
      videos: num(stats.videoCount),
      views: num(stats.viewCount),
      emails: emailsIn(description),
      links: linksIn(description),
    });
  }
  return order.map((id) => byId.get(id)).filter((c): c is Creator => Boolean(c));
}

/** Keep channels at or above a follower floor. A hidden count never passes a floor. */
export function atLeast(creators: Creator[], minSubscribers: number | null | undefined): Creator[] {
  if (!minSubscribers || minSubscribers <= 0) return creators;
  return creators.filter((c) => c.subscribers !== null && c.subscribers >= minSubscribers);
}

/**
 * What to tell the user when YouTube refuses.
 *
 * The API's own reason is the reliable part of its error body. Quota is the
 * one an owner will meet: the free allowance is 10,000 units a day and each
 * page of up to 50 channels costs 101 of them. A load without a follower
 * floor reads one page; with one it reads up to three (303 units), so a day
 * is roughly 30 to 100 loads.
 */
export function youtubeErrorMessage(status: number, body: unknown): string {
  const errors = obj(obj(body).error).errors;
  const reason = Array.isArray(errors) ? str(obj(errors[0]).reason) : null;
  if (reason === "quotaExceeded" || reason === "dailyLimitExceeded") {
    return "Today's YouTube search allowance is used up. It resets at midnight Pacific time.";
  }
  if (reason === "keyInvalid" || reason === "API_KEY_INVALID" || status === 400 && /key/i.test(JSON.stringify(body ?? ""))) {
    return "YouTube rejected the API key. Check the YOUTUBE_API_KEY secret.";
  }
  if (reason === "accessNotConfigured" || reason === "SERVICE_DISABLED") {
    return "The YouTube Data API is not turned on for the Google Cloud project that owns this key.";
  }
  if (status === 403) return "YouTube refused the search for this key.";
  return "YouTube search failed. Try again in a minute.";
}

/** The note saved on a lead made from a creator, so the follower count travels with it. */
export function creatorLeadNote(c: Creator): string {
  const parts = [`YouTube channel: ${c.url}`];
  if (c.subscribers !== null) parts.push(`${c.subscribers.toLocaleString("en-US")} subscribers`);
  if (c.videos !== null) parts.push(`${c.videos.toLocaleString("en-US")} videos`);
  if (c.country) parts.push(`country ${c.country}`);
  if (c.emails.length) parts.push("email taken from the channel description, not verified");
  return parts.join(" · ");
}

/** A whole number from a field that may hold "10k", "1.5m" or "10,000". */
export function parseFollowerFloor(raw: string): number | null {
  const text = raw.trim().toLowerCase().replace(/,/g, "");
  if (!text) return null;
  const m = text.match(/^(\d+(?:\.\d+)?)\s*([km])?$/);
  if (!m) return null;
  const n = Number(m[1]) * (m[2] === "m" ? 1_000_000 : m[2] === "k" ? 1_000 : 1);
  return Number.isFinite(n) ? Math.round(n) : null;
}

export function formatCount(n: number | null): string {
  if (n === null) return "hidden";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/, "")}K`;
  return String(n);
}

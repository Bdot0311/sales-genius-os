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

/** With strict fit checks most channels are dropped, so a load may read this many. */
export const MAX_STRICT_SEARCH_CALLS = 5;

/** Quota one search.list call (100) plus its channels.list call (1) costs. */
export const UNITS_PER_SEARCH_CALL = 101;

/**
 * Per YouTube HTTP call. A format check that exceeds this is an unknown
 * drop, not a failed load.
 */
export const YOUTUBE_FETCH_TIMEOUT_MS = 5_000;

/**
 * Wall clock for one search load, checked between requests so a slow Data
 * API cannot hold the load open for minutes.
 */
export const YOUTUBE_LOAD_BUDGET_MS = 20_000;

/**
 * Quota units one agent `find_youtube_creators` call may spend.
 * The previous ceiling was 4 loads × 3 search pages × 101 units.
 */
export const AGENT_YOUTUBE_QUOTA_BUDGET = 4 * MAX_SEARCH_CALLS * UNITS_PER_SEARCH_CALL;

/** Long-form checks (playlistItems + videos) one load will start. Each costs 2 units. */
export const MAX_FORMAT_CHECKS = 25;

/** The search schema keeps at most this many country codes. Extras are named, not a 400. */
export const MAX_COUNTRY_CODES = 20;

/** Channel ids one follow-up load will skip as already decided, so a re-read moves forward. */
export const MAX_SKIP_CHANNEL_IDS = 300;

/** True when `spent + nextCost` still fits in `budget`. No budget means no extra cap. */
export function withinQuota(spent: number, nextCost: number, budget?: number | null): boolean {
  if (budget === undefined || budget === null) return true;
  if (!Number.isFinite(budget) || budget < 0) return false;
  return spent + nextCost <= budget;
}

/**
 * Whether another youtube-creators load fits in the agent tool call's quota.
 * A long-form load has to be able to afford the search page and one check.
 */
export function canStartYoutubeLoad(
  spent: number,
  longForm: boolean,
  budget: number = AGENT_YOUTUBE_QUOTA_BUDGET,
): boolean {
  return withinQuota(spent, UNITS_PER_SEARCH_CALL + (longForm ? 2 : 0), budget);
}

export function loadTimedOut(
  startedAtMs: number,
  nowMs: number,
  budgetMs: number = YOUTUBE_LOAD_BUDGET_MS,
): boolean {
  return nowMs - startedAtMs >= budgetMs;
}

export function isTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: unknown }).name;
  return name === "TimeoutError" || name === "AbortError";
}

/**
 * Whether one load should read another page of YouTube results: only while
 * fewer than `target` channels are kept, YouTube has another page, and the
 * call budget is not spent.
 */
export function shouldFetchMore(
  kept: number,
  target: number,
  calls: number,
  nextPageToken: string | null,
  maxCalls: number = MAX_SEARCH_CALLS,
): boolean {
  return kept < target && nextPageToken !== null && calls < maxCalls;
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

/**
 * Token to hand back after one fetched page.
 *
 * search.list reports the following page before any channel on this page is
 * judged. Stopping in the middle and returning that following token drops the
 * unread tail, and the next load can never see it. A finished page returns
 * the following token. A page stopped early returns this page's token when it
 * has one, so the caller reads it again and skips channels already decided.
 * The first page has no token: the following page is returned and
 * `skippedRestOfPage` says the tail was not saved.
 */
export function pageTokenAfterScan(
  thisPage: string | null,
  following: string | null,
  cutShort: boolean,
): { nextPageToken: string | null; skippedRestOfPage: boolean; rereadPage: boolean } {
  if (!cutShort) return { nextPageToken: following, skippedRestOfPage: false, rereadPage: false };
  const resume = nextCreatorPage(thisPage, following, true);
  return {
    nextPageToken: resume.token,
    skippedRestOfPage: resume.skippedRestOfPage,
    rereadPage: true,
  };
}

/**
 * Decided channel ids carried on the resume token. One YouTube page is 50
 * channels, which is enough for the page being re-read and small enough to
 * hand back through the model.
 */
export const MAX_RESUME_CHANNEL_IDS = 50;

const RESUME_MARK = "yt1:";

/** The most recent decided ids, de-duplicated. Kept and dropped both count. */
export function resumeChannelIds(ids: readonly unknown[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of ids) {
    const id = String(item ?? "").trim();
    if (!id || id.length > 80 || /[,\s]/.test(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out.slice(-MAX_RESUME_CHANNEL_IDS);
}

/**
 * A page token the next find_youtube_creators call can pass straight back.
 * With no decided ids it is the YouTube token unchanged. With ids, the next
 * call reads the same page and skips channels already kept or dropped.
 */
export function packResumeToken(pageToken: string | null, channelIds: readonly unknown[]): string | null {
  const ids = resumeChannelIds(channelIds);
  if (ids.length === 0) return pageToken;
  return `${RESUME_MARK}${encodeURIComponent(pageToken ?? "")}:${ids.join(",")}`;
}

export function unpackResumeToken(token: string | null | undefined): {
  pageToken: string | null;
  skipChannelIds: string[];
} {
  if (!token) return { pageToken: null, skipChannelIds: [] };
  if (!token.startsWith(RESUME_MARK)) return { pageToken: token, skipChannelIds: [] };
  const rest = token.slice(RESUME_MARK.length);
  const sep = rest.indexOf(":");
  if (sep < 0) return { pageToken: token, skipChannelIds: [] };
  let page = "";
  try {
    page = decodeURIComponent(rest.slice(0, sep));
  } catch {
    return { pageToken: token, skipChannelIds: [] };
  }
  return { pageToken: page || null, skipChannelIds: resumeChannelIds(rest.slice(sep + 1).split(",")) };
}

/**
 * The 20s load budget ran out after a later page was requested and nothing
 * on this load was kept. That is not a failed search: the caller still has
 * this page's token and can read it again.
 */
export function laterPageWallClock(input: { kept: number; thisPage: string | null }): boolean {
  return input.kept === 0 && Boolean(input.thisPage);
}

export const LATER_PAGE_TIMEOUT_NOTE =
  "The search ran out of time before this page was finished. Pass next_page_token to continue; nothing failed.";

/** A later page YouTube did not answer. Not a quota or key error. */
export const LATER_PAGE_RETRY_NOTE =
  "YouTube did not answer for this page. Pass next_page_token to continue; nothing was saved from it.";

/**
 * The agent passes next_page_token straight back. A real resume token is one
 * YouTube page plus at most one page of channel ids. Anything longer is rejected
 * before it is decoded.
 */
export const MAX_PAGE_TOKEN_LENGTH = 4_096;

export const PAGE_TOKEN_INVALID =
  "page_token is not a token from an earlier YouTube search. Call again without it.";

/**
 * Read the token the model passed back. An oversized or broken resume token
 * is an error the tool can return. A normal YouTube token is left as-is.
 */
export function readPageToken(token: unknown):
  | { ok: true; pageToken: string | null; skipChannelIds: string[] }
  | { ok: false; error: string } {
  if (token == null || token === "") return { ok: true, pageToken: null, skipChannelIds: [] };
  if (typeof token !== "string") return { ok: false, error: PAGE_TOKEN_INVALID };
  if (token.length > MAX_PAGE_TOKEN_LENGTH) return { ok: false, error: PAGE_TOKEN_INVALID };
  if (token.startsWith(RESUME_MARK)) {
    const rest = token.slice(RESUME_MARK.length);
    const sep = rest.indexOf(":");
    if (sep < 0) return { ok: false, error: PAGE_TOKEN_INVALID };
    try {
      decodeURIComponent(rest.slice(0, sep));
    } catch {
      return { ok: false, error: PAGE_TOKEN_INVALID };
    }
  }
  return { ok: true, ...unpackResumeToken(token) };
}

/**
 * Two-letter country codes, de-duplicated, capped at MAX_COUNTRY_CODES.
 * The search rejects a longer list outright; capping here lets the caller
 * say which codes were left off instead of failing the whole request.
 */
export function capCountryCodes(raw: readonly unknown[]): { countries: string[]; omitted: string[] } {
  const countries: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const code = String(item ?? "").trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(code) || seen.has(code)) continue;
    seen.add(code);
    countries.push(code);
  }
  if (countries.length <= MAX_COUNTRY_CODES) return { countries, omitted: [] };
  return {
    countries: countries.slice(0, MAX_COUNTRY_CODES),
    omitted: countries.slice(MAX_COUNTRY_CODES),
  };
}

export interface YoutubeDropCounts {
  range: number;
  country: number;
  email: number;
  offer: number;
  format: number;
}

/**
 * What the agent tells the model about a YouTube search.
 *
 * Email-less channels are dropped inside youtube-creators, so the agent's own
 * count of creators that came back without an email stays at 0. Those drops
 * belong in the email-skip total, and in channels_read, or the model reports
 * "0 without an email" for a page that was mostly addresses missing.
 */
export function youtubeReadReport(input: {
  seen: number;
  noEmail: number;
  already: number;
  alreadySavedUpstream: number;
  dropped: YoutubeDropCounts;
  requireEmail: boolean;
}): {
  channels_read: number;
  skipped_without_email: number | undefined;
  skipped_already_saved: number;
  off_icp: number;
} {
  const d = input.dropped;
  return {
    channels_read: input.seen + d.range + d.country + d.email + d.offer + d.format + input.alreadySavedUpstream,
    skipped_without_email: input.requireEmail ? input.noEmail + d.email : undefined,
    skipped_already_saved: input.already + input.alreadySavedUpstream,
    off_icp: d.range + d.country + d.offer + d.format,
  };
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
  /** Set when the search was asked to check for a course or coaching offer. */
  offer?: OfferEvidence;
  /** Set when the search was asked to compare long-form with Shorts. */
  format?: FormatSplit;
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

/**
 * A search.list or channels.list failure on a later page.
 *
 * Timeouts and 5xx can be read again, so the caller gets the same page token
 * instead of a failed search. Quota, a bad key, and other 4xx stay errors
 * on every page, including a later one. The first page has no token to hand
 * back, so it keeps the error.
 */
export function laterPageListFailure(input: {
  thisPage: string | null;
  status: number;
  body: unknown;
}): { continuable: true; timedOut: boolean; note: string } | { continuable: false } {
  if (!input.thisPage || !isContinuableListFailure(input.status, input.body)) return { continuable: false };
  const timedOut = input.status === 0 || input.status === 408 || input.status === 504;
  return {
    continuable: true,
    timedOut,
    note: timedOut ? LATER_PAGE_TIMEOUT_NOTE : LATER_PAGE_RETRY_NOTE,
  };
}

function isContinuableListFailure(status: number, body: unknown): boolean {
  if (isTerminalYoutubeError(status, body)) return false;
  if (status === 0 || status === 408 || status === 504) return true;
  return status >= 500 && status <= 599;
}

function isTerminalYoutubeError(status: number, body: unknown): boolean {
  const errors = obj(obj(body).error).errors;
  const reason = Array.isArray(errors) ? str(obj(errors[0]).reason) : null;
  if (
    reason === "quotaExceeded" || reason === "dailyLimitExceeded" ||
    reason === "keyInvalid" || reason === "API_KEY_INVALID" ||
    reason === "accessNotConfigured" || reason === "SERVICE_DISABLED"
  ) return true;
  return status >= 400 && status < 500 && status !== 408;
}

/** The note saved on a lead made from a creator, so the follower count travels with it. */
export function creatorLeadNote(c: Creator): string {
  const parts = [`YouTube channel: ${c.url}`];
  if (c.subscribers !== null) parts.push(`${c.subscribers.toLocaleString("en-US")} subscribers`);
  if (c.videos !== null) parts.push(`${c.videos.toLocaleString("en-US")} videos`);
  if (c.country) parts.push(`country ${c.country}`);
  if (c.offer?.sells && c.offer.evidence) parts.push(`sells a course or coaching: ${c.offer.evidence}`);
  if (c.format) parts.push(c.format.summary);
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

// ---------------------------------------------------------------------------
// Strict fit checks, run before anything is saved.
//
// The agent used to save every channel that listed an email and judge fit
// afterwards, so a strict ask ("10k-200k, US/Canada/UK, sells a course, strong
// long-form") filled a workspace with hundreds of misses it then deleted.
// These checks let the search drop a channel before it becomes a lead.
// ---------------------------------------------------------------------------

/** Keep channels at or below a follower ceiling. A hidden count never passes a ceiling. */
export function atMost(creators: Creator[], maxSubscribers: number | null | undefined): Creator[] {
  if (!maxSubscribers || maxSubscribers <= 0) return creators;
  return creators.filter((c) => c.subscribers !== null && c.subscribers <= maxSubscribers);
}

/**
 * Keep channels whose own country setting is one of `countries`.
 *
 * YouTube's regionCode only biases which results come back; it never limits
 * them to that country, which is why Will's US/Canada/UK searches kept
 * returning channels set to India. A channel with no country set does not
 * pass, because nothing shows where it is.
 */
export function inCountries(creators: Creator[], countries: string[] | null | undefined): Creator[] {
  const wanted = (countries ?? []).map((c) => c.trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c));
  if (!wanted.length) return creators;
  // YouTube writes the United Kingdom as GB.
  const set = new Set(wanted.map((c) => (c === "UK" ? "GB" : c)));
  return creators.filter((c) => c.country !== null && set.has(c.country.toUpperCase()));
}

/** Countries whose channels mostly publish in English, for relevanceLanguage. */
const ENGLISH_COUNTRIES = new Set(["US", "CA", "GB", "UK", "AU", "NZ", "IE"]);
export function relevanceLanguageFor(countries: string[] | null | undefined): string | null {
  const list = (countries ?? []).map((c) => c.trim().toUpperCase()).filter(Boolean);
  return list.length > 0 && list.every((c) => ENGLISH_COUNTRIES.has(c)) ? "en" : null;
}

/**
 * Sites that sell courses, coaching, memberships or paid calls. A link to one
 * of these in a creator's own description is direct evidence they sell one.
 */
const OFFER_HOSTS = [
  "kajabi.com", "mykajabi.com", "teachable.com", "thinkific.com", "podia.com", "skool.com",
  "stan.store", "learnworlds.com", "kartra.com", "samcart.com", "thrivecart.com",
  "circle.so", "mightynetworks.com", "systeme.io", "clickfunnels.com", "myclickfunnels.com",
  "gohighlevel.com", "leadconnectorhq.com", "calendly.com", "cal.com", "tidycal.com",
  "maven.com", "udemy.com", "whop.com",
];

/** Words in the description that name a paid course or coaching offer. */
const OFFER_WORDS =
  /\b(online course|my course|courses?\b|coaching|coach(?:ed|es)? (?:program|you)|1[:-]1|one[- ]on[- ]one|mentorship|masterclass|academy|bootcamp|cohort|accelerator|program(?:me)? (?:to|for|that)|work with me|apply (?:now|here|to work)|book a (?:call|session)|enrol+|enroll)\b/i;

export interface OfferEvidence {
  /** True only with a link to a selling site, or offer words beside a link to the creator's own site. */
  sells: boolean;
  /** What showed it, quoted short, for the agent and the lead note. */
  evidence: string | null;
}

/** Hostname of an http(s) link, or null when it does not parse. */
export function linkHostname(link: string): string | null {
  try {
    const hostname = new URL(link).hostname.toLowerCase().replace(/\.+$/, "");
    return hostname || null;
  } catch {
    return null;
  }
}

/** Exact host or a subdomain: www.kajabi.com and jane.mykajabi.com, not medical.com. */
export function hostnameIs(hostname: string, host: string): boolean {
  const name = hostname.toLowerCase().replace(/\.+$/, "");
  const suffix = host.toLowerCase();
  return name === suffix || name.endsWith(`.${suffix}`);
}

/**
 * Second labels in public suffixes (amazon.co.uk, amazon.com.au).
 * A host is a storefront only when "amazon" is the label directly above that suffix.
 */
const AMAZON_PUBLIC_SUFFIX = new Set(["co", "com", "ac", "gov", "org", "net", "ne", "or", "go"]);

export function isAmazonStorefront(hostname: string): boolean {
  const labels = hostname.toLowerCase().replace(/\.+$/, "").split(".").filter(Boolean);
  const i = labels.lastIndexOf("amazon");
  if (i < 0 || i === labels.length - 1) return false;
  const rest = labels.length - i - 1;
  if (rest === 1) return true;
  return rest === 2 && AMAZON_PUBLIC_SUFFIX.has(labels[i + 1]);
}

const NON_OFFER_HOSTS = [
  "youtube.com", "youtu.be", "instagram.com", "tiktok.com", "twitter.com", "x.com",
  "facebook.com", "linkedin.com", "spotify.com",
];

/** Social and marketplace hosts. A creator's own site is anything else that parses. */
export function isNonOfferHost(hostname: string): boolean {
  return NON_OFFER_HOSTS.some((host) => hostnameIs(hostname, host)) || isAmazonStorefront(hostname);
}

/**
 * Whether the channel's own description shows a course or coaching offer.
 *
 * Strict on purpose: "coach" in a title is not an offer. It passes on a link
 * whose hostname is a known selling site (exact, or a subdomain of one), or
 * on offer words ("coaching program", "1:1", "my course", "work with me")
 * together with a link to the creator's own site. A substring match is not
 * enough: "cal.com" is inside medical.com, and "x.com" is inside netflix.com.
 */
export function offerEvidence(c: Pick<Creator, "description" | "links">): OfferEvidence {
  const links = c.links ?? [];
  const host = links.find((link) => {
    const name = linkHostname(link);
    return name !== null && OFFER_HOSTS.some((offerHost) => hostnameIs(name, offerHost));
  });
  if (host) return { sells: true, evidence: host };
  const m = (c.description ?? "").match(OFFER_WORDS);
  const ownLink = links.find((link) => {
    const name = linkHostname(link);
    return name !== null && !isNonOfferHost(name);
  });
  if (m && ownLink) return { sells: true, evidence: `"${m[0]}" with ${ownLink}` };
  return { sells: false, evidence: m ? `"${m[0]}" but no link to an offer` : null };
}

export type LongFormVerdict = "pass" | "fail" | "unknown" | "stop";

export interface CreatorPageFilter {
  kept: Creator[];
  dropped: { email: number; offer: number; format: number; already: number };
  /** Channel ids fully decided. The channel a "stop" landed on is not included. */
  checkedChannelIds: string[];
  /** Decided ids that were not kept. A re-read skips these and still returns passers. */
  droppedChannelIds: string[];
  /** True when a long-form check was not started and the rest of the page is unread. */
  cutShort: boolean;
}

/**
 * Decide which channels on one already-fetched page are kept.
 *
 * No target cutoff. The page was already fetched, and the following page
 * token is already known, so discarding the tail here would skip those
 * channels for good. "stop" ends the page before that channel is decided.
 * "unknown" (a timeout or a failed videos call) is a format drop, not a throw.
 * Already-saved urls skip the long-form check only: the Leads page still
 * wants to show them when it is not asking for that check.
 */
export async function filterCreatorPage(
  channels: Creator[],
  opts: {
    requireEmail?: boolean;
    requireOffer?: boolean;
    requireLongForm?: boolean;
    skipChannelIds?: ReadonlySet<string>;
    savedUrls?: ReadonlySet<string>;
    longForm?: (c: Creator) => Promise<LongFormVerdict> | LongFormVerdict;
  },
): Promise<CreatorPageFilter> {
  const skip = opts.skipChannelIds ?? new Set<string>();
  const saved = opts.savedUrls ?? new Set<string>();
  const kept: Creator[] = [];
  const dropped = { email: 0, offer: 0, format: 0, already: 0 };
  const checkedChannelIds: string[] = [];
  const droppedChannelIds: string[] = [];
  const drop = (id: string, kind: keyof typeof dropped) => {
    dropped[kind]++;
    checkedChannelIds.push(id);
    droppedChannelIds.push(id);
  };
  let cutShort = false;
  for (const c of channels) {
    if (skip.has(c.channel_id)) continue;
    if (opts.requireEmail && c.emails.length === 0) {
      drop(c.channel_id, "email");
      continue;
    }
    if (opts.requireOffer || opts.requireLongForm) c.offer = offerEvidence(c);
    if (opts.requireOffer && !c.offer?.sells) {
      drop(c.channel_id, "offer");
      continue;
    }
    if (opts.requireLongForm) {
      if (saved.has(c.url)) {
        drop(c.channel_id, "already");
        continue;
      }
      const verdict = await opts.longForm?.(c);
      if (verdict === "stop" || verdict === undefined) {
        cutShort = true;
        break;
      }
      if (verdict !== "pass") {
        drop(c.channel_id, "format");
        continue;
      }
    }
    checkedChannelIds.push(c.channel_id);
    if (!kept.some((k) => k.channel_id === c.channel_id)) kept.push(c);
  }
  return { kept, dropped, checkedChannelIds, droppedChannelIds, cutShort };
}

/** Seconds from an ISO 8601 duration such as PT1H2M3S. */
export function isoDurationSeconds(iso: string | null | undefined): number | null {
  const m = (iso ?? "").match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return null;
  const [, d, h, mi, s] = m.map((x) => Number(x ?? 0));
  return d * 86400 + h * 3600 + mi * 60 + s;
}

/** A Short is at most three minutes long. Longer than that counts as long-form. */
export const SHORT_MAX_SECONDS = 180;
/** At least this many long videos among recent uploads before long-form can be called strong. */
export const MIN_LONG_VIDEOS = 5;

export interface FormatSplit {
  long_videos: number;
  short_videos: number;
  long_median_views: number | null;
  short_median_views: number | null;
  /** Long-form clearly outperforms short-form, or there is little or no short-form at all. */
  long_form_strong: boolean;
  summary: string;
}

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
};

/**
 * Compare a channel's recent long videos with its recent Shorts by median views.
 *
 * Strong long-form against weak short-form means: at least MIN_LONG_VIDEOS long
 * videos, and either fewer than 3 Shorts, or long videos' median views at least
 * twice the Shorts' median.
 */
export function formatSplit(videos: unknown): FormatSplit {
  const items = Array.isArray(obj(videos).items) ? (obj(videos).items as unknown[]) : [];
  const long: number[] = [];
  const short: number[] = [];
  for (const item of items) {
    const secs = isoDurationSeconds(str(obj(obj(item).contentDetails).duration));
    const views = num(obj(obj(item).statistics).viewCount);
    if (secs === null || views === null || secs === 0) continue;
    (secs <= SHORT_MAX_SECONDS ? short : long).push(views);
  }
  const lm = median(long);
  const sm = median(short);
  const strong = long.length >= MIN_LONG_VIDEOS &&
    (short.length < 3 || (lm !== null && sm !== null && lm >= 2 * Math.max(sm, 1)));
  const summary = `${long.length} long (median ${formatCount(lm)} views) vs ${short.length} Shorts (median ${formatCount(sm)} views) in recent uploads`;
  return { long_videos: long.length, short_videos: short.length, long_median_views: lm, short_median_views: sm, long_form_strong: strong, summary };
}

/** A channel's uploads playlist id: UC... becomes UU.... */
export function uploadsPlaylistId(channelId: string): string | null {
  return /^UC[A-Za-z0-9_-]{22}$/.test(channelId) ? `UU${channelId.slice(2)}` : null;
}

/** Video ids from a playlistItems.list response. */
export function videoIdsFromPlaylist(playlist: unknown): string[] {
  const items = Array.isArray(obj(playlist).items) ? (obj(playlist).items as unknown[]) : [];
  const ids: string[] = [];
  for (const item of items) {
    const id = str(obj(obj(item).contentDetails).videoId) ?? str(obj(obj(obj(item).snippet).resourceId).videoId);
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

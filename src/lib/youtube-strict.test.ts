import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AGENT_YOUTUBE_QUOTA_BUDGET,
  MAX_COUNTRY_CODES,
  MAX_FORMAT_CHECKS,
  MAX_SEARCH_CALLS,
  PAGE_TARGET,
  UNITS_PER_SEARCH_CALL,
  YOUTUBE_FETCH_TIMEOUT_MS,
  YOUTUBE_LOAD_BUDGET_MS,
  atMost,
  canStartYoutubeLoad,
  capCountryCodes,
  LATER_PAGE_TIMEOUT_NOTE,
  MAX_RESUME_CHANNEL_IDS,
  filterCreatorPage,
  formatSplit,
  hostnameIs,
  LATER_PAGE_RETRY_NOTE,
  MAX_PAGE_TOKEN_LENGTH,
  PAGE_TOKEN_INVALID,
  laterPageListFailure,
  laterPageWallClock,
  inCountries,
  isAmazonStorefront,
  isTimeoutError,
  isoDurationSeconds,
  linkHostname,
  loadTimedOut,
  offerEvidence,
  packResumeToken,
  readPageToken,
  pageTokenAfterScan,
  relevanceLanguageFor,
  resumeChannelIds,
  unpackResumeToken,
  uploadsPlaylistId,
  videoIdsFromPlaylist,
  withinQuota,
  youtubeReadReport,
  type Creator,
} from "../../supabase/functions/_shared/youtube-creators";

const base: Creator = {
  channel_id: "UCabcdefghijklmnopqrstuv", title: "T", handle: null, url: "u", description: "",
  thumbnail: null, country: "US", subscribers: 50_000, videos: 100, views: 1, emails: [], links: [],
};
const ch = (o: Partial<Creator>): Creator => ({ ...base, ...o });

describe("strict YouTube fit checks", () => {
  it("drops channels over the ceiling or hiding their count", () => {
    const out = atMost([ch({ subscribers: 150_000 }), ch({ subscribers: 235_000 }), ch({ subscribers: null })], 200_000);
    expect(out.map((c) => c.subscribers)).toEqual([150_000]);
  });

  it("keeps only the countries asked for, reads UK as GB and drops unset", () => {
    const out = inCountries([ch({ country: "IN" }), ch({ country: "GB" }), ch({ country: null }), ch({ country: "ca" })], ["US", "CA", "UK"]);
    expect(out.map((c) => c.country)).toEqual(["GB", "ca"]);
  });

  it("asks YouTube for English results only for English-speaking countries", () => {
    expect(relevanceLanguageFor(["US", "CA", "UK"])).toBe("en");
    expect(relevanceLanguageFor(["US", "IN"])).toBeNull();
    expect(relevanceLanguageFor([])).toBeNull();
  });

  it("counts a link to a course or booking site as an offer", () => {
    expect(offerEvidence(ch({ links: ["https://jane.mykajabi.com/offer"] })).sells).toBe(true);
    expect(offerEvidence(ch({ links: ["https://calendly.com/jane/intro"] })).sells).toBe(true);
    expect(offerEvidence(ch({ links: ["https://www.kajabi.com/pricing"] })).sells).toBe(true);
    expect(offerEvidence(ch({ links: ["https://www.cal.com/jane"] })).sells).toBe(true);
    expect(offerEvidence(ch({ links: ["https://CALENDLY.COM/jane"] })).sells).toBe(true);
  });

  it("does not treat a hostname that merely contains an offer host as one", () => {
    // "cal.com" is a substring of medical.com and tropical.com.
    expect(offerEvidence(ch({ links: ["https://medical.com/team"] })).sells).toBe(false);
    expect(offerEvidence(ch({ links: ["https://tropical.com"] })).sells).toBe(false);
    expect(offerEvidence(ch({ links: ["https://www.medical.com/cal.com"] })).sells).toBe(false);
    // "whop.com" is a substring of showhop.com; "stan.store" of stan.storefront.com.
    expect(offerEvidence(ch({ links: ["https://showhop.com"] })).sells).toBe(false);
    expect(offerEvidence(ch({ links: ["https://stan.storefront.com"] })).sells).toBe(false);
    expect(offerEvidence(ch({ links: ["https://cal.com.evil.example/book"] })).sells).toBe(false);
    expect(offerEvidence(ch({ links: ["https://evil.com/?next=https://cal.com"] })).sells).toBe(false);
    expect(offerEvidence(ch({ links: ["https://evil.com/calendly.com/jane"] })).sells).toBe(false);
  });

  it("needs offer words and the creator's own site together", () => {
    expect(offerEvidence(ch({ description: "Join my coaching program", links: ["https://janedoe.com"] })).sells).toBe(true);
    expect(offerEvidence(ch({ description: "Join my coaching program", links: ["https://instagram.com/jane"] })).sells).toBe(false);
    expect(offerEvidence(ch({ description: "Business coach vlogs", links: ["https://janedoe.com"] })).sells).toBe(false);
    // The old exclusion regex matched "x.com" inside netflix.com and box.com,
    // and "amazon." inside myamazon.shop, so a real site was thrown out.
    expect(offerEvidence(ch({ description: "Join my coaching program", links: ["https://netflix.com/user"] })).sells).toBe(true);
    expect(offerEvidence(ch({ description: "Join my coaching program", links: ["https://box.com/files"] })).sells).toBe(true);
    expect(offerEvidence(ch({ description: "Join my coaching program", links: ["https://myamazon.shop"] })).sells).toBe(true);
    expect(offerEvidence(ch({ description: "Join my coaching program", links: ["https://janedoe.com/x.com"] })).sells).toBe(true);
    expect(offerEvidence(ch({ description: "Join my coaching program", links: ["https://x.com/jane"] })).sells).toBe(false);
    expect(offerEvidence(ch({ description: "Join my coaching program", links: ["https://www.youtube.com/c/jane"] })).sells).toBe(false);
    expect(offerEvidence(ch({ description: "Join my coaching program", links: ["https://amazon.com/shop"] })).sells).toBe(false);
    expect(offerEvidence(ch({ description: "Join my coaching program", links: ["https://www.amazon.co.uk/shop"] })).sells).toBe(false);
    expect(offerEvidence(ch({ description: "Join my coaching program", links: ["https://smile.amazon.com/x"] })).sells).toBe(false);
    expect(offerEvidence(ch({ description: "Join my coaching program", links: ["https://amazon.evil.com"] })).sells).toBe(true);
  });

  it("parses a host exactly or as a dot-suffix", () => {
    expect(linkHostname("https://WWW.KAJABI.COM/a")).toBe("www.kajabi.com");
    expect(linkHostname("not a url")).toBeNull();
    expect(hostnameIs("www.kajabi.com", "kajabi.com")).toBe(true);
    expect(hostnameIs("jane.mykajabi.com", "mykajabi.com")).toBe(true);
    expect(hostnameIs("medical.com", "cal.com")).toBe(false);
    expect(hostnameIs("notkajabi.com", "kajabi.com")).toBe(false);
    expect(isAmazonStorefront("amazon.co.uk")).toBe(true);
    expect(isAmazonStorefront("www.amazon.com.au")).toBe(true);
    expect(isAmazonStorefront("myamazon.shop")).toBe(false);
    expect(isAmazonStorefront("amazon.evil.com")).toBe(false);
    expect(isAmazonStorefront("notamazon.com")).toBe(false);
  });

  it("reads ISO durations", () => {
    expect(isoDurationSeconds("PT1H2M3S")).toBe(3723);
    expect(isoDurationSeconds("PT45S")).toBe(45);
    expect(isoDurationSeconds("bad")).toBeNull();
  });

  const v = (duration: string, views: number) => ({ contentDetails: { duration }, statistics: { viewCount: String(views) } });

  it("calls long-form strong when it beats Shorts by at least twice", () => {
    const items = [...Array(6)].map(() => v("PT12M", 10_000)).concat([...Array(4)].map(() => v("PT40S", 2_000)));
    expect(formatSplit({ items }).long_form_strong).toBe(true);
  });

  it("is not strong when Shorts do as well, or there are too few long videos", () => {
    const even = [...Array(6)].map(() => v("PT12M", 3_000)).concat([...Array(4)].map(() => v("PT40S", 2_000)));
    expect(formatSplit({ items: even }).long_form_strong).toBe(false);
    const few = [...Array(3)].map(() => v("PT12M", 30_000));
    expect(formatSplit({ items: few }).long_form_strong).toBe(false);
  });

  it("finds the uploads playlist and its video ids", () => {
    expect(uploadsPlaylistId("UCabcdefghijklmnopqrstuv")).toBe("UUabcdefghijklmnopqrstuv");
    expect(uploadsPlaylistId("bad")).toBeNull();
    expect(videoIdsFromPlaylist({ items: [{ contentDetails: { videoId: "a" } }, { contentDetails: { videoId: "a" } }, { snippet: { resourceId: { videoId: "b" } } }] })).toEqual(["a", "b"]);
  });
});

const many = (n: number, patch?: (i: number) => Partial<Creator>): Creator[] =>
  Array.from({ length: n }, (_, i) => ch({
    channel_id: `UC${String(i).padStart(22, "a")}`,
    url: `https://www.youtube.com/channel/${i}`,
    emails: ["a@b.co"],
    ...patch?.(i),
  }));

describe("a fetched page is not cut off at the page target", () => {
  it("keeps all 50 channels on a page when the load only asked for 25", async () => {
    const channels = many(50);
    const page = await filterCreatorPage(channels, { requireEmail: true });
    expect(page.kept).toHaveLength(50);
    expect(page.cutShort).toBe(false);
    // The Leads page sends no max, so the target is PAGE_TARGET. The following
    // token is returned only because the whole page was kept.
    expect(PAGE_TARGET).toBe(25);
    expect(pageTokenAfterScan(null, "PAGE2", page.cutShort)).toEqual({
      nextPageToken: "PAGE2",
      skippedRestOfPage: false,
      rereadPage: false,
    });
  });

  it("keeps the tail of a later page that fills the target", async () => {
    const first = await filterCreatorPage(many(30), {});
    const second = await filterCreatorPage(many(40), {});
    // Old behavior stopped at 50 and advanced to the page after this one,
    // so the last 20 passing channels were never returned.
    expect(first.kept.length + second.kept.length).toBe(70);
    expect(pageTokenAfterScan("PAGE2", "PAGE3", false).nextPageToken).toBe("PAGE3");
  });

  it("points a mid-page long-form stop back at the current page", async () => {
    let calls = 0;
    const channels = many(5);
    const page = await filterCreatorPage(channels, {
      requireLongForm: true,
      longForm: () => {
        calls++;
        return calls >= 3 ? "stop" : "pass";
      },
    });
    expect(page.kept.map((c) => c.channel_id)).toEqual(channels.slice(0, 2).map((c) => c.channel_id));
    expect(page.cutShort).toBe(true);
    expect(page.checkedChannelIds).toEqual(channels.slice(0, 2).map((c) => c.channel_id));
    expect(calls).toBe(3);
    expect(pageTokenAfterScan("PAGE2", "PAGE3", true)).toEqual({
      nextPageToken: "PAGE2",
      skippedRestOfPage: false,
      rereadPage: true,
    });
  });

  it("flags the first page's unread tail, which has no token of its own", () => {
    expect(pageTokenAfterScan(null, "PAGE2", true)).toEqual({
      nextPageToken: "PAGE2",
      skippedRestOfPage: true,
      rereadPage: true,
    });
  });

  it("counts a timed-out format check as a drop and does not check past a stop", async () => {
    const channels = many(3);
    const seen: string[] = [];
    const page = await filterCreatorPage(channels, {
      requireLongForm: true,
      longForm: (c) => {
        seen.push(c.channel_id);
        if (seen.length === 1) return "unknown";
        return "stop";
      },
    });
    expect(page.dropped.format).toBe(1);
    expect(page.kept).toHaveLength(0);
    expect(page.cutShort).toBe(true);
    expect(seen).toEqual(channels.slice(0, 2).map((c) => c.channel_id));
  });

  it("skips channels already decided or already saved before the long-form check", async () => {
    const channels = many(4);
    const checked: string[] = [];
    const page = await filterCreatorPage(channels, {
      requireLongForm: true,
      skipChannelIds: new Set([channels[0].channel_id]),
      savedUrls: new Set([channels[1].url]),
      longForm: (c) => {
        checked.push(c.channel_id);
        return "pass";
      },
    });
    expect(checked).toEqual([channels[2].channel_id, channels[3].channel_id]);
    expect(page.dropped.already).toBe(1);
    expect(page.kept.map((c) => c.channel_id)).toEqual([channels[2].channel_id, channels[3].channel_id]);
    expect(page.checkedChannelIds).not.toContain(channels[0].channel_id);
  });

  it("drops a channel with no email before any long-form check", async () => {
    const channels = many(2, (i) => (i === 0 ? { emails: [] } : {}));
    const page = await filterCreatorPage(channels, {
      requireEmail: true,
      requireLongForm: true,
      longForm: () => "pass",
    });
    expect(page.dropped.email).toBe(1);
    expect(page.kept).toHaveLength(1);
    expect(page.kept[0].channel_id).toBe(channels[1].channel_id);
  });
});

describe("email skips and the country cap", () => {
  it("adds server-side email drops to the skip count and to channels read", () => {
    const report = youtubeReadReport({
      seen: 2,
      noEmail: 0,
      already: 1,
      alreadySavedUpstream: 3,
      dropped: { range: 4, country: 5, email: 6, offer: 7, format: 8 },
      requireEmail: true,
    });
    // The agent used to report 0 here, because the function had already removed them.
    expect(report.skipped_without_email).toBe(6);
    expect(report.channels_read).toBe(2 + 4 + 5 + 6 + 7 + 8 + 3);
    expect(report.skipped_already_saved).toBe(4);
    expect(report.off_icp).toBe(4 + 5 + 7 + 8);
  });

  it("leaves the email field off when an email was not required", () => {
    const report = youtubeReadReport({
      seen: 1,
      noEmail: 0,
      already: 0,
      alreadySavedUpstream: 0,
      dropped: { range: 0, country: 0, email: 4, offer: 0, format: 0 },
      requireEmail: false,
    });
    expect(report.skipped_without_email).toBeUndefined();
    expect(report.channels_read).toBe(5);
  });

  it("caps a country list past 20 and names what was left off", () => {
    const codes = ["US", "CA", "GB", "AU", "NZ", "IE", "DE", "FR", "ES", "IT", "NL", "SE", "NO", "DK", "FI", "PT", "BE", "AT", "CH", "PL", "JP"];
    const capped = capCountryCodes([...codes, "us", "USA", "", "uk"]);
    expect(MAX_COUNTRY_CODES).toBe(20);
    expect(capped.countries).toEqual(codes.slice(0, 20));
    expect(capped.omitted).toEqual(["JP", "UK"]);
  });

  it("keeps a short list, including duplicates collapsed", () => {
    expect(capCountryCodes(["us", "US", "ca", "nope"]).countries).toEqual(["US", "CA"]);
    expect(capCountryCodes(["us", "CA"]).omitted).toEqual([]);
    expect(capCountryCodes("nope" as unknown as unknown[]).countries).toEqual([]);
  });
});

describe("one search cannot spend the day's YouTube quota", () => {
  it("caps an agent tool call at the old 4 × 3 × 101 budget", () => {
    expect(AGENT_YOUTUBE_QUOTA_BUDGET).toBe(4 * MAX_SEARCH_CALLS * UNITS_PER_SEARCH_CALL);
    expect(AGENT_YOUTUBE_QUOTA_BUDGET).toBe(1212);
    expect(canStartYoutubeLoad(0, true)).toBe(true);
    expect(canStartYoutubeLoad(1110, true)).toBe(false);
    expect(canStartYoutubeLoad(1110, false)).toBe(true);
    expect(canStartYoutubeLoad(1212, false)).toBe(false);
    expect(withinQuota(1200, 101, 1212)).toBe(false);
    expect(withinQuota(100, 2, undefined)).toBe(true);
  });

  it("treats a few seconds as a timed-out request and bounds a load's wall clock", () => {
    expect(YOUTUBE_FETCH_TIMEOUT_MS).toBeGreaterThanOrEqual(3_000);
    expect(YOUTUBE_FETCH_TIMEOUT_MS).toBeLessThanOrEqual(8_000);
    expect(loadTimedOut(0, YOUTUBE_LOAD_BUDGET_MS)).toBe(true);
    expect(loadTimedOut(0, YOUTUBE_LOAD_BUDGET_MS - 1)).toBe(false);
    expect(YOUTUBE_LOAD_BUDGET_MS).toBeLessThanOrEqual(25_000);
    const timeout = new Error("timed out");
    timeout.name = "TimeoutError";
    expect(isTimeoutError(timeout)).toBe(true);
    expect(isTimeoutError(new Error("nope"))).toBe(false);
    expect(MAX_FORMAT_CHECKS).toBe(25);
  });
});

describe("the search and the agent use those guards", () => {
  const FN = readFileSync("supabase/functions/youtube-creators/index.ts", "utf8");
  const AGENT = readFileSync("supabase/functions/agent-chat/index.ts", "utf8");

  it("does not stop a page because the target was reached", () => {
    expect(FN).not.toContain("creators.length >= target");
    expect(FN).toContain("filterCreatorPage");
    expect(FN).toContain("pageTokenAfterScan");
    expect(FN).toContain("while (shouldFetchMore(creators.length, target, calls, nextPageToken, maxCalls))");
  });

  it("times out every YouTube call and stops a load that runs long or over budget", () => {
    expect(FN).toContain("AbortSignal.timeout(YOUTUBE_FETCH_TIMEOUT_MS)");
    expect(FN).toContain("loadTimedOut(");
    expect(FN).toContain("withinQuota(");
    expect(FN).toContain('return "unknown"');
    expect(FN).toContain('return "stop"');
  });

  it("counts dropped emails, caps countries, and caps the agent's quota", () => {
    expect(AGENT).toContain("youtubeReadReport");
    expect(AGENT).toContain("report.skipped_without_email");
    expect(AGENT).toContain("report.channels_read");
    expect(AGENT).toContain("capCountryCodes");
    expect(AGENT).toContain("countriesNote");
    expect(AGENT).toContain("canStartYoutubeLoad");
    expect(AGENT).toContain("quota_budget:");
    expect(AGENT).toContain("skip_channel_ids");
    expect(AGENT).toContain("page_unfinished");
    expect(AGENT).toContain("pageToken = requestedToken");
    expect(FN).toContain("capCountryCodes");
  });
});

describe("a later call skips channels already decided", () => {
  it("carries kept and dropped channel ids on the resume token", async () => {
    const channels = many(3);
    const kept = channels[0].channel_id;
    const dropped = channels[1].channel_id;
    const token = packResumeToken("PAGE2", [kept, dropped]);
    const again = unpackResumeToken(token);
    expect(again.pageToken).toBe("PAGE2");
    expect(again.skipChannelIds).toEqual([kept, dropped]);
    let checks = 0;
    const page = await filterCreatorPage(channels, {
      requireLongForm: true,
      skipChannelIds: new Set(again.skipChannelIds),
      longForm: () => {
        checks++;
        return "fail";
      },
    });
    expect(checks).toBe(1);
    expect(page.kept).toHaveLength(0);
    expect(page.dropped.format).toBe(1);
    expect(page.checkedChannelIds).toEqual([channels[2].channel_id]);
  });

  it("leaves a plain YouTube token alone and caps the carried ids at one page", () => {
    expect(unpackResumeToken("CAUQAA+=")).toEqual({ pageToken: "CAUQAA+=", skipChannelIds: [] });
    expect(unpackResumeToken(null)).toEqual({ pageToken: null, skipChannelIds: [] });
    const ids = Array.from({ length: 80 }, (_, i) => `UC${String(i).padStart(22, "b")}`);
    const packed = packResumeToken("PAGE9", ids);
    const back = unpackResumeToken(packed!);
    expect(back.pageToken).toBe("PAGE9");
    expect(back.skipChannelIds).toEqual(ids.slice(-MAX_RESUME_CHANNEL_IDS));
    expect(MAX_RESUME_CHANNEL_IDS).toBe(50);
    expect(packed!.length).toBeLessThan(2_000);
    // The first page has no YouTube token. The decided ids still travel.
    const first = unpackResumeToken(packResumeToken(null, [ids[0], ids[0]]));
    expect(first).toEqual({ pageToken: null, skipChannelIds: [ids[0]] });
    expect(resumeChannelIds(["", "bad id", ids[1]])).toEqual([ids[1]]);
  });

  it("is what the agent packs into next_page_token and unpacks on the next call", () => {
    const AGENT = readFileSync("supabase/functions/agent-chat/index.ts", "utf8");
    expect(AGENT).toContain("readPageToken(args.page_token)");
    expect(AGENT).toContain("if (!token.ok) return { error: token.error }");
    expect(AGENT).toContain("packResumeToken(pageToken, carryIds)");
    expect(AGENT).toContain("rememberDecided(checked)");
    expect(AGENT).toContain("rememberDecided(droppedIds)");
  });
});

describe("a page token that is too long or broken", () => {
  it("rejects an oversized token before decoding it", () => {
    const huge = "yt1:" + "a".repeat(MAX_PAGE_TOKEN_LENGTH);
    expect(readPageToken(huge)).toEqual({ ok: false, error: PAGE_TOKEN_INVALID });
    expect(huge.length).toBeGreaterThan(MAX_PAGE_TOKEN_LENGTH);
  });

  it("rejects a resume token whose page part does not decode", () => {
    expect(readPageToken("yt1:%E0%A4%A:UCaaaaaaaaaaaaaaaaaaaaaa")).toEqual({ ok: false, error: PAGE_TOKEN_INVALID });
    expect(readPageToken("yt1:noseparator")).toEqual({ ok: false, error: PAGE_TOKEN_INVALID });
  });

  it("still accepts a normal token and a packed one", () => {
    expect(readPageToken(undefined)).toEqual({ ok: true, pageToken: null, skipChannelIds: [] });
    expect(readPageToken("CAUQAA")).toEqual({ ok: true, pageToken: "CAUQAA", skipChannelIds: [] });
    const packed = packResumeToken("PAGE2", ["UCaaaaaaaaaaaaaaaaaaaaaa"]);
    expect(packed!.length).toBeLessThan(MAX_PAGE_TOKEN_LENGTH);
    expect(readPageToken(packed)).toEqual({
      ok: true,
      pageToken: "PAGE2",
      skipChannelIds: ["UCaaaaaaaaaaaaaaaaaaaaaa"],
    });
    expect(readPageToken(1).ok).toBe(false);
  });
});

describe("a later page that runs out of time is not a failed search", () => {
  it("is continuable only when nothing was kept and the page has a token", () => {
    expect(laterPageWallClock({ kept: 0, thisPage: "PAGE2" })).toBe(true);
    expect(laterPageWallClock({ kept: 0, thisPage: null })).toBe(false);
    expect(laterPageWallClock({ kept: 4, thisPage: "PAGE2" })).toBe(false);
    expect(LATER_PAGE_TIMEOUT_NOTE).toContain("next_page_token");
    expect(LATER_PAGE_TIMEOUT_NOTE).toContain("nothing failed");
  });

  it("returns that note from the search instead of the timeout error", () => {
    const FN = readFileSync("supabase/functions/youtube-creators/index.ts", "utf8");
    const clock = FN.indexOf("laterPageWallClock({ kept: creators.length, thisPage })");
    const error = FN.indexOf('return json({ error: "YouTube search timed out. Try again in a minute." }, 502)', clock);
    expect(clock).toBeGreaterThan(-1);
    expect(error).toBeGreaterThan(clock);
    expect(FN).toContain("timed_out: true, note: LATER_PAGE_TIMEOUT_NOTE");
    const AGENT = readFileSync("supabase/functions/agent-chat/index.ts", "utf8");
    expect(AGENT).toContain("searchTimedOut = r?.timed_out === true");
    expect(AGENT).toContain("timed_out: true");
  });

  it("turns a later-page timeout or 5xx into a continuable result, and keeps quota and 4xx", () => {
    const quota = { error: { errors: [{ reason: "quotaExceeded" }] } };
    expect(laterPageListFailure({ thisPage: "PAGE2", status: 0, body: {} })).toEqual({
      continuable: true,
      timedOut: true,
      note: LATER_PAGE_TIMEOUT_NOTE,
    });
    expect(laterPageListFailure({ thisPage: "PAGE2", status: 503, body: {} })).toEqual({
      continuable: true,
      timedOut: false,
      note: LATER_PAGE_RETRY_NOTE,
    });
    expect(laterPageListFailure({ thisPage: "PAGE2", status: 504, body: {} }).continuable).toBe(true);
    expect(laterPageListFailure({ thisPage: null, status: 0, body: {} })).toEqual({ continuable: false });
    expect(laterPageListFailure({ thisPage: null, status: 503, body: {} })).toEqual({ continuable: false });
    expect(laterPageListFailure({ thisPage: "PAGE2", status: 403, body: quota })).toEqual({ continuable: false });
    expect(laterPageListFailure({ thisPage: "PAGE2", status: 400, body: {} })).toEqual({ continuable: false });
    expect(laterPageListFailure({ thisPage: "PAGE2", status: 429, body: {} })).toEqual({ continuable: false });
    const FN = readFileSync("supabase/functions/youtube-creators/index.ts", "utf8");
    const search = FN.indexOf("youtube-creators search.list failed");
    const channels = FN.indexOf("youtube-creators channels.list failed");
    expect(FN.indexOf("laterPageListFailure({ thisPage, status: searchRes.status", search)).toBeGreaterThan(search);
    expect(FN.indexOf("laterPageListFailure({ thisPage, status: channelsRes.status", channels)).toBeGreaterThan(channels);
    expect(search).toBeLessThan(FN.indexOf('return json({ error: message }, 502)', search));
    expect(channels).toBeLessThan(FN.indexOf('return json({ error: message }, 502)', channels));
  });

  it("carries a finished page's drops, not its passers, when the agent reads that page again", async () => {
    const channels = many(3);
    const page = await filterCreatorPage(channels, {
      requireLongForm: true,
      longForm: (c) => (c.channel_id === channels[1].channel_id ? "fail" : "pass"),
    });
    expect(page.droppedChannelIds).toEqual([channels[1].channel_id]);
    expect(page.kept.map((c) => c.channel_id)).toEqual([channels[0].channel_id, channels[2].channel_id]);
    const again = await filterCreatorPage(channels, {
      requireLongForm: true,
      skipChannelIds: new Set(page.droppedChannelIds),
      longForm: () => "pass",
    });
    expect(again.kept.map((c) => c.channel_id)).toEqual([channels[0].channel_id, channels[2].channel_id]);
    const AGENT = readFileSync("supabase/functions/agent-chat/index.ts", "utf8");
    expect(AGENT).toContain("rememberDecided(droppedIds)");
    expect(AGENT).toContain("rewound = true");
  });
});

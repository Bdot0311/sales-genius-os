import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MAX_CREATORS,
  MAX_SEARCH_CALLS,
  PAGE_TARGET,
  UNITS_PER_SEARCH_CALL,
  shouldFetchMore,
  nextCreatorPage,
  YOUTUBE_KEY_SECRET,
  atLeast,
  channelIdsFromSearch,
  creatorLeadNote,
  creatorsFromChannels,
  emailsIn,
  linksIn,
  youtubeErrorMessage,
  formatCount,
  parseFollowerFloor,
} from "../../supabase/functions/_shared/youtube-creators";

const search = {
  nextPageToken: "CAUQAA",
  items: [
    { id: { kind: "youtube#channel", channelId: "UCb" }, snippet: { channelId: "UCb" } },
    { id: { kind: "youtube#channel", channelId: "UCa" }, snippet: { channelId: "UCa" } },
    { id: { kind: "youtube#channel", channelId: "UCa" } },
    { id: { kind: "youtube#channel", channelId: "UCgone" } },
  ],
};

const channels = {
  items: [
    {
      id: "UCa",
      snippet: {
        title: "Sales Daily",
        customUrl: "@salesdaily",
        country: "US",
        description: "Cold email breakdowns.\nBusiness: Team@SalesDaily.co. Site https://salesdaily.co, logo@2x.png",
        thumbnails: { default: { url: "https://yt3.example/a.jpg" } },
      },
      statistics: { subscriberCount: "48200", videoCount: "310", viewCount: "9000000", hiddenSubscriberCount: false },
    },
    {
      id: "UCb",
      snippet: { title: "Quiet Channel", description: "" },
      statistics: { hiddenSubscriberCount: true, videoCount: "12" },
    },
  ],
};

describe("resuming a page that filled early", () => {
  it("advances when the whole page was read", () => {
    expect(nextCreatorPage("PAGE1", "PAGE2", false)).toEqual({ token: "PAGE2", skippedRestOfPage: false });
    expect(nextCreatorPage(null, null, false)).toEqual({ token: null, skippedRestOfPage: false });
  });

  it("hands back the token of the page that was cut short", () => {
    expect(nextCreatorPage("PAGE2", "PAGE3", true)).toEqual({ token: "PAGE2", skippedRestOfPage: false });
  });

  it("says the first page's unread tail was skipped", () => {
    expect(nextCreatorPage(null, "PAGE2", true)).toEqual({ token: "PAGE2", skippedRestOfPage: true });
  });
});

describe("turning YouTube's two answers into creators", () => {
  it("keeps the search's order, drops duplicates and channels the second call did not return", () => {
    const ids = channelIdsFromSearch(search);
    expect(ids).toEqual(["UCb", "UCa", "UCgone"]);
    const creators = creatorsFromChannels(channels, ids);
    expect(creators.map((c) => c.channel_id)).toEqual(["UCb", "UCa"]);
  });

  it("reads follower counts, handle links and the email a creator published", () => {
    const [, a] = creatorsFromChannels(channels, channelIdsFromSearch(search));
    expect(a.subscribers).toBe(48200);
    expect(a.videos).toBe(310);
    expect(a.url).toBe("https://www.youtube.com/@salesdaily");
    expect(a.country).toBe("US");
    expect(a.emails).toEqual(["team@salesdaily.co"]);
    expect(a.links).toEqual(["https://salesdaily.co"]);
    expect(a.thumbnail).toBe("https://yt3.example/a.jpg");
  });

  it("treats a hidden follower count as unknown, never as zero", () => {
    const [b] = creatorsFromChannels(channels, ["UCb"]);
    expect(b.subscribers).toBeNull();
    expect(b.url).toBe("https://www.youtube.com/channel/UCb");
    expect(atLeast([b], 1000)).toEqual([]);
    expect(atLeast([b], 0)).toEqual([b]);
  });

  it("applies a follower floor", () => {
    const creators = creatorsFromChannels(channels, ["UCa", "UCb"]);
    expect(atLeast(creators, 50_000)).toEqual([]);
    expect(atLeast(creators, 10_000).map((c) => c.channel_id)).toEqual(["UCa"]);
  });

  it("survives empty and malformed answers", () => {
    expect(channelIdsFromSearch(null)).toEqual([]);
    expect(channelIdsFromSearch({ items: "nope" })).toEqual([]);
    expect(creatorsFromChannels({}, ["UCa"])).toEqual([]);
  });
});

describe("emails and links in a description", () => {
  it("lower-cases, de-duplicates and skips image names", () => {
    expect(emailsIn("a@b.co A@B.CO. icon@3x.webp")).toEqual(["a@b.co"]);
  });
  it("trims trailing punctuation from links", () => {
    expect(linksIn("see https://x.io/page, and http://y.io.")).toEqual(["https://x.io/page", "http://y.io"]);
  });
});

describe("what the user is told", () => {
  it("names the daily allowance when the quota is spent", () => {
    const body = { error: { errors: [{ reason: "quotaExceeded" }] } };
    expect(youtubeErrorMessage(403, body)).toContain("allowance is used up");
  });
  it("names the secret when the key is rejected", () => {
    const body = { error: { errors: [{ reason: "keyInvalid" }] } };
    expect(youtubeErrorMessage(400, body)).toContain(YOUTUBE_KEY_SECRET);
  });
  it("says the email on a saved lead is unverified", () => {
    const [, a] = creatorsFromChannels(channels, ["UCb", "UCa"]);
    const note = creatorLeadNote(a);
    expect(note).toContain("48,200 subscribers");
    expect(note).toContain("not verified");
  });
  it("reads a follower minimum the way people type one", () => {
    expect(parseFollowerFloor("10k")).toBe(10_000);
    expect(parseFollowerFloor("1.5M")).toBe(1_500_000);
    expect(parseFollowerFloor("25,000")).toBe(25_000);
    expect(parseFollowerFloor("")).toBeNull();
    expect(parseFollowerFloor("lots")).toBeNull();
    expect(formatCount(48200)).toBe("48K");
    expect(formatCount(1_250_000)).toBe("1.3M");
    expect(formatCount(null)).toBe("hidden");
  });
});

const FN = readFileSync("supabase/functions/youtube-creators/index.ts", "utf8");
const LEADS = readFileSync("src/pages/Leads.tsx", "utf8");
const SQL = readFileSync("supabase/migrations/20261204230000_youtube_creator_grants.sql", "utf8");
const DRIZZLE = readFileSync("drizzle/migrations/0110_youtube_creator_grants.sql", "utf8");

describe("granted one workspace at a time", () => {
  it("refuses a search before calling YouTube unless the workspace is granted", () => {
    const search = FN.slice(FN.indexOf("// search"));
    expect(search.indexOf("if (!enabled)")).toBeGreaterThan(-1);
    expect(search.indexOf("if (!enabled)")).toBeLessThan(search.indexOf("fetch("));
    // A teammate is covered by their team owner's grant.
    expect(FN).toContain('.from("team_members")');
    expect(FN).toContain('.eq("user_id", owner)');
  });

  it("keeps the admin actions to admins", () => {
    const adminBlock = FN.slice(FN.indexOf('if (b.action === "admin_list"'), FN.indexOf("// The workspace this user belongs to"));
    expect(adminBlock.indexOf("isAdmin()")).toBeLessThan(adminBlock.indexOf(".upsert("));
  });

  it("reads the key from the named secret and never takes one from the request", () => {
    expect(FN).toContain("Deno.env.get(YOUTUBE_KEY_SECRET)");
    expect(FN).not.toMatch(/b\.key|api_key:/);
  });

  it("shows the Creators tab only when the function says the workspace is granted", () => {
    expect(LEADS).toContain("creatorsEnabled ? [...SEARCH_MODES, CREATORS_MODE] : SEARCH_MODES");
    expect(LEADS).toMatch(/\{creatorsEnabled && \(\s*<TabsContent value="creators"/);
    expect(LEADS).toContain('{ value: "creators", label: "Creators" }');
  });

  it("caps a page of results", () => {
    expect(MAX_CREATORS).toBeLessThanOrEqual(50);
    expect(FN).toContain("max(MAX_CREATORS)");
  });

  it("keeps the two migration streams the same but for their header", () => {
    const body = (s: string) => s.slice(s.indexOf("-- The same per-workspace grant"));
    expect(body(DRIZZLE)).toBe(body(SQL));
    expect(SQL).toContain("ENABLE ROW LEVEL SECURITY");
    expect(SQL).toContain("REVOKE ALL ON public.youtube_creator_grants FROM PUBLIC, anon");
  });
});

/**
 * The admin card said "not set up yet" both when the grant table was missing
 * and when the function was not deployed, which sent Brandon looking at the
 * API key, the one thing that was fine. Each cause now says what fixes it.
 */
describe("the admin card says which part is missing", () => {
  const CARD = readFileSync("src/components/admin/YouTubeCreatorAccessCard.tsx", "utf8");
  const FN = readFileSync("supabase/functions/youtube-creators/index.ts", "utf8");

  it("names the edge function when it does not answer", () => {
    expect(CARD).toContain("edgeErrorMessage(error, NOT_DEPLOYED)");
    expect(CARD).toContain("deploy the youtube-creators edge function");
  });

  it("names the migration when the table is missing", () => {
    expect(FN).toContain("apply the pending migration 20261204230000_youtube_creator_grants.sql");
  });

  it("keeps the missing key a separate message", () => {
    expect(CARD).toContain("The YOUTUBE_API_KEY secret is not set");
    expect(CARD).not.toContain('"YouTube creator search is not set up yet."');
  });
});

/**
 * Brandon saw 7 channels for "B2B Sales" with a 10k floor and had to press
 * "More channels" for each next handful: the function asked YouTube for 25 and
 * the floor dropped the rest. A load now fills a page, and the next one loads
 * on scroll.
 */
describe("a search fills a page and keeps loading on scroll", () => {
  const FN = readFileSync("supabase/functions/youtube-creators/index.ts", "utf8");
  const UI = readFileSync("src/components/dashboard/YouTubeCreatorSearch.tsx", "utf8");

  it("asks YouTube for its largest page, which costs the same quota", () => {
    expect(MAX_CREATORS).toBe(50);
    expect(FN).toContain('searchUrl.searchParams.set("maxResults", String(MAX_CREATORS))');
  });

  it("reads further pages only while a page is short, YouTube has more, and the budget lasts", () => {
    expect(shouldFetchMore(7, PAGE_TARGET, 1, "tok")).toBe(true);
    expect(shouldFetchMore(PAGE_TARGET, PAGE_TARGET, 1, "tok")).toBe(false);
    expect(shouldFetchMore(7, PAGE_TARGET, 1, null)).toBe(false);
    expect(shouldFetchMore(7, PAGE_TARGET, MAX_SEARCH_CALLS, "tok")).toBe(false);
    expect(FN).toContain("while (shouldFetchMore(creators.length, target, calls, nextPageToken, maxCalls))");
    expect(shouldFetchMore(7, PAGE_TARGET, MAX_SEARCH_CALLS, "tok", MAX_SEARCH_CALLS + 2)).toBe(true);
  });

  it("caps one load's quota at a few hundred units of the free 10,000", () => {
    expect(MAX_SEARCH_CALLS * UNITS_PER_SEARCH_CALL).toBeLessThanOrEqual(303);
    expect(FN).toContain("quota_units: calls * UNITS_PER_SEARCH_CALL");
  });

  it("never lists one channel twice across the pages of a load", () => {
    expect(FN).toContain("if (!creators.some((k) => k.channel_id === c.channel_id)) creators.push(c);");
  });

  it("loads the next page when the end of the list scrolls into view, with the button kept as a fallback", () => {
    expect(UI).toContain("new IntersectionObserver(");
    expect(UI).toContain("void run(nextPage)");
    expect(UI).toContain("More channels");
  });

  it("pages the search as it was run, not the form as it is now", () => {
    expect(UI).toContain("if (pageToken && params.current)");
    expect(UI).toContain("body: { action: \"search\", ...search,");
  });

  it("stops loading by itself after an error or a thin page", () => {
    const errorBlock = UI.slice(UI.indexOf("if (message) {"), UI.indexOf("const found"));
    expect(errorBlock).toContain("setNextPage(null)");
    expect(UI).toContain("setAutoMore(found.length >= AUTO_LOAD_MIN_KEPT)");
    expect(UI).toContain("if (!el || !nextPage || !autoMore) return;");
  });
});

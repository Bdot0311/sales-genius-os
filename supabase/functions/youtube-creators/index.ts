// youtube-creators — find YouTube creators for the Leads page.
//
// Off for every workspace until an admin grants it, the same way agent
// missions and visitor intelligence are switched on: one row per workspace
// owner in youtube_creator_grants. A teammate is covered by their team
// owner's row.
//
// The search runs on the YouTube Data API v3 with the owner's own key, read
// from the YOUTUBE_API_KEY secret. It spends that key's daily quota, not
// search credits: 101 of the free 10,000 units per page of up to 50 channels,
// and up to three pages (303 units) when a follower floor filters most out.
// Each YouTube call has a short timeout. A strict load also stops at a wall
// clock, and the agent caps one tool call near the old 1,212-unit budget.
//
// Actions:
//   status      → { enabled, configured } for the signed-in user's workspace
//   search      → creators matching a query, with follower counts
//   admin_list  → every grant (admins only)
//   admin_set   → grant or revoke a workspace by its owner's email (admins only)
//
// The admin card and the Leads tab go through here rather than reading the
// table, because src/integrations/supabase/types.ts is regenerated from the
// live database and a .from("youtube_creator_grants") call would not typecheck
// until the migration is published.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@^2.76.1";
import { z } from "npm:zod@3.23.8";
import {
  MAX_CREATORS,
  PAGE_TARGET,
  UNITS_PER_SEARCH_CALL,
  YOUTUBE_KEY_SECRET,
  atLeast,
  atMost,
  inCountries,
  relevanceLanguageFor,
  formatSplit,
  uploadsPlaylistId,
  videoIdsFromPlaylist,
  MAX_SEARCH_CALLS,
  MAX_STRICT_SEARCH_CALLS,
  MAX_FORMAT_CHECKS,
  MAX_COUNTRY_CODES,
  MAX_SKIP_CHANNEL_IDS,
  YOUTUBE_FETCH_TIMEOUT_MS,
  shouldFetchMore,
  withinQuota,
  loadTimedOut,
  isTimeoutError,
  pageTokenAfterScan,
  laterPageWallClock,
  laterPageListFailure,
  LATER_PAGE_TIMEOUT_NOTE,
  capCountryCodes,
  filterCreatorPage,
  type Creator,
  type LongFormVerdict,
  channelIdsFromSearch,
  creatorsFromChannels,
  youtubeErrorMessage,
} from "../_shared/youtube-creators.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const API = "https://www.googleapis.com/youtube/v3";

const Body = z.object({
  action: z.enum(["status", "search", "admin_list", "admin_set"]),
  query: z.string().max(200).optional(),
  max: z.number().int().min(1).max(MAX_CREATORS).optional(),
  country: z.string().regex(/^[A-Za-z]{2}$/).optional(),
  min_subscribers: z.number().int().min(0).max(1_000_000_000).optional(),
  max_subscribers: z.number().int().min(0).max(1_000_000_000).optional(),
  // Channels whose own country setting is one of these; "UK" is read as GB.
  // Longer than MAX_COUNTRY_CODES is capped in the handler and named in
  // countries_note, so the 21st code is not a 400 for the whole search.
  countries: z.array(z.string().regex(/^[A-Za-z]{2}$/)).max(100).optional(),
  // Units this load may still spend. The agent passes what its tool call has left.
  quota_budget: z.number().int().min(0).max(20_000).optional(),
  // Channels already decided on a page the caller is reading again.
  skip_channel_ids: z.array(z.string().min(1).max(80)).max(MAX_SKIP_CHANNEL_IDS).optional(),
  // Strict checks, run before a channel is returned.
  require_email: z.boolean().optional(),
  require_offer: z.boolean().optional(),
  require_long_form: z.boolean().optional(),
  page_token: z.string().max(200).optional(),
  email: z.string().email().max(320).optional(),
  enabled: z.boolean().optional(),
});

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  try {
    const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
    if (!token) return json({ error: "Missing authorization header" }, 401);
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user) return json({ error: "Unauthorized" }, 401);

    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return json({ error: "Invalid request", details: parsed.error.flatten().fieldErrors }, 400);
    const b = parsed.data;

    const isAdmin = async () => {
      const { data } = await admin.rpc("has_role", { _user_id: user.id, _role: "admin" });
      return data === true;
    };

    if (b.action === "admin_list" || b.action === "admin_set") {
      if (!(await isAdmin())) return json({ error: "Admins only" }, 403);

      if (b.action === "admin_set") {
        const email = (b.email ?? "").trim().toLowerCase();
        if (!email) return json({ error: "An email is required." }, 400);
        const { data: profile, error } = await admin
          .from("profiles").select("id, email").eq("email", email).maybeSingle();
        if (error) return json({ error: error.message }, 500);
        if (!profile) return json({ error: "No workspace with that email." }, 404);
        const { error: writeError } = await admin.from("youtube_creator_grants").upsert({
          user_id: profile.id,
          enabled: b.enabled !== false,
          enabled_by: user.id,
          note: profile.email,
        });
        if (writeError) return json({ error: writeError.message }, 500);
      }

      const { data: grants, error } = await admin
        .from("youtube_creator_grants")
        .select("user_id, enabled, note, updated_at")
        .order("updated_at", { ascending: false });
      if (error) {
        // PGRST205: the table is not in the database yet, so nothing is granted.
        const missing = error.code === "PGRST205" || error.code === "42P01";
        return json({ error: missing ? "The youtube_creator_grants table isn't in the database yet. Ask Lovable to apply the pending migration 20261204230000_youtube_creator_grants.sql, then reload this page." : error.message, code: missing ? "not_installed" : undefined }, missing ? 503 : 500);
      }
      return json({ grants: grants ?? [], configured: Boolean(Deno.env.get(YOUTUBE_KEY_SECRET)) });
    }

    // The workspace this user belongs to: their team owner, else themselves.
    const { data: membership } = await admin
      .from("team_members")
      .select("team_owner_id")
      .eq("member_user_id", user.id)
      .eq("status", "active")
      .limit(1)
      .maybeSingle();
    const owner = (membership as { team_owner_id?: string } | null)?.team_owner_id ?? user.id;

    const { data: grant, error: grantError } = await admin
      .from("youtube_creator_grants")
      .select("enabled")
      .eq("user_id", owner)
      .maybeSingle();
    // A read error, including the table not existing yet, is "not granted".
    const enabled = !grantError && (grant as { enabled?: boolean } | null)?.enabled === true;
    const key = Deno.env.get(YOUTUBE_KEY_SECRET) ?? "";

    if (b.action === "status") return json({ enabled, configured: Boolean(key) });

    // search
    if (!enabled) return json({ error: "YouTube creator search is not turned on for this workspace.", code: "not_granted" }, 403);
    if (!key) return json({ error: "YouTube creator search is not set up yet.", code: "not_configured" }, 503);
    const query = (b.query ?? "").trim();
    if (query.length < 2) return json({ error: "Type what kind of creators to look for." }, 400);

    // One load fills a page. Without a follower floor one call does it; with
    // one, most channels fall under it, so further pages are read until
    // PAGE_TARGET are kept or MAX_SEARCH_CALLS are spent. A page already
    // fetched is kept whole: the following token is known before the page is
    // judged, so stopping in the middle would drop the tail for good.
    const target = Math.min(b.max ?? PAGE_TARGET, MAX_CREATORS);
    const cappedCountries = capCountryCodes(b.countries ?? []);
    const countries = cappedCountries.countries;
    // Strict asks keep most channels out, so they may read more pages.
    const strict = Boolean(b.max_subscribers || countries.length || b.require_offer || b.require_long_form);
    const maxCalls = strict ? MAX_STRICT_SEARCH_CALLS : MAX_SEARCH_CALLS;
    const lang = relevanceLanguageFor(countries);
    // Each long-form check costs 2 quota units; cap them per load.
    let formatChecks = 0;
    let extraUnits = 0;
    const dropped = { range: 0, country: 0, email: 0, offer: 0, format: 0 };
    let alreadySaved = 0;
    const creators: Creator[] = [];
    const checkedChannelIds: string[] = [];
    let pageToken: string | null = b.page_token ?? null;
    let nextPageToken: string | null = null;
    let skippedRestOfPage = false;
    let rereadPage = false;
    let timedOut = false;
    let retryNote: string | null = null;
    let firstPageDroppedIds: string[] | null = null;
    let calls = 0;
    const loadStarted = Date.now();
    const skipIds = new Set(b.skip_channel_ids ?? []);
    const spent = () => calls * UNITS_PER_SEARCH_CALL + extraUnits;
    const youtubeGet = async (url: URL): Promise<{ ok: boolean; status: number; body: unknown }> => {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(YOUTUBE_FETCH_TIMEOUT_MS) });
        return { ok: res.ok, status: res.status, body: await res.json().catch(() => ({})) };
      } catch (err) {
        if (!isTimeoutError(err)) console.error("youtube-creators fetch failed", err);
        return { ok: false, status: 0, body: {} };
      }
    };
    const unfinished = (thisPage: string | null, following: string | null) => {
      const resume = pageTokenAfterScan(thisPage, following, true);
      nextPageToken = resume.nextPageToken;
      skippedRestOfPage = resume.skippedRestOfPage;
      rereadPage = resume.rereadPage;
    };
    do {
      // The previous page used the long-form budget and was finished. Do not
      // spend another search on a page that cannot be checked.
      if (b.require_long_form && formatChecks >= MAX_FORMAT_CHECKS) break;
      if (loadTimedOut(loadStarted, Date.now()) || !withinQuota(spent(), UNITS_PER_SEARCH_CALL, b.quota_budget)) {
        // This iteration fetched nothing. Hand back the page that was not read
        // so a token the caller already holds does not disappear.
        if (nextPageToken === null) nextPageToken = pageToken;
        break;
      }
      const thisPage = pageToken;
      const searchUrl = new URL(`${API}/search`);
      searchUrl.searchParams.set("part", "snippet");
      searchUrl.searchParams.set("type", "channel");
      searchUrl.searchParams.set("q", query);
      searchUrl.searchParams.set("maxResults", String(MAX_CREATORS));
      const region = b.country ?? (countries.length === 1 ? countries[0] : undefined);
      if (region) searchUrl.searchParams.set("regionCode", region.toUpperCase() === "UK" ? "GB" : region.toUpperCase());
      if (lang) searchUrl.searchParams.set("relevanceLanguage", lang);
      if (pageToken) searchUrl.searchParams.set("pageToken", pageToken);
      searchUrl.searchParams.set("key", key);

      const searchRes = await youtubeGet(searchUrl);
      calls++;
      if (!searchRes.ok) {
        console.error("youtube-creators search.list failed", searchRes.status);
        // A later page failing keeps what the earlier ones found.
        if (creators.length > 0) break;
        const later = laterPageListFailure({ thisPage, status: searchRes.status, body: searchRes.body });
        if (later.continuable) {
          unfinished(thisPage, null);
          if (later.timedOut) timedOut = true;
          else retryNote = later.note;
          break;
        }
        const message = searchRes.status === 0
          ? "YouTube search timed out. Try again in a minute."
          : youtubeErrorMessage(searchRes.status, searchRes.body);
        return json({ error: message }, 502);
      }
      const ids = channelIdsFromSearch(searchRes.body);
      const following = typeof (searchRes.body as { nextPageToken?: unknown }).nextPageToken === "string"
        ? (searchRes.body as { nextPageToken: string }).nextPageToken
        : null;
      if (ids.length === 0) {
        nextPageToken = following;
        pageToken = following;
        continue;
      }
      // The search unit is already counted. channels.list is the +1 inside it.
      if (loadTimedOut(loadStarted, Date.now())) {
        // A later page with nothing kept can be read again. The first page
        // has no token to hand back, so that one is still an error.
        if (laterPageWallClock({ kept: creators.length, thisPage })) {
          unfinished(thisPage, following);
          timedOut = true;
          break;
        }
        if (creators.length === 0) return json({ error: "YouTube search timed out. Try again in a minute." }, 502);
        unfinished(thisPage, following);
        break;
      }

      const channelsUrl = new URL(`${API}/channels`);
      channelsUrl.searchParams.set("part", "snippet,statistics");
      channelsUrl.searchParams.set("id", ids.join(","));
      channelsUrl.searchParams.set("maxResults", String(ids.length));
      channelsUrl.searchParams.set("key", key);
      const channelsRes = await youtubeGet(channelsUrl);
      if (!channelsRes.ok) {
        console.error("youtube-creators channels.list failed", channelsRes.status);
        // Keep what earlier pages found, and point "more" back at this page.
        if (creators.length > 0) { nextPageToken = thisPage; break; }
        const later = laterPageListFailure({ thisPage, status: channelsRes.status, body: channelsRes.body });
        if (later.continuable) {
          unfinished(thisPage, following);
          if (later.timedOut) timedOut = true;
          else retryNote = later.note;
          break;
        }
        const message = channelsRes.status === 0
          ? "YouTube search timed out. Try again in a minute."
          : youtubeErrorMessage(channelsRes.status, channelsRes.body);
        return json({ error: message }, 502);
      }
      const all = creatorsFromChannels(channelsRes.body, ids);
      const inRange = atMost(atLeast(all, b.min_subscribers), b.max_subscribers);
      dropped.range += all.length - inRange.length;
      const inPlace = inCountries(inRange, countries);
      dropped.country += inRange.length - inPlace.length;

      // One lookup for the page. Channels the agent would skip as already
      // saved do not spend a long-form check. A failed read checks them anyway.
      let savedUrls = new Set<string>();
      if (b.require_long_form && inPlace.length > 0) {
        const urls = [...new Set(inPlace.map((c) => c.url))];
        try {
          const { data, error } = await admin
            .from("leads")
            .select("company_website")
            .eq("user_id", user.id)
            .in("company_website", urls);
          if (error) console.error("youtube-creators already-saved lookup failed", error.message);
          else {
            savedUrls = new Set((data ?? [])
              .map((row) => String((row as { company_website?: string | null }).company_website ?? ""))
              .filter(Boolean));
          }
        } catch (err) {
          console.error("youtube-creators already-saved lookup failed", err);
        }
      }

      const page = await filterCreatorPage(inPlace, {
        requireEmail: Boolean(b.require_email),
        requireOffer: Boolean(b.require_offer),
        requireLongForm: Boolean(b.require_long_form),
        skipChannelIds: skipIds,
        savedUrls,
        longForm: async (c): Promise<LongFormVerdict> => {
          if (
            formatChecks >= MAX_FORMAT_CHECKS ||
            loadTimedOut(loadStarted, Date.now()) ||
            !withinQuota(spent(), 2, b.quota_budget)
          ) return "stop";
          const playlist = uploadsPlaylistId(c.channel_id);
          if (!playlist) return "fail";
          formatChecks++;
          const plUrl = new URL(`${API}/playlistItems`);
          plUrl.searchParams.set("part", "contentDetails");
          plUrl.searchParams.set("playlistId", playlist);
          plUrl.searchParams.set("maxResults", "50");
          plUrl.searchParams.set("key", key);
          const plRes = await youtubeGet(plUrl);
          extraUnits++;
          const vids = plRes.ok ? videoIdsFromPlaylist(plRes.body) : [];
          if (!vids.length) return plRes.ok ? "fail" : "unknown";
          if (loadTimedOut(loadStarted, Date.now())) return "unknown";
          const vUrl = new URL(`${API}/videos`);
          vUrl.searchParams.set("part", "contentDetails,statistics");
          vUrl.searchParams.set("id", vids.join(","));
          vUrl.searchParams.set("key", key);
          const vRes = await youtubeGet(vUrl);
          extraUnits++;
          if (!vRes.ok) return "unknown";
          c.format = formatSplit(vRes.body);
          return c.format.long_form_strong ? "pass" : "fail";
        },
      });
      dropped.email += page.dropped.email;
      dropped.offer += page.dropped.offer;
      dropped.format += page.dropped.format;
      alreadySaved += page.dropped.already;
      checkedChannelIds.push(...page.checkedChannelIds);
      if (firstPageDroppedIds === null) firstPageDroppedIds = page.droppedChannelIds;
      for (const c of page.kept) {
        if (!creators.some((k) => k.channel_id === c.channel_id)) creators.push(c);
      }
      if (page.cutShort) {
        unfinished(thisPage, following);
        break;
      }
      nextPageToken = following;
      pageToken = following;
    } while (shouldFetchMore(creators.length, target, calls, nextPageToken, maxCalls));

    return json({
      creators,
      next_page_token: nextPageToken,
      quota_units: calls * UNITS_PER_SEARCH_CALL + extraUnits,
      ...(strict || b.require_email ? { dropped } : {}),
      ...(alreadySaved > 0 ? { already_saved: alreadySaved } : {}),
      ...(rereadPage ? { page_unfinished: true, checked_channel_ids: checkedChannelIds } : {}),
      ...(skippedRestOfPage ? { skipped_rest_of_page: true } : {}),
      ...(timedOut ? { timed_out: true, note: LATER_PAGE_TIMEOUT_NOTE } : {}),
      ...(retryNote ? { note: retryNote } : {}),
      ...(firstPageDroppedIds?.length ? { dropped_channel_ids: firstPageDroppedIds } : {}),
      ...(cappedCountries.omitted.length ? {
        countries_note: `Only the first ${countries.length} countries were applied; left off ${cappedCountries.omitted.join(", ")} because a search accepts at most ${MAX_COUNTRY_CODES}.`,
      } : {}),
    });
  } catch (err) {
    console.error("youtube-creators error:", err);
    return json({ error: err instanceof Error ? err.message : "Unexpected error" }, 500);
  }
});

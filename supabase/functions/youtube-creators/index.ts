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
  offerEvidence,
  formatSplit,
  uploadsPlaylistId,
  videoIdsFromPlaylist,
  MAX_SEARCH_CALLS,
  MAX_STRICT_SEARCH_CALLS,
  shouldFetchMore,
  type Creator,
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
  countries: z.array(z.string().regex(/^[A-Za-z]{2}$/)).max(20).optional(),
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
    // PAGE_TARGET are kept or MAX_SEARCH_CALLS are spent.
    const target = Math.min(b.max ?? PAGE_TARGET, MAX_CREATORS);
    // Strict asks keep most channels out, so they may read more pages.
    const strict = Boolean(b.max_subscribers || b.countries?.length || b.require_offer || b.require_long_form);
    const maxCalls = strict ? MAX_STRICT_SEARCH_CALLS : MAX_SEARCH_CALLS;
    const lang = relevanceLanguageFor(b.countries);
    // Each long-form check costs 2 quota units; cap them per load.
    let formatChecks = 0;
    const MAX_FORMAT_CHECKS = 25;
    let extraUnits = 0;
    const dropped = { range: 0, country: 0, email: 0, offer: 0, format: 0 };
    const creators: Creator[] = [];
    let pageToken: string | null = b.page_token ?? null;
    let nextPageToken: string | null = null;
    let calls = 0;
    do {
      const thisPage = pageToken;
      const searchUrl = new URL(`${API}/search`);
      searchUrl.searchParams.set("part", "snippet");
      searchUrl.searchParams.set("type", "channel");
      searchUrl.searchParams.set("q", query);
      searchUrl.searchParams.set("maxResults", String(MAX_CREATORS));
      const region = b.country ?? (b.countries?.length === 1 ? b.countries[0] : undefined);
      if (region) searchUrl.searchParams.set("regionCode", region.toUpperCase() === "UK" ? "GB" : region.toUpperCase());
      if (lang) searchUrl.searchParams.set("relevanceLanguage", lang);
      if (pageToken) searchUrl.searchParams.set("pageToken", pageToken);
      searchUrl.searchParams.set("key", key);

      const searchRes = await fetch(searchUrl);
      const searchBody = await searchRes.json().catch(() => ({}));
      calls++;
      if (!searchRes.ok) {
        console.error("youtube-creators search.list failed", searchRes.status);
        // A later page failing keeps what the earlier ones found.
        if (creators.length > 0) break;
        return json({ error: youtubeErrorMessage(searchRes.status, searchBody) }, 502);
      }
      const ids = channelIdsFromSearch(searchBody);
      nextPageToken = typeof (searchBody as { nextPageToken?: unknown }).nextPageToken === "string"
        ? (searchBody as { nextPageToken: string }).nextPageToken
        : null;
      pageToken = nextPageToken;
      if (ids.length === 0) continue;

      const channelsUrl = new URL(`${API}/channels`);
      channelsUrl.searchParams.set("part", "snippet,statistics");
      channelsUrl.searchParams.set("id", ids.join(","));
      channelsUrl.searchParams.set("maxResults", String(ids.length));
      channelsUrl.searchParams.set("key", key);
      const channelsRes = await fetch(channelsUrl);
      const channelsBody = await channelsRes.json().catch(() => ({}));
      if (!channelsRes.ok) {
        console.error("youtube-creators channels.list failed", channelsRes.status);
        // Keep what earlier pages found, and point "more" back at this page.
        if (creators.length > 0) { nextPageToken = thisPage; break; }
        return json({ error: youtubeErrorMessage(channelsRes.status, channelsBody) }, 502);
      }
      const all = creatorsFromChannels(channelsBody, ids);
      const inRange = atMost(atLeast(all, b.min_subscribers), b.max_subscribers);
      dropped.range += all.length - inRange.length;
      const inPlace = inCountries(inRange, b.countries);
      dropped.country += inRange.length - inPlace.length;
      for (const c of inPlace) {
        if (creators.length >= target) break;
        if (b.require_email && c.emails.length === 0) { dropped.email++; continue; }
        if (b.require_offer || b.require_long_form) c.offer = offerEvidence(c);
        if (b.require_offer && !c.offer?.sells) { dropped.offer++; continue; }
        if (b.require_long_form) {
          if (formatChecks >= MAX_FORMAT_CHECKS) break;
          const playlist = uploadsPlaylistId(c.channel_id);
          if (!playlist) { dropped.format++; continue; }
          formatChecks++;
          const plUrl = new URL(`${API}/playlistItems`);
          plUrl.searchParams.set("part", "contentDetails");
          plUrl.searchParams.set("playlistId", playlist);
          plUrl.searchParams.set("maxResults", "50");
          plUrl.searchParams.set("key", key);
          const plRes = await fetch(plUrl);
          extraUnits++;
          const vids = plRes.ok ? videoIdsFromPlaylist(await plRes.json().catch(() => ({}))) : [];
          if (!vids.length) { dropped.format++; continue; }
          const vUrl = new URL(`${API}/videos`);
          vUrl.searchParams.set("part", "contentDetails,statistics");
          vUrl.searchParams.set("id", vids.join(","));
          vUrl.searchParams.set("key", key);
          const vRes = await fetch(vUrl);
          extraUnits++;
          if (!vRes.ok) { dropped.format++; continue; }
          c.format = formatSplit(await vRes.json().catch(() => ({})));
          if (!c.format.long_form_strong) { dropped.format++; continue; }
        }
        if (!creators.some((k) => k.channel_id === c.channel_id)) creators.push(c);
      }
      if (b.require_long_form && formatChecks >= MAX_FORMAT_CHECKS) break;
    } while (shouldFetchMore(creators.length, target, calls, nextPageToken, maxCalls));

    return json({
      creators,
      next_page_token: nextPageToken,
      quota_units: calls * UNITS_PER_SEARCH_CALL + extraUnits,
      ...(strict || b.require_email ? { dropped } : {}),
    });
  } catch (err) {
    console.error("youtube-creators error:", err);
    return json({ error: err instanceof Error ? err.message : "Unexpected error" }, 500);
  }
});

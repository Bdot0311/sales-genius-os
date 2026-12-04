import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { edgeErrorMessage } from "@/lib/edge-error";
import { Check, Loader2, Mail, Search, Youtube } from "lucide-react";
import {
  creatorLeadNote,
  formatCount,
  parseFollowerFloor,
  type Creator,
} from "../../../supabase/functions/_shared/youtube-creators";

/**
 * Find YouTube creators by topic, with follower counts, and save the ones
 * worth contacting as leads.
 *
 * Shown only to a workspace an admin has granted. The search runs on the
 * owner's YouTube Data API key through the youtube-creators function and
 * spends no search credits. Saving is a button per channel, as in FindPerson:
 * a search alone writes nothing.
 *
 * Results load a page at a time and the next page loads by itself when the
 * end of the list scrolls into view, so there is no button to keep pressing.
 * Paging reuses the search as it was run, so editing the form afterwards does
 * not mix two searches into one list.
 */
/** A load that keeps fewer channels than this stops the next one loading by itself. */
const AUTO_LOAD_MIN_KEPT = 5;

interface SearchParams {
  query: string;
  country?: string;
  min_subscribers?: number;
}

export const YouTubeCreatorSearch = () => {
  const { toast } = useToast();
  const [query, setQuery] = useState("");
  const [country, setCountry] = useState("");
  const [floor, setFloor] = useState("");
  const [creators, setCreators] = useState<Creator[]>([]);
  const [nextPage, setNextPage] = useState<string | null>(null);
  // Whether the next page may load by itself. Off after a load that kept few
  // channels (a high follower floor), so a list that never grows past the
  // screen does not keep spending quota page after page with nobody scrolling.
  const [autoMore, setAutoMore] = useState(true);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());

  const params = useRef<SearchParams | null>(null);
  const inFlight = useRef(false);
  const sentinel = useRef<HTMLDivElement | null>(null);

  const run = async (pageToken?: string) => {
    if (inFlight.current) return;
    let search: SearchParams;
    if (pageToken && params.current) {
      search = params.current;
    } else {
      const q = query.trim();
      if (q.length < 2) return;
      const minSubscribers = parseFollowerFloor(floor);
      if (floor.trim() && minSubscribers === null) {
        setError("Minimum followers is a number, like 10000 or 10k.");
        return;
      }
      const region = country.trim();
      if (region && !/^[A-Za-z]{2}$/.test(region)) {
        setError("Country is a two-letter code, like US or GB.");
        return;
      }
      search = {
        query: q,
        ...(region ? { country: region.toUpperCase() } : {}),
        ...(minSubscribers ? { min_subscribers: minSubscribers } : {}),
      };
      params.current = search;
    }
    inFlight.current = true;
    setSearching(true);
    setError(null);
    const { data, error: invokeError } = await supabase.functions.invoke("youtube-creators", {
      body: { action: "search", ...search, ...(pageToken ? { page_token: pageToken } : {}) },
    });
    inFlight.current = false;
    setSearching(false);
    setSearched(true);
    // The function's own sentence when it sent one; invoke's error is only
    // "returned a non-2xx status code".
    let message: string | null = (data as { error?: string } | null)?.error ?? null;
    if (!message && invokeError) {
      message = await edgeErrorMessage(invokeError, "YouTube search failed. Try again in a minute.");
    }
    if (message) {
      setError(message);
      // Stop loading more by itself after a failure, so a quota error is not
      // retried on every scroll. A new search starts over.
      setNextPage(null);
      return;
    }
    const found = ((data as { creators?: Creator[] })?.creators ?? []);
    setAutoMore(found.length >= AUTO_LOAD_MIN_KEPT);
    setCreators((prev) => (pageToken ? [...prev, ...found.filter((c) => !prev.some((p) => p.channel_id === c.channel_id))] : found));
    setNextPage((data as { next_page_token?: string | null })?.next_page_token ?? null);
  };

  // Load the next page when the end of the list comes into view.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !nextPage || !autoMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void run(nextPage);
      },
      { rootMargin: "200px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
    // run reads refs and the token it is given, so nextPage is all it needs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextPage, autoMore]);

  const save = async (c: Creator) => {
    setSaving(c.channel_id);
    const { data: auth } = await supabase.auth.getUser();
    const user = auth.user;
    if (!user) {
      setSaving(null);
      return;
    }
    const { data: existing } = await supabase
      .from("leads")
      .select("id")
      .eq("user_id", user.id)
      .eq("company_website", c.url)
      .limit(1);
    if ((existing ?? []).length > 0) {
      setSaved((prev) => new Set(prev).add(c.channel_id));
      setSaving(null);
      toast({ title: "Already in your leads", description: c.title });
      return;
    }
    const { error: insertError } = await supabase.from("leads").insert({
      user_id: user.id,
      company_name: c.title,
      contact_name: c.title,
      contact_email: c.emails[0] ?? null,
      company_website: c.url,
      country: c.country,
      source: "youtube",
      notes: creatorLeadNote(c),
    });
    setSaving(null);
    if (insertError) {
      toast({ title: "Could not save", description: insertError.message, variant: "destructive" });
      return;
    }
    setSaved((prev) => new Set(prev).add(c.channel_id));
    toast({ title: "Saved to leads", description: c.title });
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Find YouTube channels by topic, with their follower counts. Searches use your YouTube allowance, not search credits.
      </p>
      <form
        className="grid gap-3 sm:grid-cols-[1fr_7rem_9rem_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <div>
          <Label htmlFor="yt-query">Topic</Label>
          <Input id="yt-query" placeholder="B2B sales tips" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="yt-country">Country</Label>
          <Input id="yt-country" placeholder="US" maxLength={2} value={country} onChange={(e) => setCountry(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="yt-floor">Min followers</Label>
          <Input id="yt-floor" placeholder="10k" value={floor} onChange={(e) => setFloor(e.target.value)} />
        </div>
        <Button type="submit" disabled={searching || query.trim().length < 2}>
          {searching ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Search className="mr-1 h-4 w-4" />} Search
        </Button>
      </form>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      {searched && !error && creators.length === 0 && !searching ? (
        <p className="text-sm text-muted-foreground">No channels matched. Try a broader topic or a lower follower minimum.</p>
      ) : null}

      {creators.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border">
          {creators.map((c) => (
            <li key={c.channel_id} className="flex items-start gap-3 p-3">
              {c.thumbnail ? (
                <img src={c.thumbnail} alt="" className="h-10 w-10 shrink-0 rounded-full" loading="lazy" />
              ) : (
                <Youtube className="h-10 w-10 shrink-0 text-muted-foreground" aria-hidden />
              )}
              <div className="min-w-0 flex-1">
                <a href={c.url} target="_blank" rel="noopener noreferrer" className="text-sm font-medium hover:underline">
                  {c.title}
                </a>
                <p className="text-xs text-muted-foreground">
                  {formatCount(c.subscribers)} followers
                  {c.videos !== null ? ` · ${formatCount(c.videos)} videos` : ""}
                  {c.country ? ` · ${c.country}` : ""}
                </p>
                {c.emails.length > 0 ? (
                  <p className="mt-1 flex items-center gap-1 text-xs">
                    <Mail className="h-3 w-3" aria-hidden /> {c.emails[0]}
                    <span className="text-muted-foreground">(from their description)</span>
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-muted-foreground">No email in their channel description.</p>
                )}
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={saving === c.channel_id || saved.has(c.channel_id)}
                onClick={() => void save(c)}
              >
                {saved.has(c.channel_id) ? (
                  <><Check className="mr-1 h-4 w-4" /> Saved</>
                ) : saving === c.channel_id ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  "Save to leads"
                )}
              </Button>
            </li>
          ))}
        </ul>
      )}

      {creators.length > 0 ? (
        <div ref={sentinel} className="flex items-center gap-2 text-xs text-muted-foreground">
          {searching ? (
            <><Loader2 className="h-3 w-3 animate-spin" /> Loading more channels…</>
          ) : nextPage ? (
            <Button variant="ghost" size="sm" onClick={() => void run(nextPage)}>
              More channels
            </Button>
          ) : (
            <span>{creators.length} channels. That's all YouTube has for this search.</span>
          )}
        </div>
      ) : null}
    </div>
  );
};

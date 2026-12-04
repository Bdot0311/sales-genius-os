import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { MAX_SKILL_BODY_CHARS, MAX_SKILLS_PER_MESSAGE, PREMADE_SKILL_SLUGS } from "@/lib/premade-skills";
import { edgeErrorMessage } from "@/lib/edge-error";

/**
 * What to say when the function cannot be reached at all.
 *
 * supabase-js reports "Failed to send a request to the Edge Function" for any
 * fetch that never produced a response. The cause here is measured, not
 * guessed: agent-skills answers 404 on both OPTIONS and POST while agent-chat
 * answers 401 on the same gateway, so the preflight comes back without CORS
 * headers and the browser blocks the request before a status exists to read.
 * Edge functions ship on a Lovable publish rather than on a merge to main, so
 * that is the state between the site deploying and the backend deploying.
 *
 * The raw string tells a user nothing, and it is the same string for a dropped
 * connection, so the tab says what is actually true and keeps the original
 * wording for whoever is reading a console.
 */
const UNREACHABLE = /failed to send a request|failed to fetch|networkerror/i;

export const friendlyError = (message: string | undefined): string =>
  message && UNREACHABLE.test(message)
    ? "Skills are not live in this workspace yet. The premade skills are listed above; custom skills and /name invocation start working once the workspace backend update finishes deploying."
    : (message ?? "Unknown error");

/**
 * Skills, in the AI Agent tabs.
 *
 * Reads and writes through the agent-skills edge function rather than the
 * table: src/integrations/supabase/types.ts is regenerated from the live
 * database, so a .from("agent_skills") call here would not typecheck until the
 * migration is published, and hand-editing that file to make it resolve is how
 * three earlier tables were silently lost.
 *
 * The premade names are NOT read from that function. They are a constant in
 * the bundle already, so reading them over the network only made the whole tab
 * fail together: a backend that had not shipped yet left a red error wall
 * where ten static names could have rendered. Anything that does not need the
 * server renders without it.
 */
interface CustomSkillRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  enabled: boolean;
  updated_at: string;
}

interface ListResponse {
  custom: CustomSkillRow[];
  limit: number;
  used: number;
  remaining: number | "unlimited";
}

const emptyDraft = { slug: "", name: "", description: "", body: "" };

export function AgentSkillsTab() {
  const { toast } = useToast();
  const [data, setData] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data: res, error } = await supabase.functions.invoke("agent-skills", { body: { action: "list" } });
    setLoading(false);
    if (error) {
      // Inline only. A toast for a failure the tab is already showing in place
      // is the same sentence twice on one screen, and on a phone the toast
      // covers the content it is describing.
      setLoadError(friendlyError(error.message));
      return;
    }
    setLoadError(null);
    setData(res as ListResponse);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    setSaving(true);
    const { data: res, error } = await supabase.functions.invoke("agent-skills", {
      body: { action: "save", slug: draft.slug, name: draft.name || draft.slug, description: draft.description, body: draft.body },
    });
    setSaving(false);
    // An edge function returning 4xx arrives as an error whose body sits on
    // error.context, unread; `res` is null then. edgeErrorMessage reads the
    // server's sentence ("Your plan allows 3 custom skills…") so that is what
    // the user sees rather than "Edge Function returned a non-2xx status code".
    const okBodyError = (res as { error?: string } | null)?.error;
    if (error || okBodyError) {
      const description = okBodyError ?? (await edgeErrorMessage(error, friendlyError(error?.message)));
      toast({ title: "Not saved", description, variant: "destructive" });
      return;
    }
    toast({ title: `Saved /${draft.slug}`, description: `Write /${draft.slug} in a message to apply it.` });
    setDraft(emptyDraft);
    setOpen(false);
    void load();
  };

  const remove = async (slug: string) => {
    const { error } = await supabase.functions.invoke("agent-skills", { body: { action: "delete", slug } });
    if (error) {
      toast({ title: "Not deleted", description: await edgeErrorMessage(error, friendlyError(error.message)), variant: "destructive" });
      return;
    }
    toast({ title: `Deleted /${slug}` });
    void load();
  };

  const atCap = data ? data.remaining !== "unlimited" && Number(data.remaining) <= 0 : false;

  return (
    <div className="space-y-8">
      <section>
        <h3 className="text-sm font-semibold mb-1">How skills work</h3>
        <p className="text-sm text-muted-foreground">
          Write <code>/name</code> in a message to the agent and it follows that skill for the
          request. A skill changes how the work is done, never what the agent is allowed to do. One
          message can invoke up to {MAX_SKILLS_PER_MESSAGE}.
        </p>
      </section>

      <section>
        <h3 className="text-sm font-semibold mb-3">Premade · on every plan</h3>
        <div className="flex flex-wrap gap-2">
          {PREMADE_SKILL_SLUGS.map((slug) => (
            <code key={slug} className="rounded-full border px-3 py-1 text-xs">/{slug}</code>
          ))}
        </div>
      </section>

      <section>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold">
            Your skills
            {data && (
              <span className="ml-2 font-normal text-muted-foreground">
                {data.remaining === "unlimited" ? "unlimited" : `${data.remaining} of ${data.limit} left`}
              </span>
            )}
          </h3>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setOpen((v) => !v)}
            disabled={(atCap && !open) || Boolean(loadError)}
          >
            <Plus className="h-4 w-4 mr-1" /> New skill
          </Button>
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          Only you can see, edit or use the skills you write. Teammates in your workspace have their own.
        </p>

        {loadError ? (
          <div className="space-y-3 rounded-lg border p-4">
            <p className="text-sm text-muted-foreground">{loadError}</p>
            <Button size="sm" variant="outline" onClick={() => void load()}>Try again</Button>
          </div>
        ) : loading && !data ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading your skills…
          </div>
        ) : (
          <>
            {atCap && (
              <p className="mb-3 text-sm text-muted-foreground">
                {data?.limit === 0
                  ? "Custom skills are on the paid plans. Every plan can use the premade ones above."
                  : "You are at your plan's limit. Delete one, or upgrade to write another."}
              </p>
            )}

            {open && (
              <div className="mb-4 space-y-3 rounded-lg border p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="skill-slug">Invoke as</Label>
                    <Input
                      id="skill-slug"
                      placeholder="our-icp"
                      value={draft.slug}
                      onChange={(e) => setDraft({ ...draft, slug: e.target.value.toLowerCase() })}
                    />
                    <p className="mt-1 text-xs text-muted-foreground">Lower case, hyphens. Used as /{draft.slug || "name"}.</p>
                  </div>
                  <div>
                    <Label htmlFor="skill-name">Name</Label>
                    <Input id="skill-name" placeholder="Our ICP" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                  </div>
                </div>
                <div>
                  <Label htmlFor="skill-body">Instructions</Label>
                  <Textarea
                    id="skill-body"
                    rows={8}
                    maxLength={MAX_SKILL_BODY_CHARS}
                    placeholder="Only target ops leads at 50-200 person logistics firms. Never mention price in a first email."
                    value={draft.body}
                    onChange={(e) => setDraft({ ...draft, body: e.target.value })}
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    {draft.body.length.toLocaleString()} / {MAX_SKILL_BODY_CHARS.toLocaleString()} characters
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => void save()} disabled={saving || !draft.slug.trim() || !draft.body.trim()}>
                    {saving ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : null} Save skill
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => { setOpen(false); setDraft(emptyDraft); }}>Cancel</Button>
                </div>
              </div>
            )}

            {(data?.custom ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No custom skills yet.</p>
            ) : (
              <ul className="space-y-2">
                {(data?.custom ?? []).map((s) => (
                  <li key={s.id} className="flex items-start justify-between gap-4 rounded-lg border p-3">
                    <div className="min-w-0">
                      <code className="text-sm">/{s.slug}</code>
                      <p className="text-sm font-medium">{s.name}</p>
                      {s.description && <p className="text-sm text-muted-foreground">{s.description}</p>}
                    </div>
                    <Button size="sm" variant="ghost" aria-label={`Delete /${s.slug}`} onClick={() => void remove(s.slug)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    </div>
  );
}

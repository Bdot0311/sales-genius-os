import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { MAX_SKILL_BODY_CHARS, MAX_SKILLS_PER_MESSAGE } from "@/lib/premade-skills";

/**
 * What to say when the function cannot be reached at all.
 *
 * supabase-js reports "Failed to send a request to the Edge Function" for any
 * fetch that never produced a response. The common cause here is the one that
 * is not a fault: agent-skills is new, and edge functions ship on a Lovable
 * publish rather than on a merge, so between the site deploying and the
 * functions deploying the browser's CORS preflight gets a 404 with no CORS
 * headers and the request is blocked before a status exists to read.
 *
 * Showing the raw string tells a user nothing they can act on, and it is the
 * same string for a dropped connection. So the tab says what is actually
 * true -- skills are not available yet -- and keeps the original wording for
 * whoever is reading a console.
 */
const UNREACHABLE = /failed to send a request|failed to fetch|networkerror/i;

export const friendlyError = (message: string | undefined): string =>
  message && UNREACHABLE.test(message)
    ? "Skills are not reachable yet. If this workspace was updated in the last few minutes, the skills service is still deploying; try again shortly."
    : (message ?? "Unknown error");

/**
 * Skills, in the AI Agent tabs.
 *
 * Reads and writes through the agent-skills edge function rather than the
 * table: src/integrations/supabase/types.ts is regenerated from the live
 * database, so a .from("agent_skills") call here would not typecheck until the
 * migration is published, and hand-editing that file to make it resolve is how
 * three earlier tables were silently lost.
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
  premade: { slug: string; invoke: string }[];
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
      setLoadError(friendlyError(error.message));
      toast({ title: "Could not load skills", description: friendlyError(error.message), variant: "destructive" });
      return;
    }
    setLoadError(null);
    setData(res as ListResponse);
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    setSaving(true);
    const { data: res, error } = await supabase.functions.invoke("agent-skills", {
      body: { action: "save", slug: draft.slug, name: draft.name || draft.slug, description: draft.description, body: draft.body },
    });
    setSaving(false);
    // An edge function returning 4xx arrives as an error with the body in
    // context, so the server's sentence is what the user sees rather than
    // "Edge Function returned a non-2xx status code".
    const serverMessage = (res as { error?: string } | null)?.error;
    if (error || serverMessage) {
      toast({ title: "Not saved", description: serverMessage ?? friendlyError(error?.message), variant: "destructive" });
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
      toast({ title: "Not deleted", description: friendlyError(error.message), variant: "destructive" });
      return;
    }
    toast({ title: `Deleted /${slug}` });
    void load();
  };

  if (loading && !data) {
    return <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading skills…</div>;
  }

  if (loadError && !data) {
    return (
      <div className="py-10 space-y-3">
        <p className="text-sm text-muted-foreground">{loadError}</p>
        <Button size="sm" variant="outline" onClick={() => void load()}>Try again</Button>
      </div>
    );
  }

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
          {(data?.premade ?? []).map((s) => (
            <code key={s.slug} className="rounded-full border px-3 py-1 text-xs">{s.invoke}</code>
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
          <Button size="sm" variant="outline" onClick={() => setOpen((v) => !v)} disabled={atCap && !open}>
            <Plus className="h-4 w-4 mr-1" /> New skill
          </Button>
        </div>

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
      </section>
    </div>
  );
}

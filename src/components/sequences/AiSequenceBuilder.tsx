import { useEffect, useState } from "react";
import { LeadMultiSelect } from "@/components/outreach/LeadMultiSelect";
import { outreachLeadPages } from "@/lib/outreach-lead-pages";
import { useNavigate } from "react-router-dom";
import { Panel, PanelBody, PanelHeader, PanelTitle } from "@/components/dashboard/Panel";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Copy, Sparkles, Wand2, Users } from "lucide-react";
import { usePlanFeatures } from "@/hooks/use-plan-features";
import { UNDEFINED_COLUMN, activeSequenceLimitCopy, activeSequenceLimitFromError, activeSlotsUsed } from "@/lib/active-sequence-limit";
import { ENROLMENT_START_STEP, firstActionAt, savableTouches, stepsFromTouches, type TouchChannel } from "@/lib/sequence-from-touches";
import { OutreachChannelPicker } from "@/components/channels/OutreachChannelPicker";
import { OUTREACH_CHANNEL_LABEL, type OutreachChannel } from "@/lib/outreach-channels";

interface Touch {
  day: number;
  purpose: string;
  subject: string;
  body: string;
  hook_used?: string;
  payoff_id?: string | null;
  /*
   * A touch the sender refused. Every touch is now written by the same
   * generator that will send it, so a refusal here is a refusal there --
   * shown with its reason rather than filled in from somewhere else, which
   * would put this screen back to previewing copy that will not go out.
   */
  blocked?: boolean;
  reason?: string;
  /** Email when absent. */
  channel?: TouchChannel;
  goal?: string | null;
  channelTouch?: number;
}

const TOUCH_LABEL: Record<TouchChannel, string> = {
  email: "Email",
  linkedin_profile_view: "LinkedIn profile visit",
  linkedin_connect: "LinkedIn invite",
  linkedin_dm: "LinkedIn message",
  whatsapp: "WhatsApp",
};

interface LeadOption {
  id: string;
  contact_name: string | null;
  company_name: string | null;
  job_title: string | null;
  industry: string | null;
  employee_count: string | null;
  company_size: string | null;
  signals: string[] | null;
}

export const AiSequenceBuilder = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { features, isAdmin } = usePlanFeatures();
  const [leads, setLeads] = useState<LeadOption[]>([]);
  /*
   * A set, like Outreach Studio's.
   *
   * leadId stays as the prospect the sequence is written from: the steps are
   * the campaign and the leads are who walks through it, so one sequence is
   * generated rather than one per person. What the set buys today is not
   * having to re-pick a lead for every generation, and it is what enrolment
   * will read when it lands.
   */
  const [leadId, setLeadId] = useState<string>("");
  const [leadIds, setLeadIds] = useState<string[]>([]);
  const [senderName, setSenderName] = useState("");
  const [senderCompany, setSenderCompany] = useState("");
  const [offer, setOffer] = useState("");
  const [proof, setProof] = useState("");
  const [signal, setSignal] = useState("");
  const [loading, setLoading] = useState(false);
  const [touches, setTouches] = useState<Touch[]>([]);
  const [enrolling, setEnrolling] = useState(false);
  /* Email, LinkedIn, WhatsApp: any mix, or one alone. */
  const [channels, setChannels] = useState<OutreachChannel[]>(["email"]);
  const [sequenceName, setSequenceName] = useState("");
  const [lowPersonalization, setLowPersonalization] = useState(false);
  const [briefs, setBriefs] = useState<{ id: string; name: string }[]>([]);
  const [briefId, setBriefId] = useState<string>("");
  const [rubric, setRubric] = useState<any[] | null>(null);
  const [whyNow, setWhyNow] = useState<any[]>([]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const { data: userRes } = await supabase.auth.getUser();
      if (!mounted) return;
      const user = userRes?.user;
      if (!user) return;
      const [{ data: profile }, leadRows] = await Promise.all([
        supabase.from("profiles").select("full_name, company_name").eq("id", user.id).maybeSingle(),
        outreachLeadPages((from, to) => supabase
          .from("leads")
          .select("id, contact_name, company_name, job_title, industry, employee_count, company_size, signals, contact_email, email_verification_status, pipeline_stage, intent_label, enrichment_status, enriched_at")
          .eq("user_id", user.id)
          .order("id")
          .range(from, to)),
      ]);
      if (!mounted) return;
      if (profile?.full_name) setSenderName(profile.full_name);
      if (profile?.company_name) setSenderCompany(profile.company_name);
      setLeads((leadRows as any) || []);
      const { data: briefRows } = await supabase.from("campaign_briefs").select("id, name").eq("user_id", user.id).order("created_at", { ascending: false });
      if (mounted) setBriefs((briefRows as any) || []);
    })();
    return () => { mounted = false; };
  }, []);

  const selectedLead = leads.find((l) => l.id === leadId);
  /* What would actually be saved — a refused touch is not a step. */
  const writableTouches = savableTouches(touches);

  // Surface the selected account's why-now claims (they feed the why_now token).
  useEffect(() => {
    (async () => {
      if (!selectedLead?.company_name) { setWhyNow([]); return; }
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data: comp } = await supabase.from("companies").select("id").eq("user_id", user.id).eq("name", selectedLead.company_name).maybeSingle();
      if (!comp) { setWhyNow([]); return; }
      const { data: wn } = await supabase.from("why_now_research").select("claims").eq("user_id", user.id).eq("company_id", comp.id).maybeSingle();
      setWhyNow(Array.isArray(wn?.claims) ? wn.claims : []);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadId]);

  const handleGenerate = async () => {
    if (!leadId || !offer.trim()) {
      toast({ title: "Missing details", description: "Pick a lead and describe your offer first.", variant: "destructive" });
      return;
    }
    setLoading(true);
    setTouches([]);
    try {
      const { data, error } = await supabase.functions.invoke("generate-sequence", {
        body: {
          lead: selectedLead,
          senderName,
          senderCompany,
          offer,
          proof,
          signal: signal || (selectedLead?.signals?.[0] ?? ""),
          briefId: briefId || undefined,
          channels,
        },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      if (data?.blocked) throw new Error("could not resolve " + (data.missing_tokens || []).join(", ") + " for this lead. pick a lead with a name and company.");
      const t: Touch[] = Array.isArray(data?.touches) ? data.touches : [];
      if (t.length === 0) throw new Error("No sequence returned");
      setTouches(t);
      setLowPersonalization(Boolean(data?.low_personalization));
      setRubric(Array.isArray(data?.rubric) ? data.rubric : null);
      const written = t.filter((touch) => !touch.blocked).length;
      toast({
        title: written ? "Sequence ready" : "Nothing could be written",
        description: written === t.length
          ? `Generated ${written} touches, each written by the generator that will send it.`
          : `Generated ${written} of ${t.length} touches. The rest are shown with the reason they were refused.`,
      });
    } catch (e: any) {
      toast({ title: "Generation failed", description: e?.message || "Try again", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  /*
   * One sequence per prospect.
   *
   * This used to write a single sequence and enrol everyone into it -- the
   * steps were the campaign and the leads were who walked through it. The
   * copy was never shared even then: process-sequence-step regenerates every
   * touch from that prospect's own research at send. What was shared was the
   * row, and the owner wanted the sequences themselves separated so each
   * prospect's cadence can be opened, paused and read on its own.
   *
   * So this is N rows in email_sequences, N x steps, and one enrolment each.
   * Named after the prospect, because a list of 110 rows called the same
   * thing is not a list.
   *
   * Written in chunks rather than one statement per lead: 110 prospects is
   * 110 sequences and 440 steps, and a round trip each would be a minute of
   * the user watching a spinner.
   */
  const saveAndEnrol = async () => {
    /*
     * Only the touches that were actually written become steps. A refused
     * touch has an empty subject and body, and saving it would enrol people
     * into a step that sends nothing and blocks the ones behind it.
     */
    const writable = savableTouches(touches);
    if (writable.length === 0 || leadIds.length === 0) return;
    setEnrolling(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not signed in");

      /*
       * Each prospect gets its own sequence, but the build as a whole is one
       * campaign and takes one active-sequence slot: the rows share a
       * build_id and the database counts a build once. So the plan only has
       * to have one slot free, however many prospects are selected.
       */
      const buildId = crypto.randomUUID();
      const maxActive = features.activeSequences;
      if (!isAdmin && maxActive !== -1) {
        const countActive = async (excludeAgentFollowUps: boolean) => {
          const read = async (columns: "id, build_id" | "id") => {
            let query = supabase
              .from("email_sequences")
              .select(columns)
              .eq("user_id", user.id)
              .eq("status", "active");
            if (excludeAgentFollowUps) query = query.eq("is_agent_followup", false);
            const { data, error } = await query;
            return { rows: (data ?? []) as unknown as Array<{ id: string; build_id?: string | null }>, error };
          };
          let { rows, error } = await read("id, build_id");
          // build_id arrives with the migration stream; until then every
          // active row is its own slot, which is how the cap counted before.
          if (error?.code === UNDEFINED_COLUMN) ({ rows, error } = await read("id"));
          return { count: activeSlotsUsed(rows), error };
        };
        /*
         * The browser bundle and the database ship on different schedules:
         * the bundle publishes the moment the branch merges, and
         * is_agent_followup only exists once the migration stream is
         * published. For the window in between, filtering on the column
         * answers 42703 (undefined_column), and throwing there refused every
         * enrolment -- the page could not count sequences, so it would not
         * write any. Counting the agent's own follow-ups toward the
         * allowance is the behaviour from before the column existed, and a
         * cap that is briefly one sequence too strict beats a button that
         * does nothing.
         */
        let { count, error: countError } = await countActive(true);
        if (countError?.code === UNDEFINED_COLUMN) {
          ({ count, error: countError } = await countActive(false));
        }
        if (countError) throw countError;
        if ((count ?? 0) >= maxActive) {
          toast({
            title: "Active sequence limit reached",
            description: activeSequenceLimitCopy(maxActive),
            variant: "destructive",
          });
          return;
        }
      }

      const nameFor = (leadId: string) => {
        const lead = leads.find((l) => l.id === leadId);
        const who = lead?.company_name || lead?.contact_name || "Prospect";
        const base = sequenceName.trim();
        return (base ? `${base} — ${who}` : `${who} — ${writable.length} touches`).slice(0, 120);
      };

      const rowsFor = (withBuild: boolean) => leadIds.map((leadId) => ({
        user_id: user.id,
        name: nameFor(leadId),
        description: offer.trim().slice(0, 500) || null,
        // Active, because the dispatcher only walks sequences that are, and
        // enrolling into a draft would look like it had silently failed.
        status: "active",
        ...(withBuild ? { build_id: buildId } : {}),
      }));
      let { data: created, error: seqError } = await supabase
        .from("email_sequences")
        // Generated client types can lag the managed build_id migration.
        .insert(rowsFor(true) as never)
        .select("id");
      if (seqError?.code === UNDEFINED_COLUMN) {
        // The bundle can be live before the migration that adds build_id.
        // Without it the rows still save; they just count one slot each.
        ({ data: created, error: seqError } = await supabase
          .from("email_sequences")
          .insert(rowsFor(false) as never)
          .select("id"));
      }
      if (seqError || !created?.length) {
        const limit = activeSequenceLimitFromError(seqError);
        if (limit) {
          toast({ title: "Active sequence limit reached", description: limit, variant: "destructive" });
          return;
        }
        throw new Error(seqError?.message || "Could not save the sequences");
      }

      /*
       * Remember which brief these were written from, so the send can apply
       * its forbidden claims. A separate best-effort update rather than a
       * column on the insert: the migration ships with a Lovable publish
       * while this bundle ships on merge, so between the two the column does
       * not exist, and as part of the insert that would fail the whole save.
       */
      if (briefId) {
        const { error: linkError } = await supabase
          .from("email_sequences")
          .update({ brief_id: briefId } as never)
          .in("id", created.map((row) => row.id));
        if (linkError) console.warn("[sequence] brief link not stored yet:", linkError.message);
      }

      const sequenceIds = created.map((row) => row.id);
      const { error: stepsError } = await supabase.from("sequence_steps").insert(
        // user_id as well as sequence_id: the table carries its own owner
        // column now, beyond the ownership its RLS reads through the sequence.
        sequenceIds.flatMap((sequenceId) =>
          stepsFromTouches(writable).map((step) => ({ ...step, sequence_id: sequenceId, user_id: user.id })),
        ),
      );
      if (stepsError) {
        // Sequences with no steps enrol people into nothing and send forever
        // without sending anything, so none of them is left behind.
        await supabase.from("email_sequences").delete().in("id", sequenceIds);
        throw new Error(stepsError.message);
      }

      const startAt = firstActionAt(writable);
      const { data: enrolled, error: enrolError } = await supabase
        .from("sequence_enrollments")
        .insert(
          leadIds.map((leadId, i) => ({
            user_id: user.id,
            sequence_id: sequenceIds[i],
            lead_id: leadId,
            // Not the column default of 1: the dispatcher sends
            // current_step + 1, so starting at 1 skips the opener.
            current_step: ENROLMENT_START_STEP,
            status: "active",
            next_action_at: startAt,
          })),
        )
        .select("id");
      if (enrolError) {
        await supabase.from("email_sequences").delete().in("id", sequenceIds);
        throw new Error(enrolError.message);
      }

      const count = (enrolled ?? []).length;
      toast({
        title: `${count} ${count === 1 ? "sequence" : "sequences"} created`,
        description: `One per prospect, each active. The first touch goes out ${
          writable[0]?.day ? `in ${writable[0].day} days` : "shortly"
        }, and the rest follow on their own.`,
      });
      navigate(count === 1 ? `/dashboard/sequences/${sequenceIds[0]}` : "/dashboard/sequences");
    } catch (e: any) {
      const limit = activeSequenceLimitFromError(e);
      toast({
        title: limit ? "Active sequence limit reached" : "Could not enrol",
        description: limit || e?.message || "Try again",
        variant: "destructive",
      });
    } finally {
      setEnrolling(false);
    }
  };

  const copyTouch = (t: Touch) => {
    const text = t.subject ? `Subject: ${t.subject}\n\n${t.body}` : t.body;
    navigator.clipboard.writeText(text);
    toast({ title: "Copied", description: `Touch (day ${t.day}) copied to clipboard.` });
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold flex items-center gap-2">
          <Wand2 className="w-4 h-4 text-primary" />
          AI Sequence Builder
        </h3>
        <p className="text-sm text-muted-foreground">
          Generate a 4-touch cold email sequence tuned to the OutReign cold-email engine: 50–75 words, one signal per touch, low-friction CTAs.
        </p>
      </div>

      <Panel>
        <PanelHeader className="pb-3">
          <PanelTitle>Inputs</PanelTitle>
        </PanelHeader>
        <PanelBody className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2 md:col-span-2">
            <Label>{leadIds.length > 1 ? "Prospects" : "Prospect"}</Label>
            <LeadMultiSelect
              leads={leads}
              value={leadIds}
              placeholder="Pick prospects"
              onChange={(ids) => {
                setLeadIds(ids);
                if (ids.length === 0) setLeadId("");
                else if (!ids.includes(leadId)) setLeadId(ids[0]);
              }}
            />
            {leadIds.length > 1 && (
              <p className="text-[0.6875rem] leading-relaxed text-muted-foreground">
                {/*
                  Both halves matter and the second one arrived without the
                  first: people read a multi-prospect selection as one
                  sequence per prospect, and that is what it now is -- the
                  count has to be said out loud either way.
                */}
                {leadIds.length === 1
                  ? "One sequence for this prospect, written from their own research."
                  : `${leadIds.length} sequences, one per prospect. Each is saved separately and
                     every touch is written from that prospect's own research.`}
              </p>
            )}
            {selectedLead?.signals && selectedLead.signals.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {selectedLead.signals.slice(0, 6).map((s) => (
                  <Badge key={s} variant="secondary" className="text-[10px]">{s}</Badge>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label>Your name</Label>
            <Input value={senderName} onChange={(e) => setSenderName(e.target.value)} placeholder="First Last" />
          </div>
          <div className="space-y-2">
            <Label>Your company</Label>
            <Input value={senderCompany} onChange={(e) => setSenderCompany(e.target.value)} placeholder="Company name" />
          </div>

          <div className="space-y-2 md:col-span-2">
            <Label>What you sell / offer</Label>
            <Textarea
              rows={2}
              value={offer}
              onChange={(e) => setOffer(e.target.value)}
              placeholder="e.g. Founder-led outbound engine that fills mid-market SaaS calendars in 30 days"
            />
          </div>

          <div className="space-y-2 md:col-span-2">
            <Label>Verified proof (optional but recommended)</Label>
            <Textarea
              rows={2}
              value={proof}
              onChange={(e) => setProof(e.target.value)}
              placeholder="Real name + metric + timeframe. e.g. Helped Acme go from 4 to 22 booked calls in 90 days."
            />
          </div>

          <div className="space-y-2 md:col-span-2">
            <Label>Signal to lead with (optional — defaults to top lead signal)</Label>
            <Input
              value={signal}
              onChange={(e) => setSignal(e.target.value)}
              placeholder="e.g. Just hired a new VP of Sales / migrated off Salesforce / expanded to EU"
            />
          </div>

          {briefs.length > 0 && (
            <div className="space-y-2 md:col-span-2">
              <Label>Campaign brief (optional — grounds copy in your brief)</Label>
              <Select value={briefId || "none"} onValueChange={(v) => setBriefId(v === "none" ? "" : v)}>
                <SelectTrigger><SelectValue placeholder="No brief" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No brief</SelectItem>
                  {briefs.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}

          {whyNow.filter((c: any) => c.confidence !== "low").length > 0 && (
            <div className="md:col-span-2 rounded-md border border-border/60 p-3 text-xs space-y-1">
              <p className="text-muted-foreground">why-now for this account (feeds the why_now token):</p>
              {whyNow.filter((c: any) => c.confidence !== "low").slice(0, 3).map((c: any, i: number) => (
                <div key={i} className="flex items-center gap-2"><Badge variant="outline" className="text-[10px]">{c.confidence}</Badge><span>{c.claim}</span></div>
              ))}
            </div>
          )}

          <div className="space-y-2 md:col-span-2">
            <Label>Channels</Label>
            <OutreachChannelPicker value={channels} onChange={setChannels} />
            <p className="text-[0.6875rem] leading-relaxed text-muted-foreground">
              Pick one or mix them. LinkedIn visits their profile, sends an invite with a short note,
              then a message once they accept. Each LinkedIn and WhatsApp message is written again
              for every prospect when it sends. A prospect with no LinkedIn profile or WhatsApp
              number skips those steps.
            </p>
          </div>

          <div className="md:col-span-2">
            <Button onClick={handleGenerate} disabled={loading} className="w-full">
              {loading ? (<><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Writing {channels.map((c) => OUTREACH_CHANNEL_LABEL[c]).join(", ")} touches…</>) : (<><Sparkles className="w-4 h-4 mr-2" /> Generate sequence</>)}
            </Button>
          </div>
        </PanelBody>
      </Panel>

      {touches.length > 0 && (
        <div className="space-y-4">
          {/* The cadence exists; this is what turns it into a campaign.
              Before, the only way out of this screen was the clipboard. */}
          <Panel>
            <PanelBody className="flex flex-wrap items-end gap-3">
              <div className="min-w-[14rem] flex-1 space-y-1.5">
                <Label htmlFor="sequence-name">Name</Label>
                <Input
                  id="sequence-name"
                  value={sequenceName}
                  onChange={(e) => setSequenceName(e.target.value)}
                  placeholder={`${selectedLead?.company_name || "Sequence"} — ${touches.length} touches`}
                />
              </div>
              {/* Nothing writable means nothing to enrol anyone into. */}
              <Button onClick={saveAndEnrol} disabled={enrolling || leadIds.length === 0 || writableTouches.length === 0}>
                {enrolling ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Users className="mr-2 h-4 w-4" />
                )}
                {leadIds.length === 1
                  ? "Save and enrol 1 prospect"
                  : `Create ${leadIds.length} sequences, one per prospect`}
              </Button>
              <p className="w-full text-[0.6875rem] leading-relaxed text-muted-foreground">
                Same cadence, a sequence of their own each — written at send by the same
                generator that wrote the preview above, from that prospect's research. The first
                touch goes out{writableTouches[0]?.day ? ` in ${writableTouches[0].day} days` : " shortly"},
                and the rest follow on their own — you do not need to stay on this page.
              </p>
            </PanelBody>
          </Panel>

          {lowPersonalization && (
            <div className="flex items-start gap-2 rounded-md border border-yellow-500/30 bg-yellow-500/10 p-3 text-xs text-yellow-500">
              <span>this prospect had no hook above generic persona pain. review carefully, or route it to a segment-level sequence.</span>
            </div>
          )}
          {touches.map((t, i) => (
            <Panel key={i} className="border-primary/20">
              <PanelHeader className="pb-3">
                <PanelTitle className="flex items-center gap-2">
                  <Badge variant="outline" className="text-[10px]">Day {t.day}</Badge>
                  <Badge variant="secondary" className="text-[10px]">{TOUCH_LABEL[t.channel ?? "email"]}</Badge>
                  <span className="text-muted-foreground font-normal capitalize">{t.purpose}</span>
                </PanelTitle>
              </PanelHeader>
              <PanelBody className="space-y-3">
                {t.blocked ? (
                  /*
                   * Shown as refused rather than filled in. This touch is
                   * written by the generator that sends it, so a refusal here
                   * is the same refusal the prospect's email would hit.
                   */
                  <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                    This touch was not written, so it will not be saved or sent.
                    {t.reason ? <span className="block mt-1 text-destructive/80">{t.reason}</span> : null}
                  </div>
                ) : (
                  <>
                    {(t.channel ?? "email") === "email" ? (
                      <div>
                        <div className="text-xs text-muted-foreground mb-1">Subject</div>
                        <div className="text-sm font-medium">{t.subject || "—"}</div>
                        {t.hook_used && <div className="text-[11px] text-muted-foreground mt-1">hook: {t.hook_used}</div>}
                      </div>
                    ) : null}
                    {t.channel === "linkedin_profile_view" ? (
                      <p className="text-xs text-muted-foreground">Visits their LinkedIn profile. Nothing is sent.</p>
                    ) : (
                      <div className="rounded-md border border-border/60 bg-muted/30 p-3 whitespace-pre-wrap text-sm leading-relaxed">
                        {t.body}
                      </div>
                    )}
                    {t.channel && t.channel !== "email" && t.channel !== "linkedin_profile_view" ? (
                      <p className="text-[11px] text-muted-foreground">
                        Preview for this prospect. Written again for each prospect when it sends
                        {t.channel === "linkedin_dm" ? ", once they accept the invite" : ""}.
                      </p>
                    ) : null}
                  </>
                )}
                {rubric?.[i]?.dimensions && (
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(rubric[i].dimensions).map(([k, v]: any) => (
                      <Badge key={k} variant="outline" className={`text-[10px] ${rubric[i].weakest === k ? "border-destructive text-destructive" : ""}`}>
                        {k.replace(/_/g, " ")} {v.score}/5
                      </Badge>
                    ))}
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => copyTouch(t)}>
                    <Copy className="w-3.5 h-3.5 mr-1.5" /> Copy touch
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => navigate("/dashboard/outreach", { state: { prefillBody: t.body, prefillSubject: t.subject || "" } })}
                  >
                    Open in Compose →
                  </Button>
                </div>
              </PanelBody>
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
};

export default AiSequenceBuilder;

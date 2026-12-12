// generate-channel-message: writes one WhatsApp message, LinkedIn message or
// LinkedIn invite note for one lead, the channel counterpart of generate-email.
//
// Callers: Outreach Studio (signed-in user), generate-sequence and
// process-sequence-step (internal, service role), the agents (internal) and
// the REST API (X-API-Key). Nothing here sends; it returns text. The caller
// queues it through channel-send, a sequence step or the agent tool, which
// keep the consent, identity and account checks.
//
// The draft is checked before it is returned (length, placeholders, links,
// banned phrases, claims the research does not back) and rewritten up to
// twice. A draft that still fails comes back with quality_status "held" and
// the problems, never as clear.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@^2.76.1";
import { z } from "npm:zod@3.23.8";
import { corsHeaders, resolveCaller, ownerOf } from "../_shared/internal-auth.ts";
import { AI_FAST, AI_SMART, aiFetch } from "../_shared/ai-provider.ts";
import { AI_CREDITS_USER_MESSAGE, isAiCreditError, reportAiCreditsExhausted } from "../_shared/ai-credits.ts";
import { loadLeadConversation, renderConversationForPrompt } from "../_shared/lead-conversation.ts";
import {
  CHANNEL_COPY_GOALS,
  CHANNEL_COPY_KINDS,
  channelCopyCorpus,
  channelCopyMessages,
  channelCopyProblems,
  cleanChannelCopy,
  type ChannelCopyInput,
} from "../_shared/channel-copy.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const Body = z.object({
  lead_id: z.string().uuid(),
  kind: z.enum(CHANNEL_COPY_KINDS as [string, ...string[]]),
  goal: z.enum(CHANNEL_COPY_GOALS as [string, ...string[]]).default("introduction"),
  touch_number: z.number().int().min(1).max(20).optional(),
  touch_count: z.number().int().min(1).max(20).optional(),
  template: z.string().max(4000).optional(),
  instruction: z.string().max(1000).optional(),
  sender_name: z.string().max(100).optional(),
  /** The agent's own business context, when an agent asks. */
  sender_offer: z.string().max(4000).optional(),
  quality: z.enum(["fast", "pro"]).default("fast"),
});

const MAX_ATTEMPTS = 3;

/** research_brief is JSON: a string, or an object with a summary and points. */
function researchText(brief: unknown): string | null {
  if (!brief) return null;
  if (typeof brief === "string") return brief;
  try {
    return JSON.stringify(brief).slice(0, 3000);
  } catch {
    return null;
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  try {
    const caller = await resolveCaller(req);
    if (!caller.ok) return caller.response;
    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return json({ error: "Invalid request", details: parsed.error.flatten() }, 400);
    const b = parsed.data;

    // Same answer for "no such lead" and "not yours".
    const ownerId = await ownerOf(admin, "leads", b.lead_id, caller);
    if (!ownerId) return json({ error: "Lead not found" }, 404);

    const [{ data: lead }, { data: profile }, { data: signal }] = await Promise.all([
      admin.from("leads")
        .select("contact_name, company_name, job_title, industry, company_description, research_brief")
        .eq("id", b.lead_id).maybeSingle(),
      admin.from("profiles").select("full_name, business_description").eq("id", ownerId).maybeSingle(),
      admin.from("signal_events").select("signal_type, occurred_at, metadata")
        .eq("lead_id", b.lead_id).order("occurred_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (!lead) return json({ error: "Lead not found" }, 404);

    let conversation = "";
    try {
      conversation = renderConversationForPrompt(await loadLeadConversation(admin, ownerId, b.lead_id, { limit: 30 }), 600);
    } catch {
      conversation = ""; // history helps but never blocks a draft
    }

    const signalText = signal
      ? `${String(signal.signal_type).replace(/_/g, " ")} on ${String(signal.occurred_at).slice(0, 10)}${signal.metadata ? `: ${JSON.stringify(signal.metadata).slice(0, 400)}` : ""}`
      : null;

    const input: ChannelCopyInput = {
      kind: b.kind as ChannelCopyInput["kind"],
      goal: b.goal as ChannelCopyInput["goal"],
      touchNumber: b.touch_number,
      touchCount: b.touch_count,
      lead: lead as ChannelCopyInput["lead"],
      research: researchText((lead as { research_brief?: unknown }).research_brief),
      signal: signalText,
      senderOffer: b.sender_offer ?? (profile as { business_description?: string } | null)?.business_description ?? null,
      senderName: b.sender_name ?? (profile as { full_name?: string } | null)?.full_name ?? null,
      conversation: conversation || null,
      template: b.template ?? null,
      instruction: b.instruction ?? null,
    };
    const corpus = channelCopyCorpus(input);
    const model = b.quality === "pro" ? AI_SMART : AI_FAST;

    let message: string | null = null;
    let problems: string[] = [];
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const res = await aiFetch("generate-channel-message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          temperature: attempt === 0 ? 0.6 : 0.4,
          messages: channelCopyMessages({ ...input, fix: attempt ? problems : undefined }),
        }),
      }, { fn: "generate-channel-message", userId: ownerId });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        if (isAiCreditError(res.status, text)) {
          await reportAiCreditsExhausted({ fn: "generate-channel-message", userId: ownerId, model, status: res.status, detail: text }).catch(() => undefined);
          return json({ error: AI_CREDITS_USER_MESSAGE }, 402);
        }
        return json({ error: "The writer did not answer. Try again." }, 502);
      }
      const payload = await res.json() as { choices?: { message?: { content?: string } }[] };
      const raw = payload.choices?.[0]?.message?.content ?? "";
      const cleaned = cleanChannelCopy(raw, input.kind);
      const draft = cleaned ?? raw.trim();
      problems = cleaned
        ? channelCopyProblems(cleaned, input.kind, corpus)
        : [...channelCopyProblems(draft, input.kind, corpus), "The draft was not usable as written."];
      message = draft;
      if (cleaned && problems.length === 0) break;
    }

    const clear = problems.length === 0 && !!message;
    return json({
      message: message ?? "",
      kind: input.kind,
      goal: input.goal,
      characters: (message ?? "").length,
      quality_status: clear ? "clear" : "held",
      quality_findings: problems,
    });
  } catch (e) {
    console.error("generate-channel-message failed", e instanceof Error ? e.message : String(e));
    return json({ error: "Could not write the message" }, 500);
  }
});

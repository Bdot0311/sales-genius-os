import { LABEL_INSTRUCTIONS, classifierVersion, isOutcomeLabel, labelFromEvidence } from "../_shared/reply-labels.ts";

// Named once: a classifier_version that disagreed with the model actually
// used would mislabel every row it stamped.
const CLASSIFIER_MODEL = 'google/gemini-2.5-flash';
import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@^2.76.1";
import { aiFetch } from "../_shared/ai-provider.ts";
import { saveReplyDraft } from "../_shared/reply-draft-save.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const lovableApiKey = Deno.env.get('LOVABLE_API_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    const internalSecret = Deno.env.get('INTERNAL_TRIGGER_SECRET') ?? '';
    const isInternal = !!token && (token === supabaseKey || (!!internalSecret && token === internalSecret));

    const body = await req.json();
    const { replyContent, leadId, sentEmailId, conversationHistory, gmailMessageId, isAutoReply } = body;

    // The scheduled inbox sweep classifies replies on behalf of the mailbox
    // owner, so it authenticates internally and names the user.
    let user: { id: string } | null = null;
    if (isInternal) {
      if (!body.userId) {
        return new Response(JSON.stringify({ error: 'userId is required for internal calls' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      user = { id: body.userId };
    } else {
      const { data: { user: authedUser }, error: authError } = await supabase.auth.getUser(token);
      if (authError || !authedUser) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      user = { id: authedUser.id };
    }

    if (!replyContent) {
      return new Response(JSON.stringify({ error: 'Reply content is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Get lead context if leadId provided. The id has to be this account's:
    // the query used to load any lead by primary key, which put another
    // account's contact into the prompt and then wrote a draft and a sequence
    // update against that lead id.
    let leadContext = '';
    let ownedLeadId: string | null = null;
    if (leadId) {
      const { data: lead } = await supabase
        .from('leads')
        .select('contact_name, company_name, job_title, industry')
        .eq('id', leadId)
        .eq('user_id', user.id)
        .maybeSingle();

      if (lead) {
        ownedLeadId = leadId;
        leadContext = `Lead: ${lead.contact_name} at ${lead.company_name}, ${lead.job_title || 'Unknown role'}, ${lead.industry || 'Unknown industry'}`;
      }
    }

    // Use Lovable AI for reply analysis
    const prompt = `You are an expert sales email reply analyst. Analyze this email reply and determine the prospect's intent level.

${leadContext}

Reply to analyze:
"""
${replyContent}
"""

${conversationHistory ? `Previous conversation context:\n${conversationHistory}` : ''}

Analyze and respond with ONLY a JSON object (no markdown, no explanation):
{
  "intent_score": <number 1-100, where 100 is highest buying intent>,
  "intent_classification": "<HIGH_INTENT|LOW_INTENT|NEUTRAL>",
  "triage_category": "<positive|soft_no|hard_no|ooo|wrong_person|info_request>",
  "priority": <1|2|3>,
  "detected_signals": {
    "has_question": <boolean - asking about features/pricing/demo>,
    "has_timing": <boolean - mentions timeline like Q2, next month, soon>,
    "has_objection": <boolean - pushback, concerns, already using competitor>,
    "has_positive": <boolean - interest, enthusiasm, wants to learn more>,
    "has_meeting_request": <boolean - asks for call/demo/meeting>,
    "has_auto_reply": <boolean - out of office, automated response>
  },
  "requires_human_action": <boolean>,
  "summary": "<one sentence summary of the reply intent>",
  "check_back_at": "<ISO date (YYYY-MM-DD) the prospect asked to be contacted, or null>",
  "suggested_reply": "<a short draft answer, or null — see the rules below>",
  "outcome_label": "<positive|interested_later|referral|meeting_booked|objection|not_interested|wrong_person|out_of_office|auto_reply|unsubscribe_request|other>",
  "objection_type": "<timing|budget|has_tool|no_need|no_authority|bad_timing_hiring|other, or null>",
  "label_confidence": <number 0-1, your certainty in outcome_label>
}

${LABEL_INSTRUCTIONS}

Continuing the response format:
{
}

check_back_at rules:
- TODAY IS ${new Date().toISOString().slice(0, 10)}. Count every relative time from that date — "next quarter", "in a couple of months", "after the summer" mean nothing without it.
- Only when the prospect named a time: "March", "after Q2", "next quarter", "in a couple of months". Resolve it to a date.
- A bare "not right now" with no time in it is null. Guessing one invents permission to mail them again, and the sequence treats a dateless no as a no.
- Never a date in the past, and never further out than a year.

suggested_reply rules:
- Only when they asked something a reply can answer. Otherwise null.
- Answer the question they asked, in under four sentences, in their register.
- Never invent a price, a customer name, a metric or a case study. If the answer needs one you do not have, write the reply that asks for what you need to answer properly.
- It is a draft for a person to edit and send, not an email being sent now.

Classification rules:
- HIGH_INTENT (70-100): Questions about pricing/features, meeting requests, timeline mentions, comparisons with competitors
- LOW_INTENT (1-40): "Thanks", "Interesting", auto-replies, "not now", unsubscribe requests
- NEUTRAL (41-69): Vague interest, unclear signals, mixed messages

Triage category rules:
- positive: Interested, wants to proceed, asking buying questions, requesting demo or call
- soft_no: Not right now, reach out later, timing issue, "try me in Q3"
- hard_no: Not interested, remove me, unsubscribe, stop emailing
- ooo: Out of office, automated response, vacation reply
- wrong_person: Not the right contact, redirected to someone else, "try X instead"
- info_request: Asking for more information, pricing, a deck, or case studies before deciding

Priority rules:
- 1 (act today): positive or info_request — respond same day
- 2 (schedule follow-up): soft_no or wrong_person — add to follow-up queue
- 3 (no action): hard_no or ooo — remove or wait`;

    const aiResponse = await aiFetch("analyze-reply", {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${lovableApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: CLASSIFIER_MODEL,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.3,
      }),
    });

    if (!aiResponse.ok) {
      throw new Error(`AI API error: ${aiResponse.status}`);
    }

    const aiData = await aiResponse.json();
    const analysisText = aiData.choices?.[0]?.message?.content || '';
    
    // Parse the JSON response
    let analysis;
    try {
      // Remove any markdown code blocks if present
      const cleanedText = analysisText.replace(/```json\n?|\n?```/g, '').trim();
      analysis = JSON.parse(cleanedText);
    } catch (parseError) {
      console.error('Failed to parse AI response (length', analysisText?.length ?? 0, ')');
      // Default analysis if parsing fails
      analysis = {
        intent_score: 50,
        intent_classification: 'NEUTRAL',
        triage_category: 'soft_no',
        priority: 2,
        detected_signals: {
          has_question: false,
          has_timing: false,
          has_objection: false,
          has_positive: false,
          has_meeting_request: false,
          has_auto_reply: false,
        },
        requires_human_action: false,
        summary: 'Unable to analyze reply',
      };
    }

    // inbox-sync already identified this from the mail headers
    // (Auto-Submitted, X-Autoreply, Precedence) — evidence a model reading the
    // body cannot improve on. Overriding here keeps a chirpy "I am away until
    // Monday, contact Dana!" from being scored as interest.
    if (isAutoReply) {
      analysis = {
        ...analysis,
        intent_score: Math.min(Number(analysis?.intent_score ?? 10), 10),
        intent_classification: 'LOW_INTENT',
        triage_category: 'ooo',
        priority: 3,
        detected_signals: { ...(analysis?.detected_signals ?? {}), has_auto_reply: true },
        requires_human_action: false,
        summary: analysis?.summary || 'Out-of-office auto-reply',
      };
    }

    const triage: string = analysis.triage_category || 'soft_no';

    /*
     * A date the model named, trusted only when it is one.
     *
     * An unparseable string, a date in the past, or one more than a year out
     * is treated as no date at all — and a dateless "not now" stops the
     * sequence rather than holding it, so a bad parse can only ever stop mail
     * going out. That is the direction this guess is allowed to fail in.
     */
    const MAX_HOLD_MS = 365 * 24 * 60 * 60 * 1000;
    let checkBackAt: string | null = null;
    if (typeof analysis.check_back_at === 'string') {
      const parsed = Date.parse(analysis.check_back_at);
      if (Number.isFinite(parsed) && parsed > Date.now() && parsed - Date.now() <= MAX_HOLD_MS) {
        checkBackAt = new Date(parsed).toISOString();
      }
    }

    // An auto-reply asks nothing, so it gets no draft however the model felt.
    const suggestedReply: string | null =
      !isAutoReply && typeof analysis.suggested_reply === 'string' && analysis.suggested_reply.trim()
        ? analysis.suggested_reply.trim().slice(0, 4000)
        : null;

    // Store the analysis. A sweep may already have written a placeholder row
    // for this Gmail message. Update that row so the placeholder does not stay.
    const detectedSignals: Record<string, unknown> = {
      ...(analysis.detected_signals ?? {}),
      triage_category: analysis.triage_category || 'soft_no',
      priority: analysis.priority ?? 2,
      ...(gmailMessageId ? { gmail_message_id: gmailMessageId } : {}),
    };
    delete detectedSignals.unclassified;

    /*
     * Hard evidence first: inbox-sync read Auto-Submitted / X-Autoreply /
     * Precedence off the headers, which a model reading the body cannot
     * improve on. Then the model's own label, and 'other' when it returned
     * something not in the enum -- storing that raw would trip the column's
     * CHECK and lose the entire analysis, including the parts that were right.
     */
    const evidenceLabel = labelFromEvidence({ isAutoReply, modelLabel: analysis.outcome_label });
    const outcomeLabel = evidenceLabel
      ?? (isOutcomeLabel(analysis.outcome_label) ? analysis.outcome_label : "other");
    /*
     * An unparseable confidence is treated as no confidence, not as certainty,
     * so the reply goes to a person to confirm rather than silently entering
     * the training set as gospel.
     */
    const rawConfidence = Number(analysis.label_confidence);
    const labelConfidence = evidenceLabel
      ? 1
      : Number.isFinite(rawConfidence) && rawConfidence >= 0 && rawConfidence <= 1
        ? rawConfidence
        : null;

    // A sent email may only be referenced by the account that sent it.
    let ownedSentEmailId: string | null = null;
    if (sentEmailId) {
      const { data: ownedSend } = await supabase
        .from('sent_emails').select('id').eq('id', sentEmailId).eq('user_id', user.id).maybeSingle();
      ownedSentEmailId = ownedSend?.id ?? null;
    }

    const analysisRow = {
      user_id: user.id,
      lead_id: ownedLeadId,
      sent_email_id: ownedSentEmailId,
      reply_content: replyContent,
      intent_score: analysis.intent_score,
      intent_classification: analysis.intent_classification.toLowerCase(),
      detected_signals: detectedSignals,
      requires_human_action: analysis.requires_human_action,
      check_back_at: checkBackAt,
      suggested_reply: suggestedReply,
      analyzed_at: new Date().toISOString(),
      /*
       * The training label, beside triage_category rather than replacing it.
       * Hard header evidence wins over the model; an unrecognised value becomes
       * 'other' rather than being stored raw, because the column's CHECK would
       * reject it and lose the whole analysis with it.
       */
      outcome_label: outcomeLabel,
      objection_type: outcomeLabel === "objection" && typeof analysis.objection_type === "string"
        ? analysis.objection_type.trim().slice(0, 60) || null
        : null,
      label_confidence: labelConfidence,
      classifier_version: classifierVersion(CLASSIFIER_MODEL),
    };

    let existingId: string | null = null;
    if (ownedSentEmailId) {
      const { data: priorRows } = await supabase
        .from('reply_analysis')
        .select('id, detected_signals')
        .eq('user_id', user.id)
        .eq('sent_email_id', ownedSentEmailId);
      const prior = (priorRows ?? []) as { id: string; detected_signals?: { gmail_message_id?: string; unclassified?: boolean } }[];
      if (gmailMessageId) {
        existingId = prior.find((row) => row.detected_signals?.gmail_message_id === gmailMessageId)?.id ?? null;
      } else {
        existingId = prior.find((row) => row.detected_signals?.unclassified === true)?.id ?? null;
      }
    }

    const { data: replyAnalysis, error: insertError } = existingId
      ? await supabase
        .from('reply_analysis')
        .update(analysisRow)
        .eq('id', existingId)
        .eq('user_id', user.id)
        .select()
        .single()
      : await supabase
        .from('reply_analysis')
        .insert(analysisRow)
        .select()
        .single();

    if (insertError) {
      console.error('Error storing reply analysis:', insertError);
    }

    /*
     * Act on the reply, rather than only recording it.
     *
     * Until now this function ended here. `process-sequence-step` has always
     * carried `if (enrollment.engagement_state === 'replied')`, and that read
     * was the only reference to the value in the repository — nothing wrote
     * it, so the guard never fired and a prospect who answered kept receiving
     * the rest of the sequence.
     *
     * The decision itself lives in one SQL function because it is three writes
     * that have to agree. Failure is logged and not thrown: the classification
     * is already stored, and losing it as well would leave no record at all.
     */
    let sequenceOutcome: unknown = null;
    if (ownedLeadId) {
      const { data: applied, error: applyError } = await supabase.rpc('apply_reply_to_sequence', {
        p_user_id: user.id,
        p_lead_id: ownedLeadId,
        p_triage: triage,
        p_check_back_at: checkBackAt,
      });
      if (applyError) {
        console.error('[analyze-reply] reply not applied to the sequence:', applyError.message);
      } else {
        sequenceOutcome = applied;
        console.log('[analyze-reply] sequence outcome:', JSON.stringify(applied));
      }
    }

    /*
     * A question gets an answer waiting, not a notification saying one is
     * owed. The draft is stored for the user to edit and send — nothing here
     * sends it, and nothing here decides it is good enough to send.
     */
    let draftId: string | null = null;
    if (suggestedReply && ownedLeadId) {
      /*
       * Find, then update or insert.
       *
       * This was an upsert on (user_id, lead_id). The unique index behind it,
       * `email_drafts_user_lead_key`, is partial (WHERE lead_id IS NOT NULL),
       * and Postgres will not match ON CONFLICT to a partial index unless the
       * statement repeats its predicate, which the client cannot do. So every
       * call failed with "no unique or exclusion constraint matching the ON
       * CONFLICT specification", the branch below logged it, and not one
       * answer to a reply was ever stored. Agents and users went looking for a
       * drafted reply that had never been saved.
       *
       * The reply supersedes: an unsent first-touch draft to someone who has
       * now written to you is no longer the thing to send, and their question
       * is. trigger_context says where it came from so the previous draft's
       * absence is explainable.
       *
       * Two calls for the same lead can both pass the find and insert. The
       * second hits email_drafts_user_lead_key (23505). saveReplyDraft reads
       * the row the other call stored and updates it, still scoped to this
       * user. Dropping that error is how the drafted answer was lost.
       */
      // Answer under the subject they replied to. The analysis summary was
      // used here before, which put a sentence about the reply in the subject
      // line of an email to the person who wrote it.
      let originalSubject = '';
      if (sentEmailId) {
        const { data: sent } = await supabase
          .from('sent_emails')
          .select('subject')
          .eq('id', sentEmailId)
          .eq('user_id', user.id)
          .maybeSingle();
        originalSubject = String((sent as { subject?: string } | null)?.subject ?? '').trim();
      }
      const replySubject = originalSubject
        ? (/^re:/i.test(originalSubject) ? originalSubject : `Re: ${originalSubject}`)
        : `Re: ${(analysis.summary ?? 'your reply').toString().slice(0, 120)}`;
      const draftRow = {
        subject: replySubject.slice(0, 200),
        body: suggestedReply,
        trigger_context: `Drafted from their reply — ${triage}`,
        updated_at: new Date().toISOString(),
      };
      const { data: draft, error: draftError } = await saveReplyDraft({
        findLeadDraft: async () => {
          const { data, error } = await supabase
            .from('email_drafts')
            .select('id')
            .eq('user_id', user.id)
            .eq('lead_id', ownedLeadId)
            .maybeSingle();
          return { data: data?.id ? { id: String(data.id) } : null, error };
        },
        updateLeadDraft: async (id) => {
          const { data, error } = await supabase
            .from('email_drafts')
            .update(draftRow)
            .eq('id', id)
            .eq('user_id', user.id)
            .select('id')
            .maybeSingle();
          return { data: data?.id ? { id: String(data.id) } : null, error };
        },
        insertLeadDraft: async () => {
          const { data, error } = await supabase
            .from('email_drafts')
            .insert({ ...draftRow, user_id: user.id, lead_id: ownedLeadId })
            .select('id')
            .maybeSingle();
          return { data: data?.id ? { id: String(data.id) } : null, error };
        },
      });
      if (draftError) {
        console.error('[analyze-reply] draft answer not stored:', draftError.message);
      } else {
        draftId = (draft as { id?: string } | null)?.id ?? null;
      }
    }

    return new Response(JSON.stringify({
      success: true,
      analysis: {
        ...analysis,
        triage_category: triage,
        priority: analysis.priority ?? 2,
        id: replyAnalysis?.id,
        check_back_at: checkBackAt,
        suggested_reply: suggestedReply,
      },
      sequence: sequenceOutcome,
      draft_id: draftId,
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error: unknown) {
    console.error('Error in analyze-reply:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return new Response(JSON.stringify({ error: errorMessage }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});

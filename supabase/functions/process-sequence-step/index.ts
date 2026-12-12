import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { personalizedOutreach } from "../_shared/personalized-outreach.ts";
import { leadThreads } from "../_shared/draft-one.ts";
import { sendingAccountHoldingThread } from "../_shared/thread-mailbox.ts";
import { htmlToPlainText } from "../_shared/plain-text.ts";
import { proofFromLead, queuedCopyBlockers } from "../_shared/template-send-gate.ts";
import { bodyViolations, evaluateStoredSnapshots, releaseBinding } from "../_shared/evidence-contract.ts";
import { isUuid, replySupersedesQueuedMail } from "../_shared/reply-stop.ts";
import {
  READ_FAILURE_RETRY_MS,
  REPEATED_COPY_RETRY_MS,
  followupCopyBlockers,
  offerForSequenceStep,
  systemFollowupDecision,
} from "../_shared/sequence-step-guards.ts";
import { createClient } from "npm:@supabase/supabase-js@^2.76.1";
import { emailTouchPosition, linkedinDmGate, planChannelStep } from "../_shared/channel-steps.ts";
import { aiStepSettings } from "../_shared/channel-copy.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const supabase = createClient(supabaseUrl, supabaseKey);

    // Require authentication. Accept either an authenticated end-user JWT or
    // a service-role token (used by internal cron callers).
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Authentication required' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const bearer = authHeader.replace('Bearer ', '');
    const isServiceRole = bearer === supabaseKey;
    let authedUserId: string | null = null;
    if (!isServiceRole) {
      const { data: { user }, error: authErr } = await supabase.auth.getUser(bearer);
      if (authErr || !user) {
        return new Response(JSON.stringify({ error: 'Invalid authentication token' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      authedUserId = user.id;
    }

    const { enrollmentId } = await req.json();

    if (!enrollmentId) {
      return new Response(JSON.stringify({ error: 'enrollmentId is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Get enrollment details
    let enrollmentQuery = supabase
      .from('sequence_enrollments')
      .select(`
        *,
        sequence:email_sequences(*),
        lead:leads(*)
      `)
      .eq('id', enrollmentId);

    // Non-service-role callers can only touch their own enrollments
    if (authedUserId) {
      enrollmentQuery = enrollmentQuery.eq('user_id', authedUserId);
    }

    const { data: enrollment, error: enrollmentError } = await enrollmentQuery.single();

    if (enrollmentError || !enrollment) {
      return new Response(JSON.stringify({ error: 'Enrollment not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // The row can name another account's lead. Insert policies did not
    // require the lead and the sequence to belong to enrollment.user_id, and
    // this function runs as service role, so it would queue that lead's
    // address and stamp last_contacted_at on a row the account does not own.
    // Pause it and stop. A 200 with action "stopped" is a finished outcome:
    // the row is no longer active, so the dispatcher must not treat it as a
    // crash and retry it.
    const leadOwner = enrollment.lead?.user_id;
    const sequenceOwner = enrollment.sequence?.user_id;
    if (!enrollment.lead || !enrollment.sequence || leadOwner !== enrollment.user_id || sequenceOwner !== enrollment.user_id) {
      await supabase
        .from('sequence_enrollments')
        .update({
          status: 'paused',
          paused_reason: 'Stopped because the lead or sequence belongs to a different account.',
        })
        .eq('id', enrollmentId)
        .eq('user_id', enrollment.user_id);
      console.error(`[process-sequence-step] stopped ${enrollmentId}: lead or sequence is not owned by ${enrollment.user_id}`);
      return new Response(JSON.stringify({
        success: false,
        action: 'stopped',
        reason: 'lead_or_sequence_not_owned',
      }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Check if enrollment is active
    if (enrollment.status !== 'active') {
      return new Response(JSON.stringify({
        success: false,
        reason: `Enrollment is ${enrollment.status}`,
      }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    /*
     * Follow-ups the product writes on its own (auto follow-ups after a Studio
     * send, AI SDR touches) stop on a bounce and wait out an open critical
     * deliverability alert, the same rule that pauses agent missions. A
     * sequence the user built keeps its own rules.
     *
     * A failed read is not "no rows". data is null when the query errors, and
     * treating that as clear sends the follow-up. Both reads fail closed the
     * same way the reply read below does: push next_action_at and skip.
     */
    if (enrollment.sequence?.is_agent_followup) {
      const [{ data: bounced, error: bounceErr }, { data: openAlerts, error: alertErr }] = await Promise.all([
        supabase
          .from('sent_emails')
          .select('id')
          .eq('user_id', enrollment.user_id)
          .eq('lead_id', enrollment.lead_id)
          .eq('status', 'bounced')
          .limit(1),
        supabase
          .from('deliverability_alerts')
          .select('id')
          .eq('user_id', enrollment.user_id)
          .eq('status', 'active')
          .eq('severity', 'critical')
          .limit(1),
      ]);
      const guard = systemFollowupDecision({
        bounces: { data: bounced, error: bounceErr },
        alerts: { data: openAlerts, error: alertErr },
      });
      if (guard.action === 'stop') {
        await supabase
          .from('sequence_enrollments')
          .update({ status: 'bounced', completed_at: new Date().toISOString(), paused_reason: 'An earlier email to this lead bounced.' })
          .eq('id', enrollmentId)
          .eq('user_id', enrollment.user_id);
        return new Response(JSON.stringify({ success: true, action: 'stopped', reason: 'bounced' }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (guard.action === 'skip') {
        const retryAt = new Date(Date.now() + guard.retryMs).toISOString();
        await supabase
          .from('sequence_enrollments')
          .update({ next_action_at: retryAt })
          .eq('id', enrollmentId)
          .eq('user_id', enrollment.user_id);
        const failed = bounceErr ?? alertErr;
        if (failed) console.error(`[process-sequence-step] ${guard.reason} for ${enrollment.id}:`, failed.message);
        return new Response(JSON.stringify({ success: true, action: 'skipped', reason: guard.reason, retryAt }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    // Check if lead has replied (should exit automation)
    if (enrollment.engagement_state === 'replied') {
      await supabase
        .from('sequence_enrollments')
        .update({
          status: 'completed',
          completed_at: new Date().toISOString(),
        })
        .eq('id', enrollmentId);

      return new Response(JSON.stringify({
        success: true,
        action: 'completed',
        reason: 'Lead replied - sequence completed',
      }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    /*
     * A reply can be on the sent row before anything has written
     * engagement_state. Classification is what decides hold versus stop, and
     * it can fail. Queueing the next step in that window is how a person who
     * already answered gets another email. A reply older than the enrollment's
     * last move is a resume, and is allowed through.
     */
    const leadId = isUuid(enrollment.lead_id) ? enrollment.lead_id : null;
    const enrollmentKey = isUuid(enrollment.id) ? enrollment.id : null;
    if (leadId || enrollmentKey) {
      let replyQuery = supabase
        .from('sent_emails')
        .select('replied_at')
        .eq('user_id', enrollment.user_id)
        .not('replied_at', 'is', null)
        .order('replied_at', { ascending: false })
        .limit(1);
      if (leadId && enrollmentKey) {
        replyQuery = replyQuery.or(`lead_id.eq.${leadId},enrollment_id.eq.${enrollmentKey}`);
      } else if (leadId) {
        replyQuery = replyQuery.eq('lead_id', leadId);
      } else {
        replyQuery = replyQuery.eq('enrollment_id', enrollmentKey);
      }
      const { data: priorReplies, error: replyErr } = await replyQuery;
      if (replyErr) {
        const retryAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
        await supabase
          .from('sequence_enrollments')
          .update({ next_action_at: retryAt })
          .eq('id', enrollment.id)
          .eq('user_id', enrollment.user_id);
        console.error(`[process-sequence-step] reply check failed for ${enrollment.id}:`, replyErr.message);
        return new Response(JSON.stringify({
          success: true,
          action: 'skipped',
          reason: 'reply_check_failed',
          retryAt,
        }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (replySupersedesQueuedMail(enrollment.last_activity_at, priorReplies?.[0]?.replied_at)) {
        let applied = false;
        if (leadId) {
          const { error: applyError } = await supabase.rpc('apply_reply_to_sequence', {
            p_user_id: enrollment.user_id,
            p_lead_id: leadId,
            p_triage: 'reply',
            p_check_back_at: null,
          });
          applied = !applyError;
          if (applyError) console.error('[process-sequence-step] reply not applied:', applyError.message);
        }
        if (!applied) {
          await supabase
            .from('sequence_enrollments')
            .update({
              status: 'completed',
              engagement_state: 'replied',
              paused_until: null,
              completed_at: new Date().toISOString(),
              last_activity_at: new Date().toISOString(),
            })
            .eq('id', enrollment.id)
            .eq('user_id', enrollment.user_id);
          if (enrollmentKey) {
            await supabase.rpc('cancel_queued_sequence_mail', {
              p_enrollment_id: enrollmentKey,
              p_reason: 'They replied, so the rest of the sequence was cancelled',
            });
          }
        }
        return new Response(JSON.stringify({
          success: true,
          action: 'completed',
          reason: 'Lead replied - sequence completed',
        }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    // Get the next step to execute
    const nextStepNumber = enrollment.current_step + 1;
    
    const { data: nextStep, error: stepError } = await supabase
      .from('sequence_steps')
      .select('*')
      .eq('sequence_id', enrollment.sequence_id)
      .eq('step_number', nextStepNumber)
      .eq('is_active', true)
      .single();

    if (stepError || !nextStep) {
      // No more steps - complete the sequence
      await supabase
        .from('sequence_enrollments')
        .update({
          status: 'completed',
          completed_at: new Date().toISOString(),
        })
        .eq('id', enrollmentId);

      return new Response(JSON.stringify({
        success: true,
        action: 'completed',
        reason: 'No more steps - sequence completed',
      }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Check trigger condition
    const triggerCondition = nextStep.trigger_condition;
    const engagementState = enrollment.engagement_state;
    let shouldExecute = false;

    switch (triggerCondition) {
      case 'on_enroll':
        // 'on_enroll' means "no engagement condition, just the delay". Limiting
        // it to step 1 left every later step with this trigger permanently due
        // and permanently skipped, so follow-ups never sent. The delay is
        // already enforced by next_action_at, so being here means it is time.
        shouldExecute = true;
        break;
      case 'on_no_response':
        shouldExecute = ['contacted', 'new'].includes(engagementState);
        break;
      case 'on_open':
        shouldExecute = ['opened', 'opened_no_click'].includes(engagementState);
        break;
      case 'on_click':
        shouldExecute = engagementState === 'clicked';
        break;
      case 'on_silence':
        shouldExecute = ['silent', 'silent_after_open', 'silent_after_click'].includes(engagementState);
        break;
      default:
        shouldExecute = true; // Default to time-based
    }

    if (!shouldExecute) {
      // A step waiting on the prospect used to leave next_action_at untouched,
      // so the dispatcher re-asked the same question every few minutes forever.
      // Back it off an hour: the answer cannot change faster than the prospect.
      const retryAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      await supabase
        .from('sequence_enrollments')
        .update({ next_action_at: retryAt })
        .eq('id', enrollmentId);

      return new Response(JSON.stringify({
        success: true,
        action: 'skipped',
        reason: `Trigger condition "${triggerCondition}" not met for state "${engagementState}"`,
        retryAt,
      }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    /*
     * LinkedIn and WhatsApp steps (MULTICHANNEL_SPEC.md §1.5). The step's
     * channel column says how it is delivered; step_type stays its role. A
     * non-email step becomes one channel_actions row that the gateway sends
     * inside the account's hours and caps, then the sequence moves on exactly
     * as it does after an email. A step this lead can't receive (no number,
     * no profile, no WhatsApp consent) is recorded as skipped and either falls
     * back to email, if the step says so, or moves on.
     */
    const channelPlan = planChannelStep(nextStep, enrollment.lead ?? {});
    if (channelPlan.kind !== 'email') {
      const advance = async (state: 'contacted' | null) => {
        const nextActionAt = new Date();
        nextActionAt.setDate(nextActionAt.getDate() + (nextStep.delay_days || 0));
        nextActionAt.setHours(nextActionAt.getHours() + (nextStep.delay_hours || 0));
        await supabase
          .from('sequence_enrollments')
          .update({
            current_step: nextStepNumber,
            next_action_at: nextActionAt.toISOString(),
            last_activity_at: new Date().toISOString(),
            ...(state ? { engagement_state: state } : {}),
          })
          .eq('id', enrollmentId)
          .eq('current_step', enrollment.current_step)
          .eq('user_id', enrollment.user_id);
        return nextActionAt.toISOString();
      };
      const respond = (body: Record<string, unknown>) =>
        new Response(JSON.stringify({ success: true, ...body }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });

      let skipReason: string | null = channelPlan.kind === 'skip' ? channelPlan.reason : null;
      let fallback = channelPlan.kind === 'skip' ? channelPlan.fallback : null;
      let connectionId: string | null = null;

      if (channelPlan.kind === 'action') {
        const config = (nextStep.channel_config ?? {}) as Record<string, unknown>;
        fallback = config.fallback_channel === 'email' ? 'email' : null;
        const { data: conn } = await supabase
          .from('channel_connections')
          .select('id')
          .eq('user_id', enrollment.user_id)
          .eq('channel', channelPlan.channel)
          .in('status', ['active', 'paused'])
          .order('status', { ascending: true }) // 'active' sorts before 'paused'
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle();
        if (!conn) {
          skipReason = `No ${channelPlan.channel === 'whatsapp' ? 'WhatsApp' : 'LinkedIn'} account is connected`;
        } else {
          connectionId = conn.id;
          const { data: consent, error: consentError } = await supabase.rpc('channel_action_has_consent', {
            p_user_id: enrollment.user_id,
            p_lead_id: enrollment.lead_id,
            p_kind: channelPlan.actionKind,
            p_source: 'sequence',
          });
          if (consentError) {
            const retryAt = new Date(Date.now() + READ_FAILURE_RETRY_MS).toISOString();
            await supabase.from('sequence_enrollments').update({ next_action_at: retryAt })
              .eq('id', enrollmentId).eq('user_id', enrollment.user_id);
            return respond({ action: 'skipped', reason: 'consent_check_failed', retryAt });
          }
          if (consent !== true) skipReason = 'No WhatsApp consent on file';
        }
      }

      // A LinkedIn DM waits while this account's invite is still open.
      if (!skipReason && connectionId && channelPlan.kind === 'action' && channelPlan.actionKind === 'linkedin_dm') {
        const [{ data: identity, error: identityError }, { data: invite, error: inviteError }] = await Promise.all([
          supabase.from('lead_channel_identities').select('connection_degree')
            .eq('user_id', enrollment.user_id).eq('lead_id', enrollment.lead_id).eq('channel', 'linkedin')
            .order('connection_degree', { ascending: true, nullsFirst: false }).limit(1).maybeSingle(),
          supabase.from('channel_actions').select('status, created_at, completed_at')
            .eq('user_id', enrollment.user_id).eq('lead_id', enrollment.lead_id)
            .eq('connection_id', connectionId).eq('kind', 'linkedin_connect')
            .order('created_at', { ascending: false }).limit(1).maybeSingle(),
        ]);
        if (identityError || inviteError) {
          const retryAt = new Date(Date.now() + READ_FAILURE_RETRY_MS).toISOString();
          await supabase.from('sequence_enrollments').update({ next_action_at: retryAt })
            .eq('id', enrollmentId).eq('user_id', enrollment.user_id);
          return respond({ action: 'skipped', reason: 'invite_check_failed', retryAt });
        }
        const gate = linkedinDmGate({ degree: identity?.connection_degree ?? null, invite: invite ?? null });
        if (gate.action === 'wait') {
          await supabase.from('sequence_enrollments').update({ next_action_at: gate.retryAt })
            .eq('id', enrollmentId).eq('user_id', enrollment.user_id);
          return respond({ action: 'waiting_for_invite', retryAt: gate.retryAt });
        }
        if (gate.action === 'skip') skipReason = gate.reason;
      }

      /*
       * A step written by AI is written again for this lead at send, the way
       * an email step is. A step whose saved text was written for the preview
       * lead never goes out as it is: if this lead's version can't be
       * written, the step is skipped (or falls back to email), and a writer
       * outage waits and tries again.
       */
      let channelBody: string | null = channelPlan.kind === 'action' ? channelPlan.body : null;
      const aiStep = channelPlan.kind === 'action' ? aiStepSettings(nextStep) : null;
      if (!skipReason && connectionId && aiStep) {
        const written = await writeChannelStep(supabaseUrl, supabaseKey, {
          lead_id: enrollment.lead_id,
          kind: aiStep.kind,
          goal: aiStep.goal,
          ...(aiStep.touchNumber ? { touch_number: aiStep.touchNumber } : {}),
          ...(channelBody ? { template: channelBody } : {}),
        });
        if (written.ok) {
          channelBody = written.text;
        } else if (written.retry) {
          const retryAt = new Date(Date.now() + READ_FAILURE_RETRY_MS).toISOString();
          await supabase.from('sequence_enrollments').update({ next_action_at: retryAt })
            .eq('id', enrollmentId).eq('user_id', enrollment.user_id);
          return respond({ action: 'skipped', reason: 'channel_writer_unavailable', retryAt });
        } else if (aiStep.required) {
          skipReason = 'The message for this lead could not be written';
        }
      }

      if (skipReason) {
        // Recorded where the owner can see it, once per step.
        if (connectionId && channelPlan.kind === 'action') {
          await supabase.from('channel_actions').insert({
            user_id: enrollment.user_id,
            lead_id: enrollment.lead_id,
            connection_id: connectionId,
            enrollment_id: enrollmentId,
            sequence_id: enrollment.sequence_id,
            sequence_step: nextStepNumber,
            kind: channelPlan.actionKind,
            body_text: channelBody == null ? null : htmlToPlainText(channelBody),
            source: 'sequence',
            status: 'skipped',
            error_message: skipReason,
            completed_at: new Date().toISOString(),
          });
        }
        if (fallback === 'email' && enrollment.lead?.contact_email) {
          console.log(`[process-sequence-step] ${enrollmentId} step ${nextStepNumber}: ${skipReason}; sending the email fallback`);
        } else {
          const nextActionAt = await advance(null);
          return respond({ action: 'channel_step_skipped', reason: skipReason, nextStepNumber, nextActionAt });
        }
      } else if (channelPlan.kind === 'action' && connectionId) {
        const { data: action, error: actionError } = await supabase
          .from('channel_actions')
          .insert({
            user_id: enrollment.user_id,
            lead_id: enrollment.lead_id,
            connection_id: connectionId,
            enrollment_id: enrollmentId,
            sequence_id: enrollment.sequence_id,
            sequence_step: nextStepNumber,
            kind: channelPlan.actionKind,
            body_text: channelBody == null ? null : htmlToPlainText(channelBody),
            source: 'sequence',
            status: 'queued',
            run_after: new Date().toISOString(),
          })
          .select('id')
          .single();
        if (actionError && actionError.code !== '23505') {
          console.error('Error queueing channel action:', actionError.message);
          return new Response(JSON.stringify({ error: 'Failed to queue the channel step' }), {
            status: 500,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }
        const nextActionAt = await advance('contacted');
        return respond({
          action: actionError ? 'already_queued' : 'channel_queued',
          channelActionId: action?.id ?? null,
          nextStepNumber,
          nextActionAt,
        });
      }
    }

    // Cadence is shared; recipient copy never is. Use the same research and
    // generation gates as Studio/agents before scheduling each individual touch.
    const lead = enrollment.lead;
    /*
     * The brief the sequence was written from. `sequence:email_sequences(*)`
     * above already selects every column, so brief_id arrives with it and no
     * select list has to name a column the generated types do not carry yet.
     */
    const briefId = (enrollment.sequence as { brief_id?: string | null })?.brief_id ?? null;
    const [{ data: profile }, { data: stepRows }, { data: bank }, { data: brief }] = await Promise.all([
      supabase.from("profiles")
        .select("full_name, company_name, business_description").eq("id", enrollment.user_id).maybeSingle(),
      supabase.from("sequence_steps")
        .select("step_number, channel").eq("sequence_id", enrollment.sequence_id).eq("is_active", true),
      supabase.from("payoff_bank")
        .select("content, source_url, asserts_stat").eq("user_id", enrollment.user_id),
      briefId
        ? supabase.from("campaign_briefs")
            .select("forbidden_claims").eq("id", briefId).eq("user_id", enrollment.user_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    /*
     * Which email this is, counting email steps only: a sequence may open
     * with a LinkedIn visit or invite, and its first email is still the
     * introduction, not a follow-up.
     */
    const position = emailTouchPosition((stepRows ?? []) as { step_number: number; channel?: string | null }[], nextStepNumber);
    const emailTouch = position.touch || nextStepNumber;
    const totalSteps = position.total || nextStepNumber;
    const payoffBank = (bank ?? []) as { content: string; source_url: string | null }[];
    /*
     * System sequences keep an operational note in description, not the offer.
     * An empty profile must not be filled with that note, and it must not be
     * sent on to generate-email: a blank description is drafted anyway, and
     * the draft can state a product benefit nobody supplied.
     */
    const offer = offerForSequenceStep({
      profileDescription: profile?.business_description,
      sequenceDescription: enrollment.sequence?.description,
      autoFollowup: (enrollment.sequence as { auto_followup?: boolean } | null)?.auto_followup === true,
      agentFollowup: enrollment.sequence?.is_agent_followup === true,
    });
    if (offer.hold) {
      const retryAt = new Date(Date.now() + offer.retryMs).toISOString();
      await supabase
        .from('sequence_enrollments')
        .update({ next_action_at: retryAt })
        .eq('id', enrollment.id)
        .eq('user_id', enrollment.user_id);
      console.warn(`[process-sequence-step] ${enrollment.id} held: no business description, so the follow-up was not written`);
      return new Response(JSON.stringify({
        success: true,
        action: 'skipped',
        reason: offer.reason,
        retryAt,
      }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    /*
     * Scoped to the enrolment's owner as well as the id: a brief belongs to
     * an account, and a sequence pointing at someone else's must not import
     * their rules.
     */
    const forbiddenClaims = Array.isArray((brief as { forbidden_claims?: unknown })?.forbidden_claims)
      ? ((brief as { forbidden_claims: unknown[] }).forbidden_claims.map(String))
      : [];
    const threads = await leadThreads(supabase, enrollment.user_id, [lead.id]);
    let subject: string;
    let body: string;
    try {
      const personalized = await personalizedOutreach(async (input) => {
        const response = await fetch(`${supabaseUrl}/functions/v1/generate-email`, {
          method: "POST",
          headers: { Authorization: `Bearer ${supabaseKey}`, "Content-Type": "application/json" },
          body: JSON.stringify(input),
          signal: AbortSignal.timeout(150_000),
        });
        return { data: await response.json(), error: response.ok ? undefined : "Generation failed" };
      }, {
        lead: { id: lead.id }, tone: "professional",
        goal: emailTouch > 1 ? "4ps_followup" : "introduction",
        senderName: profile?.full_name ?? "",
        senderCompany: profile?.company_name ?? "",
        businessDescription: offer.businessDescription,
        thread: threads.get(lead.id),
        /*
         * The step number is which touch this is, not which A/B variant.
         *
         * It used to be passed as `variantNum`, and generate-email reads that
         * as "this is an A/B variant, so it has to differ in a way worth
         * measuring" -- so the day-7 proof email was asked to differ from the
         * last one for measurement rather than to do the proof job, and
         * touches 2, 3 and 4 were otherwise the identical call.
         *
         * variantNum is gone rather than set to 0: these touches are a
         * cadence, and none of them is an A/B variant of another.
         */
        touchNumber: emailTouch,
        touchCount: totalSteps,
        /*
         * The brief's forbidden claims. They bound the preview and had never
         * reached a send, because nothing recorded which brief a sequence was
         * written from until email_sequences.brief_id.
         */
        forbiddenClaims,
        /*
         * The proof points the owner approved. They bound the copy in the
         * sequence builder and were never loaded here, so every figure the
         * owner had curated was ignored by the email that actually went out.
         */
        payoffBank,
      }, { allowWeakScore: emailTouch > 1 });
      subject = personalized.subject;
      body = personalized.body;
    } catch (error) {
      const retryAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      await supabase.from("sequence_enrollments").update({ next_action_at: retryAt })
        .eq("id", enrollment.id).eq("user_id", enrollment.user_id);
      /*
       * Record why. The dispatcher only logs non-200 answers, so a draft the
       * checks turned down left no trace anywhere: on Dec 11 seventeen
       * follow-ups kept retrying every 30 minutes and nobody could see why.
       */
      await supabase.from("system_events").insert({
        event_type: "sequence_step_blocked",
        severity: "warning",
        description: `Step ${nextStepNumber} for lead ${lead.id} was not written: ${error instanceof Error ? error.message : "generation failed"}`,
        metadata: { enrollment_id: enrollment.id, user_id: enrollment.user_id, lead_id: lead.id, step: nextStepNumber, retry_at: retryAt },
      }).then(() => {}, () => {});
      return new Response(JSON.stringify({ success: false, action: "skipped", reason: "personalization_failed",
        blockers: [error instanceof Error ? error.message : "Research-led generation failed"], retryAt }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const { data: snapRows } = lead?.id
      ? await supabase.from("research_snapshots").select("payload").eq("user_id", enrollment.user_id).eq("lead_id", lead.id)
      : { data: [] };
    const host = (() => {
      const raw = String(lead?.company_website ?? "");
      try { return new URL(raw.includes("://") ? raw : `https://${raw}`).hostname.replace(/^www\./, ""); }
      catch { return null; }
    })();
    const evidenceDecision = evaluateStoredSnapshots({
      userId: String(enrollment.user_id ?? ""),
      leadId: String(lead?.id ?? ""),
      company: String(lead?.company_name ?? ""),
      websiteHost: host,
      now: new Date().toISOString(),
      stored: (snapRows ?? []).map((row: { payload?: unknown }) => row.payload).filter(Boolean),
    });
    const { data: senderProfile } = await supabase.from("profiles").select("full_name").eq("id", enrollment.user_id).maybeSingle();
    const stepShape = emailTouch > 1 ? "continuation" as const : "first_touch" as const;
    const evidenceBlockers = bodyViolations(body, evidenceDecision, String(senderProfile?.full_name ?? ""), subject, String(lead?.company_name ?? ""), stepShape);
    const bound = releaseBinding(subject, body, evidenceDecision.evidenceId);
    if (!evidenceBlockers.length && !evidenceDecision.evidenceId) {
      evidenceBlockers.push(`The send is missing the evidence id for this body (${bound.length} bytes).`);
    }
    const copyBlockers = [...evidenceBlockers, ...queuedCopyBlockers(subject, body, proofFromLead(lead))];
    if (copyBlockers.length > 0) {
      const retryAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      await supabase
        .from('sequence_enrollments')
        .update({ next_action_at: retryAt })
        .eq('id', enrollmentId)
        .eq('user_id', enrollment.user_id);
      console.warn(`[process-sequence-step] ${enrollmentId} copy held: ${copyBlockers.join('; ')}`);
      return new Response(JSON.stringify({
        success: false,
        action: 'skipped',
        reason: 'ungrounded_template',
        blockers: copyBlockers.slice(0, 5),
        retryAt,
      }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    /*
     * A follow-up must read as a follow-up. Every earlier email to this lead
     * is compared, not only the newest: the first auto follow-up repeated the
     * first touch's opening line after a hand-written follow-up had gone in
     * between. A failed read holds rather than sends, like the reads above.
     */
    if (emailTouch > 1) {
      const { data: priorRows, error: priorErr } = await supabase
        .from('sent_emails')
        .select('body_text')
        .eq('user_id', enrollment.user_id)
        .eq('lead_id', enrollment.lead_id)
        .not('sent_at', 'is', null)
        .order('sent_at', { ascending: false })
        .limit(20);
      const repeatBlockers = priorErr
        ? ['The earlier emails to this lead could not be read, so the follow-up was not checked against them.']
        : followupCopyBlockers({
            body: htmlToPlainText(body),
            priorBodies: (priorRows ?? []).map((row: { body_text?: string | null }) => row.body_text),
            contactName: lead?.contact_name,
          });
      if (repeatBlockers.length > 0) {
        const retryAt = new Date(Date.now() + (priorErr ? READ_FAILURE_RETRY_MS : REPEATED_COPY_RETRY_MS)).toISOString();
        await supabase
          .from('sequence_enrollments')
          .update({ next_action_at: retryAt })
          .eq('id', enrollmentId)
          .eq('user_id', enrollment.user_id);
        console.warn(`[process-sequence-step] ${enrollmentId} follow-up held: ${repeatBlockers.join('; ')}`);
        return new Response(JSON.stringify({
          success: false,
          action: 'skipped',
          reason: priorErr ? 'prior_mail_check_failed' : 'repeats_earlier_email',
          blockers: repeatBlockers.slice(0, 3),
          retryAt,
        }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    /*
     * A follow-up answers the thread the lead already has, from the mailbox
     * that holds it. Without this every queued follow-up went out as a new
     * email with its own subject, from whichever mailbox came up first.
     */
    let replyThreadId: string | null = null;
    let replyAccountId: string | null = null;
    if (emailTouch > 1 || enrollment.sequence?.is_agent_followup) {
      const { data: prior } = await supabase
        .from('sent_emails')
        .select('gmail_thread_id, sending_account_id')
        .eq('user_id', enrollment.user_id)
        .eq('lead_id', enrollment.lead_id)
        .not('gmail_thread_id', 'is', null)
        .not('sent_at', 'is', null)
        .in('status', ['sent', 'delivered', 'opened', 'clicked'])
        .order('sent_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      replyThreadId = prior?.gmail_thread_id ? String(prior.gmail_thread_id) : null;
      replyAccountId = prior?.sending_account_id ? String(prior.sending_account_id) : null;
      if (replyThreadId && !replyAccountId) {
        try {
          replyAccountId = await sendingAccountHoldingThread(supabase, enrollment.user_id, replyThreadId);
        } catch (e) {
          console.warn(`[process-sequence-step] ${enrollmentId}: mailbox probe failed (non-fatal)`, e instanceof Error ? e.message : e);
        }
      }
    }

    // Create sent_email record (actual sending would be done by send-email function)
    const { data: sentEmail, error: emailError } = await supabase
      .from('sent_emails')
      .insert({
        user_id: enrollment.user_id,
        lead_id: enrollment.lead_id,
        to_email: lead?.contact_email || '',
        subject,
        body_text: htmlToPlainText(body),
        sequence_id: enrollment.sequence_id,
        sequence_step: nextStepNumber,
        enrollment_id: enrollmentId,
        reply_to_gmail_thread_id: replyThreadId,
        sending_account_id: replyAccountId,
        // 'scheduled' + scheduled_at lets the process-scheduled-emails cron
        // pick this row up. 'pending' would leave it stranded forever.
        status: 'scheduled',
        scheduled_at: new Date().toISOString(),
        // The column defaults to now(); an unsent row must not claim a send time.
        sent_at: null,
      })
      .select()
      .single();

    if (emailError) {
      // 23505 is the unique step guard: another pass already queued this step.
      // Advance only if this enrollment is still on the old step, and do not
      // insert a second email.
      if (emailError.code === '23505') {
        await supabase
          .from('sequence_enrollments')
          .update({
            current_step: nextStepNumber,
            last_activity_at: new Date().toISOString(),
          })
          .eq('id', enrollmentId)
          .eq('current_step', enrollment.current_step)
          .eq('user_id', enrollment.user_id);
        return new Response(JSON.stringify({
          success: true,
          action: 'already_queued',
          nextStepNumber,
        }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      console.error('Error creating sent email:', emailError);
      return new Response(JSON.stringify({ error: 'Failed to create email record' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Calculate next action time
    const nextActionAt = new Date();
    nextActionAt.setDate(nextActionAt.getDate() + (nextStep.delay_days || 0));
    nextActionAt.setHours(nextActionAt.getHours() + (nextStep.delay_hours || 0));

    // Update enrollment
    await supabase
      .from('sequence_enrollments')
      .update({
        current_step: nextStepNumber,
        next_action_at: nextActionAt.toISOString(),
        last_activity_at: new Date().toISOString(),
        engagement_state: 'contacted',
      })
      .eq('id', enrollmentId)
      .eq('current_step', enrollment.current_step)
      .eq('user_id', enrollment.user_id);

    // Update lead engagement state
    await supabase
      .from('leads')
      .update({
        engagement_state: 'contacted',
        last_contacted_at: new Date().toISOString(),
      })
      .eq('id', enrollment.lead_id)
      .eq('user_id', enrollment.user_id);

    return new Response(JSON.stringify({
      success: true,
      action: 'email_queued',
      sentEmailId: sentEmail.id,
      nextStepNumber,
      nextActionAt: nextActionAt.toISOString(),
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error: unknown) {
    console.error('Error in process-sequence-step:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return new Response(JSON.stringify({ error: errorMessage }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});

/**
 * One WhatsApp or LinkedIn message for one lead, from generate-channel-message.
 * `retry` is true when the writer could not be reached (try later), false
 * when it answered but the draft did not clear its checks.
 */
async function writeChannelStep(
  supabaseUrl: string,
  serviceKey: string,
  payload: Record<string, unknown>,
): Promise<{ ok: true; text: string } | { ok: false; retry: boolean }> {
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/generate-channel-message`, {
      method: "POST",
      headers: { Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(90_000),
    });
    if (!res.ok) return { ok: false, retry: res.status >= 500 || res.status === 402 };
    const data = await res.json() as { message?: string; quality_status?: string };
    if (data.quality_status === "clear" && typeof data.message === "string" && data.message.trim()) {
      return { ok: true, text: data.message.trim() };
    }
    return { ok: false, retry: false };
  } catch {
    return { ok: false, retry: true };
  }
}

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { secretsEqual } from "../_shared/internal-auth.ts";
import { claimReplyNotifications, notifyRepliesReceived } from "../_shared/notify-events.ts";
import { ownMessageAfterReply } from "../_shared/reply-stop.ts";
import { createClient } from "npm:@supabase/supabase-js@^2.76.1";
import { captureSentMail } from "../_shared/capture-sent-mail.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function decodeBase64Url(encoded: string): string {
  const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder("utf-8").decode(bytes);
  } catch {
    return "";
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Gmail charges quota units per call and enforces a per-user-per-minute cost
 * ceiling. A tight loop over hundreds of `format=full` threads blew straight
 * through it: every throttled thread was dropped and the run still reported
 * success, so a real reply could sit in Gmail unseen. Space the calls out and
 * retry a throttled one with backoff instead of losing it.
 */
async function fetchGmailThread(
  threadId: string,
  token: string
): Promise<{ ok: true; thread: any } | { ok: false; notFound?: boolean; rateLimited?: boolean; error?: string }> {
  let delay = 1_000;
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/threads/${threadId}?format=full`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (res.ok) return { ok: true, thread: await res.json() };
    if (res.status === 404) return { ok: false, notFound: true };

    const body = await res.text();
    const throttled =
      res.status === 429 ||
      (res.status === 403 && /rateLimitExceeded|userRateLimitExceeded|Quota exceeded/i.test(body));
    if (!throttled) return { ok: false, error: `Gmail API ${res.status}: ${body}` };

    if (attempt === 3) return { ok: false, rateLimited: true, error: `Gmail API ${res.status}: ${body}` };
    await sleep(delay + Math.floor(Math.random() * 400));
    delay *= 2;
  }
  return { ok: false, rateLimited: true };
}

function extractBody(payload: any): string {
  if (!payload) return "";

  if (payload.mimeType === "text/plain" && payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }

  if (payload.parts && Array.isArray(payload.parts)) {
    // Prefer text/plain part
    for (const part of payload.parts) {
      if (part.mimeType === "text/plain" && part.body?.data) {
        return decodeBase64Url(part.body.data);
      }
    }
    // Fall back to recursive extraction on first part
    for (const part of payload.parts) {
      const text = extractBody(part);
      if (text) return text;
    }
  }

  if (payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }

  return "";
}

/**
 * Refresh a single integration's access token. All writes are scoped by the
 * integration row id so sibling Google mailboxes are never touched.
 */
async function refreshAccessToken(
  adminClient: any,
  integration: any
): Promise<string> {
  const config = integration.config as any;
  const clientId = Deno.env.get("GOOGLE_CLIENT_ID")!;
  const clientSecret = Deno.env.get("GOOGLE_CLIENT_SECRET")!;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: config.refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!res.ok) {
    const err = await res.json();
    if (err.error === "invalid_grant") {
      await adminClient
        .from("integrations")
        .update({ is_active: false })
        .eq("id", integration.id);
    }
    throw new Error(`Token refresh failed: ${err.error_description || err.error}`);
  }

  const tokens = await res.json();
  const newExpiresAt = Date.now() + tokens.expires_in * 1000;

  await adminClient
    .from("integrations")
    .update({
      config: {
        ...config,
        accessToken: tokens.access_token,
        expiresAt: newExpiresAt,
        refreshToken: tokens.refresh_token || config.refreshToken,
      },
    })
    .eq("id", integration.id);

  return tokens.access_token;
}

type SyncedReply = {
  sentEmailId: string;
  gmailMessageId: string;
  bodyText: string;
  isAutoReply: boolean;
  leadId: string | null;
  enrollmentId: string | null;
};

/**
 * Classification is what turns a reply into a hold or a stop, and it is also
 * the only thing that used to stop the sequence. When it does not run, or it
 * fails, the sequence has to stop anyway: a person wrote back.
 */
async function stopSequenceForReply(adminClient: any, userId: string, reply: SyncedReply) {
  if (reply.leadId) {
    const { error } = await adminClient.rpc("apply_reply_to_sequence", {
      p_user_id: userId,
      p_lead_id: reply.leadId,
      p_triage: "reply",
      p_check_back_at: null,
    });
    if (error) console.error("[inbox-sync] reply did not stop the sequence:", error.message);
    return;
  }
  if (!reply.enrollmentId) return;
  const { error } = await adminClient
    .from("sequence_enrollments")
    .update({
      status: "completed",
      engagement_state: "replied",
      paused_until: null,
      paused_reason: null,
      last_activity_at: new Date().toISOString(),
    })
    .eq("id", reply.enrollmentId)
    .eq("user_id", userId)
    .in("status", ["active", "paused"]);
  if (error) console.error("[inbox-sync] enrollment stop failed:", error.message);
  const { error: cancelError } = await adminClient.rpc("cancel_queued_sequence_mail", {
    p_enrollment_id: reply.enrollmentId,
    p_reason: "They replied, so the rest of the sequence was cancelled",
  });
  if (cancelError) console.error("[inbox-sync] queued mail not cancelled:", cancelError.message);
}

/** So the next sweep recognises this Gmail message and does not record it again. */
async function rememberUnclassifiedReply(adminClient: any, userId: string, reply: SyncedReply): Promise<string | null> {
  const { data, error } = await adminClient.from("reply_analysis").insert({
    user_id: userId,
    lead_id: reply.leadId,
    sent_email_id: reply.sentEmailId,
    reply_content: (reply.bodyText || "").slice(0, 8000),
    intent_score: reply.isAutoReply ? 5 : 50,
    intent_classification: reply.isAutoReply ? "low_intent" : "neutral",
    detected_signals: {
      gmail_message_id: reply.gmailMessageId,
      triage_category: reply.isAutoReply ? "ooo" : "reply",
      unclassified: !reply.isAutoReply,
    },
    triage_category: reply.isAutoReply ? "ooo" : "reply",
    requires_human_action: !reply.isAutoReply,
    analyzed_at: new Date().toISOString(),
  }).select("id").maybeSingle();
  if (error) {
    console.error("[inbox-sync] reply marker not stored:", error.message);
    return null;
  }
  return data?.id ?? null;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Missing authorization header" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceKey);

    let payload: {
      testEmail?: string;
      includeOwnReplies?: boolean;
      analyzeReplies?: boolean;
      forAgent?: boolean;
      userId?: string;
    } = {};
    try {
      payload = await req.json();
    } catch {
      payload = {};
    }

    const allowedOwnReplyEmail = payload.includeOwnReplies
      ? (payload.testEmail ?? "").trim().toLowerCase()
      : "";

    /**
     * Two callers, one body of logic.
     *
     * Until now this only ran with a signed-in user's token, which meant a
     * reply was only ever discovered while someone had the inbox open. The
     * scheduled sweeper (sync-inboxes) authenticates as the service role or
     * with the vault trigger secret and names the user it is syncing.
     */
    const bearer = authHeader.replace(/^Bearer\s+/i, "").trim();
    const internalSecret = Deno.env.get("INTERNAL_TRIGGER_SECRET") ?? "";
    const isInternal = secretsEqual(bearer, serviceKey) || secretsEqual(bearer, internalSecret);

    let user: { id: string } | null = null;
    if (isInternal) {
      if (!payload.userId) {
        return new Response(JSON.stringify({ error: "userId is required for internal calls" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      user = { id: payload.userId };
    } else {
      const { data: { user: authedUser }, error: authError } = await adminClient.auth.getUser(bearer);
      if (authError || !authedUser) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      user = { id: authedUser.id };
    }
    const analyzeAuthHeader = isInternal ? `Bearer ${serviceKey}` : authHeader;

    // Enumerate ALL active Google mailboxes — users may connect more than one.
    const { data: integrations, error: integrationError } = await adminClient
      .from("integrations")
      .select("id, config")
      .eq("user_id", user.id)
      .eq("integration_id", "google")
      .eq("is_active", true)
      .order("updated_at", { ascending: false });

    const activeIntegrations = (integrations || []).filter((i: any) => i?.config);

    if (integrationError || activeIntegrations.length === 0) {
      return new Response(
        JSON.stringify({ error: "Google integration not connected", needsReconnect: true }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Per-integration access tokens (refreshed independently).
    type Mailbox = { id: string; token: string | null; email: string };
    const mailboxes: Record<string, Mailbox> = {};
    for (const integration of activeIntegrations) {
      const config = integration.config as any;
      let token: string | null = config.accessToken ?? null;
      if (!config.expiresAt || config.expiresAt < Date.now() + 60000) {
        try {
          token = await refreshAccessToken(adminClient, integration);
        } catch (e: any) {
          console.error(`Token refresh failed for integration ${integration.id}:`, e.message);
          token = null;
        }
      }
      mailboxes[integration.id] = {
        id: integration.id,
        token,
        email: config.googleEmail || "",
      };
    }

    if (Object.values(mailboxes).every((m) => !m.token)) {
      return new Response(
        JSON.stringify({ error: "Google authorization expired", needsReconnect: true }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Map sending_account_id -> integration id so each thread is polled with
    // the mailbox it was actually sent from.
    const { data: sendingAccounts } = await adminClient
      .from("sending_accounts")
      .select("id, integration_id")
      .eq("user_id", user.id);
    const accountToIntegration: Record<string, string> = {};
    for (const sa of sendingAccounts || []) {
      if (sa.integration_id) accountToIntegration[sa.id] = sa.integration_id;
    }

    const defaultMailbox =
      Object.values(mailboxes).find((m) => m.token) as Mailbox;

    // Mail sent from Gmail outside OutReign (by hand, Claude, another AI tool)
    // to a saved lead is logged here first, so the reply check below covers it.
    // A failure here never stops the reply check.
    let captured = { logged: 0, skipped: 0, errors: [] as string[] };
    try {
      captured = await captureSentMail(adminClient, user.id, Object.values(mailboxes));
      if (captured.errors.length) {
        console.error(`[inbox-sync] sent-mail capture: ${captured.errors.slice(0, 5).join(" | ")}`);
      }
    } catch (e) {
      console.error("[inbox-sync] sent-mail capture failed:", (e as Error).message);
    }

    const { data: activeThreads, error: threadsError } = await adminClient
      .from("sent_emails")
      .select("id, gmail_thread_id, sent_at, to_email, subject, sending_account_id, lead_id, enrollment_id")
      .eq("user_id", user.id)
      .not("gmail_thread_id", "is", null)
      .eq("agent_thread_status", "active")
      .gte("sent_at", new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString())
      // Newest first, and enough of them. An unordered limit of 50 against 130
      // live threads silently skipped most of the mailbox, which is how a real
      // reply could sit in Gmail while every sync reported zero.
      .order("sent_at", { ascending: false })
      .limit(300);

    if (threadsError) throw new Error(`Failed to fetch active threads: ${threadsError.message}`);

    const threads = activeThreads || [];
    const replies: any[] = [];
    // Already stored by an earlier sweep. Returned only to an agent run, and
    // only after that run claims the row, so two runs cannot both answer it.
    const agentReplies: any[] = [];

    const existingByMessage = new Map<string, { id: string; processed: boolean }>();
    if (threads.length > 0) {
      const { data: existingReplies } = await adminClient
        .from("reply_analysis")
        .select("id, sent_email_id, detected_signals, processed_by_agent")
        .in(
          "sent_email_id",
          threads.map((t: any) => t.id)
        );

      for (const r of existingReplies || []) {
        const signals = r.detected_signals as any;
        if (signals?.gmail_message_id) {
          existingByMessage.set(signals.gmail_message_id, {
            id: r.id,
            processed: r.processed_by_agent === true,
          });
        }
      }
    }

    // Threads Gmail throttled us out of, so the caller knows this run was
    // partial rather than reading "no replies" as "there are none".
    const throttledThreadIds: string[] = [];
    let processedCount = 0;

    for (const thread of threads) {
      try {
        const integrationId = thread.sending_account_id
          ? accountToIntegration[thread.sending_account_id]
          : undefined;
        const preferred =
          (integrationId ? mailboxes[integrationId] : undefined) ?? defaultMailbox;
        // A Gmail thread id only exists in the mailbox that sent it. Mail sent
        // straight from Gmail and logged by hand has no sending account, so the
        // "default" mailbox (the most recently refreshed one) is a guess. When
        // the guess does not hold the thread, try the user's other mailboxes
        // instead of reading the 404 as "no reply". This is how a real reply
        // in brandon@ sat unseen while the sync polled outreign.seed@.
        const candidates = [
          preferred,
          ...Object.values(mailboxes).filter((m) => m.id !== preferred?.id),
        ].filter((m): m is Mailbox => !!m?.token);
        if (candidates.length === 0) continue;

        let mailbox = candidates[0];
        let fetched: Awaited<ReturnType<typeof fetchGmailThread>> = { ok: false, notFound: true };
        for (const candidate of candidates) {
          // Pace the calls: a burst of full-thread reads is what trips Gmail's
          // per-minute cost ceiling.
          if (processedCount > 0) await sleep(120);
          processedCount++;
          mailbox = candidate;
          fetched = await fetchGmailThread(thread.gmail_thread_id, candidate.token as string);
          if (fetched.ok || !fetched.notFound) break;
          // Only a pinned sending account is authoritative; don't hunt past it.
          if (integrationId && mailboxes[integrationId]?.token) break;
        }
        if (!fetched.ok) {
          if (fetched.notFound) continue;
          if (fetched.rateLimited) {
            throttledThreadIds.push(thread.gmail_thread_id);
            console.warn(
              `Gmail rate limit on thread ${thread.gmail_thread_id}; it will be retried next sweep`
            );
            // Give the quota window room to recover before the next thread.
            await sleep(2_000);
            continue;
          }
          throw new Error(fetched.error || "Gmail thread fetch failed");
        }

        const gmailThread = fetched.thread;
        const messages: any[] = gmailThread.messages || [];
        const sentAt = new Date(thread.sent_at).getTime();

        const recipientEmail = (thread.to_email || "").toLowerCase().trim();
        const recipientDomain = recipientEmail.split("@")[1] || "";

        for (const message of messages) {
          const headers: any[] = message.payload?.headers || [];
          const headerValue = (name: string) =>
            headers.find((h: any) => h.name?.toLowerCase() === name)?.value || "";
          const fromHeader = headerValue("from");
          const subjectHeader = headerValue("subject") || thread.subject || "";

          const fromEmail = fromHeader.match(/<(.+?)>/)
            ? fromHeader.match(/<(.+?)>/)![1]
            : fromHeader.trim();

          // Bounce/DSN notifications are not replies — sync-bounces handles them.
          if (/mailer-daemon|postmaster|no-?reply|do-?not-?reply/i.test(fromEmail.toLowerCase()) ||
              /delivery status notification|undelivered mail|undeliverable|delivery incomplete/i.test(subjectHeader)) {
            continue;
          }

          // Auto-responders (out of office, vacation, ticket bots) are not a
          // human responding to the email.
          const isAutoReply =
            !!headerValue("auto-submitted").replace(/^no$/i, "") ||
            !!headerValue("x-autoreply") ||
            !!headerValue("x-autorespond") ||
            /^(vacation|out of office|autoreply|auto_reply)/i.test(headerValue("precedence")) ||
            /(out of (the )?office|automatic reply|auto[- ]?reply|autoresponder|away from my (desk|email)|on (vacation|leave|holiday))/i.test(subjectHeader);
          // Not dropped any more — recorded, and kept out of the reply stats.
          //
          // An out-of-office is not a human reply, so counting it would inflate
          // reply rate. But discarding it lost the whole event: it never
          // reached the inbox, the agent could not mention it, and the user
          // only learned about it by looking in Gmail. It is real information
          // — the address is live and monitored, and the person is back on a
          // date worth following up after.
          //
          // So it flows through like any other message and is excluded from
          // replied_at below instead.

          // Skip messages sent by any of the user's own connected mailboxes
          const ownEmails = Object.values(mailboxes)
            .map((m) => m.email.toLowerCase())
            .filter(Boolean);
          const normalizedFromEmail = fromEmail.toLowerCase();
          if (ownEmails.includes(normalizedFromEmail) && normalizedFromEmail !== allowedOwnReplyEmail) {
            continue;
          }

          // A reply only counts when it comes from the person we emailed (or a
          // colleague on the same domain, e.g. forwarded internally).
          const fromDomain = normalizedFromEmail.split("@")[1] || "";
          const isFromRecipient =
            normalizedFromEmail === recipientEmail ||
            (!!recipientDomain && fromDomain === recipientDomain) ||
            normalizedFromEmail === allowedOwnReplyEmail;
          if (!isFromRecipient) continue;

          const internalDate = parseInt(message.internalDate || "0", 10);
          if (internalDate <= sentAt) continue;

          const gmailMessageId: string = message.id;
          const bodyText = extractBody(message.payload);
          const userRepliedAfter = ownMessageAfterReply(internalDate, messages.map((other: any) => {
            const otherHeaders: any[] = other.payload?.headers || [];
            const otherFromHeader = otherHeaders.find((h: any) => h.name?.toLowerCase() === "from")?.value || "";
            const otherFrom = (otherFromHeader.match(/<(.+?)>/)?.[1] ?? otherFromHeader).trim().toLowerCase();
            return {
              atMs: parseInt(other.internalDate || "0", 10),
              fromUs: ownEmails.includes(otherFrom),
            };
          }));
          const prior = existingByMessage.get(gmailMessageId);
          if (prior) {
            // The sweep already stored this. Do not notify or insert again.
            // An agent run still needs the body, once, so it can draft.
            if (payload.forAgent && !prior.processed) {
              // The claim decides whether this reply is recent enough to
              // auto-answer. The clock is the Gmail time, passed in here.
              const receivedAt = Number.isFinite(internalDate) && internalDate > 0
                ? new Date(internalDate).toISOString()
                : null;
              const { data: claimed, error: claimError } = await adminClient.rpc("claim_reply_for_agent", {
                p_id: prior.id,
                p_user_id: user.id,
                p_received_at: receivedAt,
              });
              if (claimError) console.error("[inbox-sync] reply claim failed:", claimError.message);
              else if (claimed === true) {
                agentReplies.push({
                  sentEmailId: thread.id,
                  gmailMessageId,
                  fromEmail,
                  subject: subjectHeader,
                  bodyText,
                  receivedAt,
                  gmailThreadId: thread.gmail_thread_id,
                  integrationId: mailbox.id,
                  isAutoReply,
                  leadId: thread.lead_id ?? null,
                  enrollmentId: thread.enrollment_id ?? null,
                  analysisId: prior.id,
                  userRepliedAfter,
                });
              }
            }
            continue;
          }

          replies.push({
            sentEmailId: thread.id,
            gmailMessageId,
            fromEmail,
            subject: subjectHeader,
            bodyText,
            receivedAt: new Date(internalDate).toISOString(),
            gmailThreadId: thread.gmail_thread_id,
            integrationId: mailbox.id,
            isAutoReply,
            leadId: thread.lead_id ?? null,
            enrollmentId: thread.enrollment_id ?? null,
            userRepliedAfter,
          });

          existingByMessage.set(gmailMessageId, { id: "", processed: true });
        }

      } catch (threadErr: any) {
        console.error(`Error processing thread ${thread.gmail_thread_id}:`, threadErr.message);
      }
    }

    // Persist reply attribution so reply-rate analytics reflect reality.
    // Earliest reply per sent email wins; never overwrite an existing value.
    // Auto-responders are deliberately excluded: an out-of-office is not the
    // prospect replying, and stamping replied_at for one would report a reply
    // rate the sender never earned.
    const earliestReply: Record<string, string> = {};
    for (const r of replies) {
      if (r.isAutoReply) continue;
      const current = earliestReply[r.sentEmailId];
      if (!current || r.receivedAt < current) earliestReply[r.sentEmailId] = r.receivedAt;
    }

    // Record every message in the inbox's own table.
    //
    // reply_threads is what the unified inbox reads — it owns the read flag,
    // the classification and the delete. Nothing in production ever wrote to
    // it: the only insert in the whole repo is admin-demo-data's seeder, so
    // the inbox's reply tabs could only ever show demo rows while real replies
    // went to reply_analysis, which the inbox does not read. That is why a
    // reply lands in Gmail and shows up nowhere here.
    if (replies.length) {
      const { error: threadErr } = await adminClient.from("reply_threads").insert(
        replies.map((r) => ({
          user_id: user.id,
          lead_id: r.leadId,
          sender_email: r.fromEmail,
          subject: r.subject,
          reply_body: r.bodyText,
          // The AI classification lands separately via analyze-reply; this is
          // the one verdict we can make without a model, and it is the one the
          // user asked to be able to see.
          classification: r.isAutoReply ? "ooo" : null,
          read: false,
          demo_seed: false,
        })),
      );
      if (threadErr) console.error("reply_threads insert failed:", threadErr.message);

      /**
       * Tell them, now.
       *
       * A reply is the one event in this product that decays: answered within
       * the hour it is a conversation, answered tomorrow it is a apology. This
       * was silent, so the only way to find out was to open the app and look.
       *
       * Auto-replies are dropped rather than counted. An out-of-office is not
       * someone waiting on an answer, and being buzzed for one is how a person
       * learns to turn notifications off — which would cost every other event
       * here too. One notification for the whole batch, for the same reason.
       */
      // Only replies that are recent and that no overlapping sweep has
      // already announced. See claimReplyNotifications.
      const human = await claimReplyNotifications(
        adminClient,
        user.id,
        replies.filter((r) => !r.isAutoReply),
      );
      if (human.length) {
        await notifyRepliesReceived(
          user.id,
          human.map((r) => ({ fromEmail: r.fromEmail, subject: r.subject })),
        );
      }
    }
    for (const [sentEmailId, receivedAt] of Object.entries(earliestReply)) {
      const { error: replyErr } = await adminClient
        .from("sent_emails")
        .update({ replied_at: receivedAt })
        .eq("id", sentEmailId)
        .eq("user_id", user.id)
        .is("replied_at", null);
      if (replyErr) console.error(`Failed to mark reply on ${sentEmailId}:`, replyErr.message);
    }

    // Classify when asked. The sequence still stops when classification does
    // not happen: the agent classifies for itself, the performance page syncs
    // without asking, and the model call can fail. An auto-reply is recorded
    // and does not stop anything.
    for (const r of replies) {
      let classified = false;
      let storedId: string | null = null;
      if (payload.analyzeReplies && r.bodyText?.trim()) {
        try {
          const res = await fetch(`${supabaseUrl}/functions/v1/analyze-reply`, {
            method: "POST",
            headers: { Authorization: analyzeAuthHeader, "Content-Type": "application/json" },
            body: JSON.stringify({
              replyContent: r.bodyText,
              sentEmailId: r.sentEmailId,
              gmailMessageId: r.gmailMessageId,
              leadId: r.leadId,
              // Determined from the mail headers, which the model cannot see.
              isAutoReply: r.isAutoReply,
              userId: isInternal ? user.id : undefined,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            console.error(`analyze-reply ${res.status}: ${data?.error ?? ""}`);
          } else {
            classified = true;
            storedId = data?.analysis?.id ?? null;
            const action = data?.sequence?.action;
            // 'ignored' from the model is not a reason to keep mailing a person.
            // An auto-reply is, and isAutoReply is how we know.
            if (!r.isAutoReply && action !== "stopped" && action !== "held") {
              await stopSequenceForReply(adminClient, user.id, r);
            }
          }
        } catch (e: any) {
          console.error("analyze-reply failed:", e.message);
        }
      }
      if (!classified) {
        storedId = await rememberUnclassifiedReply(adminClient, user.id, r);
        if (!r.isAutoReply) await stopSequenceForReply(adminClient, user.id, r);
      }
      // The agent found this before the sweep had stored it. Same claim as a
      // row the sweep stored earlier: 72 hours from when they replied, after
      // the ship cutoff, and only one run wins.
      if (payload.forAgent) {
        if (!storedId || !r.receivedAt) continue;
        const { data: claimed, error: claimError } = await adminClient.rpc("claim_reply_for_agent", {
          p_id: storedId,
          p_user_id: user.id,
          p_received_at: r.receivedAt,
        });
        if (claimError) console.error("[inbox-sync] fresh reply claim failed:", claimError.message);
        else if (claimed === true) r.analysisId = storedId;
      }
    }

    const fresh = payload.forAgent ? replies.filter((r) => r.analysisId) : replies;

    return new Response(
      JSON.stringify({
        success: true,
        replies: fresh.concat(agentReplies),
        threadsChecked: threads.length,
        newReplies: replies.length,
        capturedSent: captured.logged,
        // A throttled sweep is partial, not empty.
        rateLimitedThreads: throttledThreadIds.length,
        partial: throttledThreadIds.length > 0,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("inbox-sync error:", err);
    return new Response(
      JSON.stringify({ error: err.message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});

/**
 * Logs email the user sent from Gmail outside OutReign (by hand, from Claude,
 * from another AI tool) to people already in their saved leads, so inbox-sync
 * then watches those threads for replies like any other. Runs inside
 * inbox-sync, which already holds a fresh token for each connected mailbox.
 *
 * Per mailbox it reads the Sent folder since a stored cursor and logs one
 * sent_emails row per thread and saved lead. It never creates a lead: mail to
 * anyone who is not a saved lead is left alone. Mail OutReign sent itself is
 * already logged by thread, so it is skipped. A message is left for a later
 * pass until it is ten minutes old, so OutReign's own send writes its row first.
 *
 * Gmail lists newest first. The cursor moves only through a window that was
 * listed in full, oldest first, and stops before a message whose fetch failed
 * so a later one cannot carry it past mail that was never read.
 */
import { judgeSentMessage, recipientEmails } from "./sent-mail-capture-rules.ts";
import {
  CAPTURE_LIST_MAX_IDS,
  CAPTURE_LIST_MAX_PAGES,
  CAPTURE_LIST_PAGE_SIZE,
  CAPTURE_MAX_MESSAGES_PER_PASS,
  CAPTURE_SETTLE_MS,
  CAPTURED_SENT_BY,
  type CaptureCursorStep,
  cursorAfterSteps,
  firstLeadIdByEmail,
  ilikeExactOr,
  isUniqueViolation,
  planSentBatch,
  sentSearchQuery,
  shouldDeferToNextPass,
} from "./sent-mail-capture-plan.ts";

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
/** First pass on a mailbox looks back this far. */
const FIRST_LOOKBACK_MS = 14 * 24 * 60 * 60 * 1000;

export type CaptureMailbox = { id: string; token: string | null; email: string };

type Header = { name: string; value: string };
const header = (headers: Header[] | undefined, name: string) =>
  headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";

function decodeBase64Url(data: string): string {
  try {
    const b64 = data.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return "";
  }
}

function plainBody(payload: any): string {
  if (!payload) return "";
  if (payload.mimeType === "text/plain" && payload.body?.data) return decodeBase64Url(payload.body.data);
  for (const part of payload.parts ?? []) {
    const text = plainBody(part);
    if (text) return text;
  }
  return "";
}

/** Drop the quoted earlier message Gmail keeps under a follow-up. */
function stripQuoted(text: string): string {
  const cut = text.search(/\n\s*On .{3,200}wrote:\s*\n/);
  return (cut >= 0 ? text.slice(0, cut) : text).trim();
}

async function gmailGet(path: string, token: string): Promise<any | null> {
  const res = await fetch(`${GMAIL}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    if (res.status !== 404) console.warn(`[capture-sent-mail] Gmail ${res.status} on ${path.split("?")[0]}`);
    return null;
  }
  return await res.json();
}

/**
 * Newest first, as Gmail returns them. Null when the list itself failed, so
 * the cursor is not moved on a guess about what the missing pages held.
 */
async function listSentIds(
  token: string,
  afterMs: number,
  beforeMs: number,
): Promise<{ idsNewestFirst: string[]; truncated: boolean } | null> {
  const q = sentSearchQuery(afterMs, beforeMs);
  if (!q) return { idsNewestFirst: [], truncated: false };
  const ids: string[] = [];
  let pageToken = "";
  for (let page = 0; page < CAPTURE_LIST_MAX_PAGES; page++) {
    const list = await gmailGet(
      `/messages?q=${encodeURIComponent(q)}&maxResults=${CAPTURE_LIST_PAGE_SIZE}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`,
      token,
    );
    if (!list) return null;
    for (const m of list.messages ?? []) {
      if (ids.length >= CAPTURE_LIST_MAX_IDS) return { idsNewestFirst: ids, truncated: true };
      if (m?.id) ids.push(String(m.id));
    }
    if (!list.nextPageToken) return { idsNewestFirst: ids, truncated: false };
    pageToken = String(list.nextPageToken);
  }
  return { idsNewestFirst: ids, truncated: true };
}

export type CaptureResult = { logged: number; skipped: number; errors: string[] };

export async function captureSentMail(
  admin: any,
  userId: string,
  mailboxes: CaptureMailbox[],
): Promise<CaptureResult> {
  const result: CaptureResult = { logged: 0, skipped: 0, errors: [] };
  const live = mailboxes.filter((m) => m.token);
  if (live.length === 0) return result;

  const ownAddresses = new Set(mailboxes.map((m) => m.email.toLowerCase()).filter(Boolean));
  const { data: accounts } = await admin.from("sending_accounts").select("id, integration_id, email").eq("user_id", userId);
  for (const a of accounts ?? []) if (a.email) ownAddresses.add(String(a.email).toLowerCase());
  const accountByIntegration = new Map<string, string>();
  for (const a of accounts ?? []) if (a.integration_id) accountByIntegration.set(a.integration_id, a.id);

  const { data: cursors } = await admin
    .from("sent_mail_capture_cursors")
    .select("integration_id, last_internal_date")
    .in("integration_id", live.map((m) => m.id));
  const cursorOf = new Map<string, number>(
    (cursors ?? []).map((c: any) => [c.integration_id, Number(c.last_internal_date)]),
  );

  for (const mailbox of live) {
    try {
      const since = cursorOf.get(mailbox.id) ?? Date.now() - FIRST_LOOKBACK_MS;
      const now = Date.now();
      const settleBefore = now - CAPTURE_SETTLE_MS;
      const plan = await planSentBatch(
        (afterMs, beforeMs) => listSentIds(mailbox.token as string, afterMs, beforeMs),
        { cursorMs: since, nowMs: now, settleMs: CAPTURE_SETTLE_MS },
      );
      if (plan.action === "stop") {
        if (plan.reason === "list_failed") {
          result.errors.push(`${mailbox.email || mailbox.id}: could not list sent mail`);
        } else if (plan.reason === "too_dense") {
          result.errors.push(`${mailbox.email || mailbox.id}: sent folder too dense to read a safe window`);
        }
        if (plan.cursorMs > since) await saveCursor(admin, mailbox.id, userId, plan.cursorMs, result);
        continue;
      }

      const steps: CaptureCursorStep[] = [];
      let handled = 0;
      let lastHandledMs = plan.cursorMs;
      let stoppedEarly = false;
      const seenThreads = new Set<string>();

      const resolved = (internalDate: number) => {
        steps.push({ kind: "done", internalDate });
        lastHandledMs = internalDate;
        handled += 1;
      };

      for (const id of plan.idsOldestFirst) {
        const msg = await gmailGet(
          `/messages/${id}?format=metadata&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject`,
          mailbox.token as string,
        );
        // A miss must not be stepped over. Later messages would move the
        // cursor past it, and the next pass would never ask for it again.
        if (!msg) {
          steps.push({ kind: "retry" });
          stoppedEarly = true;
          break;
        }
        const internalDate = Number(msg.internalDate ?? 0);
        if (!internalDate) {
          steps.push({ kind: "retry" });
          stoppedEarly = true;
          break;
        }
        if (internalDate > settleBefore) {
          steps.push({ kind: "fresh" });
          stoppedEarly = true;
          break;
        }
        if (shouldDeferToNextPass({
          handled,
          maxPerPass: CAPTURE_MAX_MESSAGES_PER_PASS,
          lastHandledMs,
          nextMs: internalDate,
        })) {
          steps.push({ kind: "defer", internalDate });
          stoppedEarly = true;
          break;
        }
        if (!(msg.labelIds ?? []).includes("SENT")) {
          resolved(internalDate);
          continue;
        }

        const threadId: string = msg.threadId;
        if (seenThreads.has(threadId)) {
          resolved(internalDate);
          continue;
        }
        seenThreads.add(threadId);

        // OutReign already logged this thread (sent_by is null or its own
        // value). Capture rows are not a reason to skip: a racing pass may
        // have written one saved lead and not the other, and the unique index
        // ignores the one that is already there.
        const { data: existing } = await admin
          .from("sent_emails")
          .select("id")
          .eq("user_id", userId)
          .eq("gmail_thread_id", threadId)
          .or(`sent_by.is.null,sent_by.neq.${CAPTURED_SENT_BY}`)
          .limit(1);
        if ((existing ?? []).length > 0) {
          result.skipped++;
          resolved(internalDate);
          continue;
        }
        const { data: warm } = await admin
          .from("warmup_messages")
          .select("id")
          .eq("gmail_thread_id", threadId)
          .limit(1);
        if ((warm ?? []).length > 0) {
          result.skipped++;
          resolved(internalDate);
          continue;
        }

        // Log the first message the user sent in this thread: that is the
        // outreach a reply would answer, even when this pass met a follow-up.
        // A failed thread read must not fall back to the message in hand. That
        // message is from Sent, so it always carries the SENT label, and the
        // cursor would then move past a thread we never actually read.
        const thread = await gmailGet(
          `/threads/${threadId}?format=metadata&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject`,
          mailbox.token as string,
        );
        const first = thread
          ? (thread.messages ?? []).find((m: any) => (m.labelIds ?? []).includes("SENT"))
          : undefined;
        if (!first) {
          steps.push({ kind: "retry" });
          stoppedEarly = true;
          break;
        }
        const to = header(first.payload?.headers, "To");
        const cc = header(first.payload?.headers, "Cc");
        const subject = header(first.payload?.headers, "Subject") || "(no subject)";

        // Only recipients who are already this user's saved leads count.
        const recipients = recipientEmails(to, cc).filter((e) => !ownAddresses.has(e));
        const leadRows: { id: string; contact_email: string | null }[] = [];
        if (recipients.length > 0) {
          const { data } = await admin
            .from("leads")
            .select("id, contact_email, created_at")
            .eq("user_id", userId)
            .or(ilikeExactOr("contact_email", recipients))
            .order("created_at", { ascending: true });
          for (const row of data ?? []) leadRows.push(row);
        }
        const savedLeadEmails = new Set(
          leadRows.map((row) => String(row.contact_email ?? "").toLowerCase()).filter(Boolean),
        );
        const verdict = judgeSentMessage({ to, cc, subject }, savedLeadEmails, ownAddresses);
        if (!verdict.log) {
          result.skipped++;
          resolved(internalDate);
          continue;
        }

        const full = await gmailGet(`/messages/${first.id}?format=full`, mailbox.token as string);
        const bodyText = stripQuoted(plainBody(full?.payload)).slice(0, 20_000);
        const sentAt = new Date(Number(first.internalDate ?? internalDate)).toISOString();

        for (const email of verdict.leadEmails) {
          const leadId = firstLeadIdByEmail(leadRows, email);
          if (!leadId) continue;
          const { error: sentErr } = await admin.from("sent_emails").insert({
            user_id: userId,
            lead_id: leadId,
            to_email: email,
            subject,
            body_text: bodyText || null,
            gmail_message_id: first.id,
            gmail_thread_id: threadId,
            sending_account_id: accountByIntegration.get(mailbox.id) ?? null,
            sent_by: CAPTURED_SENT_BY,
            status: "sent",
            sent_at: sentAt,
            ai_generated: false,
            agent_thread_status: "active",
          });
          if (sentErr) {
            if (isUniqueViolation(sentErr)) result.skipped++;
            else result.errors.push(`sent ${email}: ${sentErr.message}`);
            continue;
          }
          result.logged++;
          // The sent_emails trigger moves the lead's stage; keep its last
          // contact current too.
          await admin
            .from("leads")
            .update({ last_contacted_at: sentAt })
            .eq("id", leadId)
            .or(`last_contacted_at.is.null,last_contacted_at.lt."${sentAt}"`);
        }
        resolved(internalDate);
      }

      const cursor = cursorAfterSteps(plan.cursorMs, steps, {
        processedAllListed: !stoppedEarly,
        windowBeforeMs: plan.windowBeforeMs,
      });
      if (cursor > since) await saveCursor(admin, mailbox.id, userId, cursor, result);
    } catch (e) {
      result.errors.push(`${mailbox.email || mailbox.id}: ${(e as Error).message}`);
    }
  }
  return result;
}

async function saveCursor(
  admin: any,
  integrationId: string,
  userId: string,
  cursor: number,
  result: CaptureResult,
): Promise<void> {
  const { error: curErr } = await admin.from("sent_mail_capture_cursors").upsert({
    integration_id: integrationId,
    user_id: userId,
    last_internal_date: cursor,
    updated_at: new Date().toISOString(),
  });
  if (curErr) result.errors.push(`cursor ${integrationId}: ${curErr.message}`);
}

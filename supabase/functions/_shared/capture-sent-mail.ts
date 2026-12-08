/**
 * Logs outreach the user sent from Gmail outside OutReign (by hand, from
 * Claude, from another AI tool) as leads and sent emails, so inbox-sync then
 * watches those threads for replies like any other. Runs inside inbox-sync,
 * which already holds a fresh token for each connected mailbox.
 *
 * Per mailbox it reads the Sent folder since a stored cursor, keeps messages
 * the rules in sent-mail-capture-rules.ts call outreach, and logs one
 * sent_emails row per thread. Mail OutReign sent itself is already logged by
 * thread, so it is skipped. A message is left for a later pass until it is
 * ten minutes old, so OutReign's own send has time to write its row first.
 */
import {
  type CaptureContext,
  companyFromDomain,
  contactNameFor,
  domainOf,
  FREE_MAIL_DOMAINS,
  judgeSentMessage,
} from "./sent-mail-capture-rules.ts";

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
/** First pass on a mailbox looks back this far. */
const FIRST_LOOKBACK_MS = 14 * 24 * 60 * 60 * 1000;
/** Leave the newest mail for the next pass so OutReign's own rows land first. */
const SETTLE_MS = 10 * 60 * 1000;
/** Sent messages read per mailbox per pass. The rest wait for the next pass. */
const MAX_MESSAGES_PER_PASS = 60;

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
  const ownDomains = new Set(
    [...ownAddresses].map(domainOf).filter((d) => d && !FREE_MAIL_DOMAINS.has(d)),
  );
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
      const settleBefore = Date.now() - SETTLE_MS;
      const q = encodeURIComponent(`in:sent after:${Math.floor(since / 1000)}`);

      // Gmail lists newest first. Collect ids, then work oldest first so the
      // cursor only moves past mail that was actually looked at.
      const ids: string[] = [];
      let pageToken = "";
      for (let page = 0; page < 5 && ids.length < 500; page++) {
        const list = await gmailGet(
          `/messages?q=${q}&maxResults=100${pageToken ? `&pageToken=${pageToken}` : ""}`,
          mailbox.token as string,
        );
        if (!list) break;
        for (const m of list.messages ?? []) ids.push(m.id);
        if (!list.nextPageToken) break;
        pageToken = list.nextPageToken;
      }
      ids.reverse();

      let cursor = since;
      let read = 0;
      const seenThreads = new Set<string>();

      for (const id of ids) {
        if (read >= MAX_MESSAGES_PER_PASS) break;
        read++;
        const msg = await gmailGet(
          `/messages/${id}?format=metadata&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject`,
          mailbox.token as string,
        );
        if (!msg) continue;
        const internalDate = Number(msg.internalDate ?? 0);
        if (internalDate > settleBefore) break; // too fresh: next pass
        cursor = Math.max(cursor, internalDate);
        if (!(msg.labelIds ?? []).includes("SENT")) continue;

        const threadId: string = msg.threadId;
        if (seenThreads.has(threadId)) continue;
        seenThreads.add(threadId);

        // Already logged (OutReign sent it, or an earlier pass took it)?
        const { data: existing } = await admin
          .from("sent_emails")
          .select("id")
          .eq("user_id", userId)
          .eq("gmail_thread_id", threadId)
          .limit(1);
        if ((existing ?? []).length > 0) {
          result.skipped++;
          continue;
        }
        const { data: warm } = await admin
          .from("warmup_messages")
          .select("id")
          .eq("gmail_thread_id", threadId)
          .limit(1);
        if ((warm ?? []).length > 0) {
          result.skipped++;
          continue;
        }

        // Who started the thread decides whether this is outreach. The first
        // message is the one to log, even when this pass met a follow-up.
        const thread = await gmailGet(
          `/threads/${threadId}?format=metadata&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject`,
          mailbox.token as string,
        );
        const first = thread?.messages?.[0] ?? msg;
        const startedByUser = (first.labelIds ?? []).includes("SENT");
        const to = header(first.payload?.headers, "To");
        const cc = header(first.payload?.headers, "Cc");
        const subject = header(first.payload?.headers, "Subject") || "(no subject)";

        const candidates = [
          ...new Set(
            [to, cc]
              .join(",")
              .toLowerCase()
              .match(/[^\s<>,;"']+@[^\s<>,;"']+/g) ?? [],
          ),
        ];
        let warmupAddresses = new Set<string>();
        if (candidates.length) {
          const { data: warmAccts } = await admin.from("sending_accounts").select("email").in("email", candidates);
          warmupAddresses = new Set((warmAccts ?? []).map((w: any) => String(w.email).toLowerCase()));
        }
        const ctx: CaptureContext = { ownAddresses, ownDomains, warmupAddresses };
        const verdict = judgeSentMessage({ to, cc, subject, startedByUser }, ctx);
        if (!verdict.log) {
          result.skipped++;
          continue;
        }

        const full = await gmailGet(`/messages/${first.id}?format=full`, mailbox.token as string);
        const bodyText = stripQuoted(plainBody(full?.payload)).slice(0, 20_000);
        const sentAt = new Date(Number(first.internalDate ?? internalDate)).toISOString();

        // One row per prospect on the thread (normally one).
        for (const prospect of verdict.prospects) {
          const domain = domainOf(prospect.email);
          const { data: leadRows } = await admin
            .from("leads")
            .select("id, pipeline_stage")
            .eq("user_id", userId)
            .ilike("contact_email", prospect.email)
            .order("created_at", { ascending: true })
            .limit(1);
          let leadId: string | null = leadRows?.[0]?.id ?? null;

          if (!leadId) {
            const { data: inserted, error: leadErr } = await admin
              .from("leads")
              .insert({
                user_id: userId,
                contact_email: prospect.email,
                contact_name: contactNameFor(prospect),
                company_name: companyFromDomain(domain),
                company_website: `https://${domain}`,
                source: "Sent from Gmail (auto-logged)",
                pipeline_stage: "contacted",
                engagement_state: "contacted",
                last_contacted_at: sentAt,
                notes: `Logged automatically from ${mailbox.email}'s Sent folder.`,
              })
              .select("id")
              .single();
            if (leadErr) {
              result.errors.push(`lead ${prospect.email}: ${leadErr.message}`);
              continue;
            }
            leadId = inserted.id;
          } else {
            await admin.from("leads").update({ last_contacted_at: sentAt }).eq("id", leadId);
          }

          const { error: sentErr } = await admin.from("sent_emails").insert({
            user_id: userId,
            lead_id: leadId,
            to_email: prospect.email,
            subject,
            body_text: bodyText || null,
            gmail_message_id: first.id,
            gmail_thread_id: threadId,
            sending_account_id: accountByIntegration.get(mailbox.id) ?? null,
            sent_by: "gmail_auto_capture",
            status: "sent",
            sent_at: sentAt,
            ai_generated: false,
            agent_thread_status: "active",
          });
          if (sentErr) result.errors.push(`sent ${prospect.email}: ${sentErr.message}`);
          else result.logged++;
        }
      }

      if (cursor > since) {
        const { error: curErr } = await admin.from("sent_mail_capture_cursors").upsert({
          integration_id: mailbox.id,
          user_id: userId,
          last_internal_date: cursor,
          updated_at: new Date().toISOString(),
        });
        if (curErr) result.errors.push(`cursor ${mailbox.id}: ${curErr.message}`);
      }
    } catch (e) {
      result.errors.push(`${mailbox.email || mailbox.id}: ${(e as Error).message}`);
    }
  }
  return result;
}

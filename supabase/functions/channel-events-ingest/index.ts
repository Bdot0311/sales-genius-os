// channel-events-ingest: everything the Channel Gateway reports
// (MULTICHANNEL_SPEC.md §1.5, §2.5, §3.3).
//
// Signed with HMAC-SHA256 over `${timestamp}.${body}`; a signature older than
// five minutes is refused. Accepts one event or { events: [...] }.
//
//   message         inbound or outbound (echo of a send made on the phone).
//                   Every message is linked to a lead (resolved or created),
//                   stored once per (connection, external id). An inbound
//                   message stops the lead's sequences on every channel right
//                   away; the agent event the table trigger raises then
//                   classifies it and re-applies the real triage.
//   action_result   a send from the outbox finished or failed.
//   session_status  QR, verification, active, restricted, logged out...
//   read_receipt    the lead read a message.
//
// Nothing here sends anything.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@^2.76.1";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifyGatewaySignature } from "../_shared/channel-gateway.ts";
import { htmlToPlainText } from "../_shared/plain-text.ts";
import {
  ACCEPTED_DM_DELAY_MINUTES,
  applySessionStatus,
  channelReplyTriage,
  CHANNEL_REPLIED_FROM,
  CONNECTION_STATUSES,
  gatewayStatusFromDetail,
  parseIngestEvent,
  planActionResult,
  sentMessageExternalId,
  statusSentence,
  type ConnectionStatus,
  type IngestEvent,
} from "../_shared/channel-steps.ts";
import { resolveLeadForSender } from "../_shared/channel-identity.ts";
import { notifyChannelAccountProblem, notifyChannelReply } from "../_shared/notify-events.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// deno-lint-ignore no-explicit-any
type Admin = any;
type Connection = {
  id: string;
  user_id: string;
  channel: "whatsapp" | "linkedin";
  status: string;
  status_detail: string | null;
  display_name: string | null;
  created_at: string;
};

const MAX_EVENTS = 100;

async function loadConnection(admin: Admin, id: string, cache: Map<string, Connection | null>) {
  if (cache.has(id)) return cache.get(id)!;
  const { data } = await admin.from("channel_connections")
    .select("id, user_id, channel, status, status_detail, display_name, created_at").eq("id", id).maybeSingle();
  cache.set(id, (data as Connection | null) ?? null);
  return cache.get(id)!;
}

async function handleMessage(admin: Admin, conn: Connection, e: Extract<IngestEvent, { type: "message" }>) {
  const inbound = e.direction === "inbound";
  // Seen before (a gateway restart re-reads the inbox): nothing to do, and the
  // reply must not stop sequences a second time.
  const { data: seen } = await admin.from("channel_messages").select("id")
    .eq("connection_id", conn.id).eq("external_message_id", e.external_message_id).maybeSingle();
  if (seen) return { duplicate: true };
  // Chat history from before the account was connected is stored for leads
  // we already have, but it never makes new leads, stops sequences or alerts.
  const fromHistory = Date.parse(e.occurred_at) < Date.parse(conn.created_at);
  const resolved = await resolveLeadForSender(admin, conn.user_id, conn.channel, e.sender, {
    actionId: e.action_id,
    inboundMessage: inbound && e.message_kind === "message",
    // Only someone who wrote in, or a send from the outbox, becomes a lead. A
    // message the owner typed on their phone to a friend is not stored.
    createIfMissing: (inbound && !fromHistory) || Boolean(e.action_id),
  });
  if (!resolved) return { ignored: "not a lead" };

  const isReply = inbound && e.message_kind === "message" && !fromHistory;
  // Classify the plain text the row stores, so a tag in the gateway body
  // cannot hide or invent an opt-out.
  const plainBody = e.body_text == null ? "" : htmlToPlainText(e.body_text);
  const triage = isReply ? channelReplyTriage(plainBody) : null;
  if (triage) {
    // Stop every channel before anything is stored, so a failure here is
    // retried with the event instead of leaving a stored reply that never
    // stopped anything. Idempotent: a retry finds nothing left to stop.
    // "Try me in March" holds until then, an auto-reply moves nothing,
    // anything else stops the lead's sequences for good.
    const { error: stopError } = await admin.rpc("apply_reply_to_sequence", {
      p_user_id: conn.user_id,
      p_lead_id: resolved.lead_id,
      p_triage: triage.triage,
      p_check_back_at: triage.checkBackAt,
    });
    if (stopError) throw new Error(`apply_reply_to_sequence: ${stopError.message}`);
  }

  const row = {
    user_id: conn.user_id,
    lead_id: resolved.lead_id,
    connection_id: conn.id,
    identity_id: resolved.identity_id,
    channel: conn.channel,
    direction: e.direction,
    kind: e.message_kind,
    external_thread_id: e.external_thread_id,
    external_message_id: e.external_message_id,
    body_text: e.body_text == null ? null : htmlToPlainText(e.body_text),
    attachments: e.attachments,
    action_id: e.action_id,
    classification: triage?.label ?? null,
    // The user's own messages are never unread.
    read: !inbound,
    occurred_at: e.occurred_at,
  };
  const { data: inserted, error } = await admin.from("channel_messages")
    .upsert(row, { onConflict: "connection_id,external_message_id", ignoreDuplicates: true })
    .select("id");
  if (error) throw new Error(`channel_messages: ${error.message}`);
  const isNew = Array.isArray(inserted) && inserted.length > 0;
  if (!isNew) return { lead_id: resolved.lead_id, duplicate: true };

  if (e.message_kind === "connection_accepted") {
    await admin.from("lead_channel_identities").update({ connection_degree: 1 }).eq("id", resolved.identity_id);
    const advanced = await bringForwardLinkedinDm(admin, conn.user_id, resolved.lead_id);
    return { lead_id: resolved.lead_id, accepted: true, dm_brought_forward: advanced };
  }

  if (triage && triage.triage !== "ooo") {
    await admin.from("leads")
      .update({ pipeline_stage: "replied" })
      .eq("id", resolved.lead_id)
      .eq("user_id", conn.user_id)
      .in("pipeline_stage", [...CHANNEL_REPLIED_FROM]);
    const { data: lead } = await admin.from("leads").select("contact_name").eq("id", resolved.lead_id).maybeSingle();
    await notifyChannelReply(conn.user_id, {
      channel: conn.channel,
      name: lead?.contact_name ?? e.sender.display_name,
      preview: plainBody || null,
    });
  }
  return { lead_id: resolved.lead_id, created_lead: resolved.method === "auto_created" };
}

async function writeSentMessage(
  admin: Admin,
  conn: Connection,
  action: { id: string; user_id: string; lead_id: string; kind: string; text: string | null },
  e: Extract<IngestEvent, { type: "action_result" }>,
) {
  const { data: identity } = await admin.from("lead_channel_identities")
    .select("id").eq("user_id", action.user_id).eq("lead_id", action.lead_id).eq("channel", conn.channel)
    .limit(1).maybeSingle();
  const { error } = await admin.from("channel_messages").upsert({
    user_id: action.user_id,
    lead_id: action.lead_id,
    connection_id: conn.id,
    identity_id: identity?.id ?? null,
    channel: conn.channel,
    direction: "outbound",
    kind: action.kind === "linkedin_connect" ? "connection_request" : "message",
    external_thread_id: e.external_thread_id,
    external_message_id: sentMessageExternalId(action.id, e.external_message_id),
    body_text: action.text == null ? null : htmlToPlainText(action.text),
    action_id: action.id,
    read: true,
    occurred_at: e.occurred_at,
  }, { onConflict: "connection_id,external_message_id", ignoreDuplicates: true });
  // A failure here must fail the event. Returning success used to leave the
  // action `sent` with no conversation row, and the retry took the duplicate
  // path and never wrote it.
  if (error) throw new Error(`channel_messages: ${error.message}`);
  // A fromMe echo can store this id first, with no action_id. ignoreDuplicates
  // will not fill that in, so attach the action when the row is still unlinked.
  // A row this upsert just inserted already has the action, and the match is empty.
  if (e.external_message_id) {
    const { error: linkError } = await admin.from("channel_messages")
      .update({ action_id: action.id })
      .eq("connection_id", conn.id)
      .eq("external_message_id", e.external_message_id)
      .is("action_id", null);
    if (linkError) throw new Error(`channel_messages action link: ${linkError.message}`);
  }
}

async function handleActionResult(admin: Admin, conn: Connection, e: Extract<IngestEvent, { type: "action_result" }>) {
  const { data: action } = await admin.from("channel_actions")
    .select("id, user_id, lead_id, kind, body_text, status, connection_id")
    .eq("id", e.action_id).eq("connection_id", conn.id).maybeSingle();
  if (!action) return { ignored: "unknown action" };

  const plan = planActionResult(action.status, e.ok, action.kind);
  // Already sent: still write the message. ignoreDuplicates makes a second
  // write a no-op when the first one landed, and an insert when it did not.
  if (plan.kind === "repair_sent_message") {
    await writeSentMessage(admin, conn, { ...action, text: action.body_text }, e);
    return { duplicate: true, repaired: true };
  }
  if (plan.kind === "duplicate_terminal") return { duplicate: true };

  const now = new Date().toISOString();
  if (plan.kind === "fail") {
    const { error } = await admin.from("channel_actions")
      .update({ status: "failed", completed_at: now, error_message: e.error ?? "The send failed" })
      .eq("id", action.id).in("status", ["claimed", "sending"]);
    if (error) throw new Error(`channel_actions: ${error.message}`);
    return { failed: true };
  }

  if (plan.writeMessage) await writeSentMessage(admin, conn, { ...action, text: action.body_text }, e);
  const { data: updated, error: updateError } = await admin.from("channel_actions")
    .update({ status: "sent", completed_at: e.occurred_at, external_message_id: e.external_message_id, error_message: null })
    .eq("id", action.id).in("status", ["claimed", "sending"]).select("id");
  if (updateError) throw new Error(`channel_actions: ${updateError.message}`);
  if (!updated?.length) return { duplicate: true };
  const { error: countError } = await admin.rpc("channel_record_action", { p_connection_id: conn.id, p_kind: action.kind });
  if (countError) console.error("[channel-events-ingest] counter failed:", countError.message);

  await admin.from("leads")
    .update({ last_contacted_at: e.occurred_at })
    .eq("id", action.lead_id).eq("user_id", action.user_id);
  return { sent: true };
}

function knownStatus(status: string): ConnectionStatus {
  return CONNECTION_STATUSES.find((item) => item === status) ?? "error";
}

function sessionPatch(conn: Connection, incoming: ConnectionStatus, detail: string | null) {
  return applySessionStatus({
    current: knownStatus(conn.status),
    incoming,
    detail,
    channel: conn.channel,
    recordedGateway: gatewayStatusFromDetail(conn.status_detail),
  });
}

async function handleSessionStatus(admin: Admin, conn: Connection, e: Extract<IngestEvent, { type: "session_status" }>) {
  const decision = sessionPatch(conn, e.status, e.detail);
  // Disconnected is the owner's choice. A paused account stays paused for
  // every gateway status, including active; the gateway state is recorded
  // beside the pause so Resume can see a logout.
  if (decision.ignore) return { ignored: `connection is ${conn.status}` };

  const patch: Record<string, unknown> = {
    status: decision.status,
    status_detail: decision.status_detail,
    last_heartbeat_at: new Date().toISOString(),
  };
  if (decision.qr === "set") {
    patch.qr_payload = e.qr_payload;
    patch.qr_expires_at = new Date(Date.now() + 60_000).toISOString();
  } else {
    patch.qr_payload = null;
    patch.qr_expires_at = null;
  }
  if (decision.verification === "set") {
    patch.verification_kind = e.verification_kind;
    patch.verification_expires_at = new Date(Date.now() + 10 * 60_000).toISOString();
  } else {
    patch.verification_kind = null;
    patch.verification_expires_at = null;
  }
  if (e.external_account_id) patch.external_account_id = e.external_account_id;
  if (e.display_name) patch.display_name = e.display_name;
  const { error } = await admin.from("channel_connections").update(patch).eq("id", conn.id);
  if (error) {
    // Same account connected twice in one workspace. This must not lift an
    // owner pause: status `error` would accept a later `active` event.
    if (/channel_connections_account_key/.test(error.message)) {
      const duplicate = sessionPatch(conn, "error", "This account is already connected in this workspace");
      await admin.from("channel_connections")
        .update({
          status: duplicate.status,
          status_detail: duplicate.status_detail,
          qr_payload: null,
          qr_expires_at: null,
        })
        .eq("id", conn.id);
      if (duplicate.alert && duplicate.alertStatus) {
        await notifyChannelAccountProblem(conn.user_id, {
          connectionId: conn.id,
          title: statusSentence(conn.channel, duplicate.alertStatus),
          detail: conn.display_name ? `Account: ${conn.display_name}` : "Open Settings to reconnect it.",
        });
      }
      return { duplicate_account: true };
    }
    throw new Error(`channel_connections: ${error.message}`);
  }
  if (decision.alert && decision.alertStatus) {
    const who = conn.display_name ? `Account: ${conn.display_name}` : "Open Settings to reconnect it.";
    await notifyChannelAccountProblem(conn.user_id, {
      connectionId: conn.id,
      title: statusSentence(conn.channel, decision.alertStatus),
      detail: conn.status === "paused" ? `${who} It stays paused until you resume it.` : who,
    });
  }
  return { status: decision.status };
}

serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const body = await req.text();
  const check = await verifyGatewaySignature(
    Deno.env.get("CHANNEL_GATEWAY_SECRET") ?? "",
    body,
    req.headers.get(TIMESTAMP_HEADER),
    req.headers.get(SIGNATURE_HEADER),
  );
  if (!check.ok) return json({ error: check.reason }, 401);

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return json({ error: "Body is not JSON" }, 400);
  }
  const rawEvents = Array.isArray((payload as { events?: unknown })?.events)
    ? (payload as { events: unknown[] }).events
    : [payload];
  if (rawEvents.length > MAX_EVENTS) return json({ error: `At most ${MAX_EVENTS} events per call` }, 413);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const cache = new Map<string, Connection | null>();
  const results: Record<string, unknown>[] = [];
  let failed = 0;
  for (const raw of rawEvents) {
    const parsed = parseIngestEvent(raw);
    if ("error" in parsed) {
      results.push({ ok: false, error: parsed.error });
      continue;
    }
    const e = parsed.event;
    try {
      const conn = await loadConnection(admin, e.connection_id, cache);
      if (!conn) {
        results.push({ ok: false, error: "Unknown connection" });
        continue;
      }
      let r: Record<string, unknown>;
      if (e.type === "message") r = await handleMessage(admin, conn, e);
      else if (e.type === "action_result") r = await handleActionResult(admin, conn, e);
      else if (e.type === "session_status") {
        r = await handleSessionStatus(admin, conn, e);
        cache.delete(conn.id);
      } else {
        await admin.from("channel_messages")
          .update({ read_by_lead_at: e.occurred_at })
          .eq("connection_id", conn.id).eq("external_message_id", e.external_message_id).is("read_by_lead_at", null);
        r = { read: true };
      }
      results.push({ ok: true, ...r });
    } catch (err) {
      failed++;
      // A retry is safe: every write above is idempotent on its external id.
      console.error("[channel-events-ingest]", e.type, err instanceof Error ? err.message : err);
      results.push({ ok: false, error: "Could not store the event", retry: true });
    }
  }
  // 500 asks the gateway to retry the whole batch; duplicates are ignored.
  return json({ results }, failed ? 500 : 200);
});

/**
 * The invite was accepted: a sequence whose next step is a LinkedIn DM was
 * waiting on exactly this (linkedinDmGate), so bring that step forward to a
 * few minutes from now instead of the next twelve-hour recheck. Only steps
 * that were due later move; one already due runs on the next tick anyway.
 * A failure here is logged and does not fail the ingest: the recheck still
 * sends the DM, just later.
 */
async function bringForwardLinkedinDm(admin: Admin, userId: string, leadId: string): Promise<number> {
  try {
    const { data: enrollments, error } = await admin.from("sequence_enrollments")
      .select("id, sequence_id, current_step, next_action_at")
      .eq("user_id", userId).eq("lead_id", leadId).eq("status", "active");
    if (error || !enrollments?.length) return 0;
    const soon = new Date(Date.now() + ACCEPTED_DM_DELAY_MINUTES * 60_000).toISOString();
    let moved = 0;
    for (const en of enrollments as { id: string; sequence_id: string; current_step: number; next_action_at: string | null }[]) {
      if (en.next_action_at && en.next_action_at <= soon) continue;
      const { data: step } = await admin.from("sequence_steps").select("channel")
        .eq("sequence_id", en.sequence_id).eq("step_number", Number(en.current_step) + 1).eq("is_active", true).maybeSingle();
      if (step?.channel !== "linkedin_dm") continue;
      const { error: updErr } = await admin.from("sequence_enrollments").update({ next_action_at: soon })
        .eq("id", en.id).eq("user_id", userId).eq("current_step", en.current_step);
      if (!updErr) moved++;
    }
    return moved;
  } catch (err) {
    console.error("[channel-events-ingest] bring forward DM:", err instanceof Error ? err.message : "unknown");
    return 0;
  }
}

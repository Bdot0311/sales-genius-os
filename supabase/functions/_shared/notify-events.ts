import { notifyUserPush } from "./notify-push.ts";

/**
 * The events worth a buzz in someone's pocket.
 *
 * Exactly one thing in the product sent a notification: the agent finishing a
 * run. A prospect replying, a meeting landing in the calendar, a sending
 * domain going bad — all silent, which is the wrong way round. The run summary
 * is the one a salesperson can read later; the reply is the one that decays if
 * they read it later.
 *
 * Kept in one module so the vocabulary stays consistent rather than accreting
 * as ad-hoc calls at each site. Three things every event here gets right:
 *
 *  - **A tag.** Web Push replaces a notification carrying the same tag, so a
 *    second deliverability alert updates the first rather than stacking a
 *    second row on the lock screen. Replies are the exception and say why.
 *  - **A deep link**, to the screen that lets them act, not the dashboard.
 *  - **A subject, not a category.** "Nate at Quilt replied" is worth unlocking
 *    a phone for. "You have a new reply" is not.
 *
 * Every one is fire-and-forget: notifyUserPush never throws, and none of these
 * is allowed to break the work that triggered it.
 */

/** Trim a name for a lock screen, which shows very little of it. */
const short = (value: string | null | undefined, max = 40): string => {
  const clean = (value ?? "").trim().replace(/\s+/g, " ");
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

/**
 * A prospect replied.
 *
 * The most valuable notification the product can send, and the one most
 * damaged by delay. Batched on purpose: a sync that finds six replies sends
 * one notification, because six buzzes in a second is how someone learns to
 * turn notifications off.
 *
 * Auto-replies are filtered by the caller — an out-of-office is not a reply,
 * and being woken for one is exactly the noise that costs trust in the rest.
 */
export async function notifyRepliesReceived(
  userId: string,
  replies: { fromEmail: string; company?: string | null; subject?: string | null }[],
): Promise<number> {
  if (!replies.length) return 0;

  const [first] = replies;
  const who = short(first.company) || short(first.fromEmail);
  const title =
    replies.length === 1 ? `${who} replied` : `${replies.length} new replies`;
  const body =
    replies.length === 1
      ? short(first.subject, 90) || "Open the inbox to read it."
      : `${who} and ${replies.length - 1} other${replies.length === 2 ? "" : "s"}.`;

  return notifyUserPush(userId, {
    title,
    body,
    url: "/dashboard/inbox",
    urgent: true,
    // No tag. A reply is the one event where the second one must not quietly
    // replace the first — they are different people waiting on an answer.
  });
}

/**
 * How old a reply may be and still buzz a phone. A sweep can find a reply
 * long after it arrived: the first sync of a newly connected mailbox, a
 * mailbox that was disconnected for a day, Gmail throttling a thread until
 * the next pass. Those replies still reach the inbox. They do not reach the
 * lock screen as if they had just come in, which is what made notifications
 * look like they fired at random.
 */
export const REPLY_PUSH_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Keep only the replies this call is the first to announce.
 *
 * Several things sweep the same mailbox: the five-minute clock, an agent run,
 * the Inbox page's own sync. Each reads what is already stored when it starts
 * and stores what it found when it ends, so two sweeps that overlap both see
 * a reply as new and both announce it. A row per Gmail message, inserted with
 * ON CONFLICT DO NOTHING, lets exactly one of them win.
 *
 * If the claim table cannot be written (not migrated yet), every reply goes
 * through as before: a duplicate is better than a reply nobody hears about.
 */
export async function claimReplyNotifications<
  T extends { gmailMessageId: string; receivedAt?: string | null },
>(admin: any, userId: string, replies: T[], now = Date.now()): Promise<T[]> {
  const recent = replies.filter((r) => {
    const at = r.receivedAt ? Date.parse(r.receivedAt) : NaN;
    return Number.isFinite(at) && now - at <= REPLY_PUSH_MAX_AGE_MS;
  });
  if (!recent.length) return [];
  try {
    const { data, error } = await admin
      .from("reply_push_claims")
      .upsert(
        recent.map((r) => ({ user_id: userId, gmail_message_id: r.gmailMessageId })),
        { onConflict: "user_id,gmail_message_id", ignoreDuplicates: true },
      )
      .select("gmail_message_id");
    if (error) throw error;
    const won = new Set((data ?? []).map((row: { gmail_message_id: string }) => row.gmail_message_id));
    return recent.filter((r) => won.has(r.gmailMessageId));
  } catch (e) {
    console.error("[notify] reply claim failed, notifying anyway:", (e as Error).message);
    return recent;
  }
}

/**
 * A prospect asked to meet and the agent answered with times.
 *
 * This used to say "booked a meeting", which nobody had: the agent had only
 * replied. Telling someone a meeting exists when it does not is worse than
 * silence, so it says what happened. No tag, because two of these are two
 * different people.
 */
export async function notifyMeetingRequested(
  userId: string,
  request: { inviteeName?: string | null; inviteeEmail?: string | null },
): Promise<number> {
  const who = short(request.inviteeName) || short(request.inviteeEmail) || "A prospect";
  return notifyUserPush(userId, {
    title: `${who} asked to meet`,
    body: "Your agent replied with times. Open the inbox to follow the thread.",
    url: "/dashboard/inbox",
    urgent: true,
  });
}

/**
 * A prospect booked time on the customer's own Calendly.
 *
 * This is the real booking, from the customer's Calendly webhook, not the
 * agent offering times. No tag: two bookings are two different people.
 */
export async function notifyMeetingBooked(
  userId: string,
  meeting: CalendlyMeeting,
): Promise<number> {
  const who = short(meeting.inviteeName) || short(meeting.inviteeEmail) || "Someone";
  return notifyUserPush(userId, {
    title: `${who} booked a meeting`,
    body: whenText(meeting.startsAt, meeting.timeZone) ?? "Open the calendar for the details.",
    url: "/dashboard/calendar",
    urgent: true,
  });
}

/** The same prospect cancelled through Calendly. */
export async function notifyMeetingCanceled(
  userId: string,
  meeting: CalendlyMeeting,
): Promise<number> {
  const who = short(meeting.inviteeName) || short(meeting.inviteeEmail) || "Someone";
  const when = whenText(meeting.startsAt, meeting.timeZone);
  return notifyUserPush(userId, {
    title: `${who} cancelled a meeting`,
    body: when ? `It was set for ${when}.` : "Open the calendar for the details.",
    url: "/dashboard/calendar",
    urgent: true,
  });
}

interface CalendlyMeeting {
  inviteeName?: string | null;
  inviteeEmail?: string | null;
  startsAt?: string | null;
  /** The host's Calendly time zone, when the connection recorded it. */
  timeZone?: string | null;
}

/**
 * A meeting time for a lock screen, in the host's own zone when Calendly told
 * us it. Without one the server's zone would be a guess, so it says UTC.
 */
const whenText = (startsAt: string | null | undefined, timeZone?: string | null): string | null => {
  if (!startsAt || !Number.isFinite(Date.parse(startsAt))) return null;
  const opts = {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  } as const;
  if (timeZone) {
    try {
      return new Date(startsAt).toLocaleString("en-US", { ...opts, timeZone, timeZoneName: "short" });
    } catch {
      // An unknown zone name falls through to UTC.
    }
  }
  return `${new Date(startsAt).toLocaleString("en-US", { ...opts, timeZone: "UTC" })} UTC`;
};

/**
 * Something is wrong with sending.
 *
 * Tagged by kind, so a nightly scan that re-raises the same problem updates
 * the existing notification rather than adding a row every night.
 */
export async function notifyDeliverabilityAlert(
  userId: string,
  alert: { alertType: string; title: string; detail?: string | null },
): Promise<number> {
  return notifyUserPush(userId, {
    title: short(alert.title, 60) || "Deliverability needs attention",
    body: short(alert.detail, 100) || "Open Deliverability to see what changed.",
    url: "/dashboard/deliverability",
    tag: `deliverability-${alert.alertType}`,
  });
}

/** A standing mission finished. One note per run, replaced if the run is retried. */
export async function notifyMissionDigest(userId: string, summary: string): Promise<number> {
  return notifyUserPush(userId, {
    title: "Your agent finished a mission",
    body: short(summary, 140) || "Open Missions for the overnight report.",
    url: "/dashboard/agent?tab=configuration",
    tag: "agent-mission",
  });
}

/** The agent finished a run. Readable later, so it collapses onto itself. */
export async function notifyAgentRunFinished(
  userId: string,
  agentName: string,
  summary: string,
): Promise<number> {
  return notifyUserPush(userId, {
    title: `${short(agentName, 30) || "Your AI SDR"} finished a run`,
    body: short(summary, 120),
    url: "/dashboard/agent",
    tag: "agent-run",
  });
}

/**
 * The reply sweep has failed this mailbox enough times in a row that follow-ups
 * may keep sending to people who already answered. Tagged so a mailbox that
 * stays disconnected updates one notification instead of buzzing every pass.
 */
export async function notifyInboxSyncStalled(userId: string): Promise<number> {
  return notifyUserPush(userId, {
    title: "Replies aren't being checked",
    body: "Outreign can't read this Gmail inbox, so a reply may not stop follow-ups. Reconnect Google.",
    url: "/integrations",
    tag: "inbox-sync-stalled",
    urgent: true,
  });
}

/**
 * A prospect wrote on WhatsApp or LinkedIn. Same rule as an email reply:
 * named, deep-linked to the inbox, not tagged so two people replying are two
 * notifications.
 */
export async function notifyChannelReply(
  userId: string,
  reply: { channel: "whatsapp" | "linkedin"; name?: string | null; preview?: string | null },
): Promise<number> {
  const where = reply.channel === "whatsapp" ? "WhatsApp" : "LinkedIn";
  return notifyUserPush(userId, {
    title: `${short(reply.name) || "A lead"} replied on ${where}`,
    body: short(reply.preview, 100) || "Open the inbox to read it.",
    url: "/dashboard/inbox",
  });
}

/** A WhatsApp or LinkedIn account stopped sending and needs the owner. One per account. */
export async function notifyChannelAccountProblem(
  userId: string,
  problem: { connectionId: string; title: string; detail: string },
): Promise<number> {
  return notifyUserPush(userId, {
    title: short(problem.title, 60),
    body: short(problem.detail, 120),
    url: "/dashboard/settings?tab=channels",
    tag: `channel-${problem.connectionId}`,
  });
}

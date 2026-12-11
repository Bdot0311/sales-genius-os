/**
 * Sends and replies per channel, for Analytics.
 *
 * Reply rate is people, not messages: the share of leads contacted on a
 * channel who wrote back on it. Counting messages would let one chatty lead
 * look like a campaign that works.
 */
export interface ChannelEmailRow { lead_id: string | null; status: string | null; replied_at: string | null }
export interface ChannelActionRow { lead_id: string | null; kind: string; status: string }
export interface ChannelMessageRow { lead_id: string | null; channel: string; direction: string; kind: string }

export interface ChannelStat {
  channel: "email" | "linkedin" | "whatsapp";
  label: string;
  sent: number;
  contacted: number;
  replied: number;
  replyRate: number;
  /** LinkedIn only: invites sent and accepted. */
  invites?: number;
  accepted?: number;
}

const rate = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0);
const leadsOf = <T extends { lead_id: string | null }>(rows: T[]) =>
  new Set(rows.map((r) => r.lead_id).filter((id): id is string => Boolean(id)));

export function channelBreakdown(input: {
  emails: ChannelEmailRow[];
  actions: ChannelActionRow[];
  messages: ChannelMessageRow[];
}): ChannelStat[] {
  const sentEmails = input.emails.filter((e) => e.status === "sent" || e.status === "opened" || e.status === "replied" || Boolean(e.replied_at));
  const emailContacted = leadsOf(sentEmails);
  const emailReplied = leadsOf(sentEmails.filter((e) => Boolean(e.replied_at)));

  const sentActions = input.actions.filter((a) => a.status === "sent");
  const inbound = input.messages.filter((m) => m.direction === "inbound" && m.kind === "message");

  const forChannel = (channel: "linkedin" | "whatsapp") => {
    const kinds = channel === "linkedin" ? ["linkedin_connect", "linkedin_dm"] : ["whatsapp_message"];
    const sent = sentActions.filter((a) => kinds.includes(a.kind));
    const contacted = leadsOf(sent);
    const replied = leadsOf(inbound.filter((m) => m.channel === channel && m.lead_id && contacted.has(m.lead_id)));
    return { sent, contacted, replied };
  };
  const li = forChannel("linkedin");
  const wa = forChannel("whatsapp");
  const invites = sentActions.filter((a) => a.kind === "linkedin_connect");
  const inviteLeads = leadsOf(invites);
  const accepted = leadsOf(input.messages.filter((m) => m.channel === "linkedin" && m.kind === "connection_accepted" && m.lead_id && inviteLeads.has(m.lead_id)));

  return [
    { channel: "email", label: "Email", sent: sentEmails.length, contacted: emailContacted.size, replied: emailReplied.size, replyRate: rate(emailReplied.size, emailContacted.size) },
    {
      channel: "linkedin", label: "LinkedIn", sent: li.sent.length, contacted: li.contacted.size, replied: li.replied.size,
      replyRate: rate(li.replied.size, li.contacted.size), invites: invites.length, accepted: accepted.size,
    },
    { channel: "whatsapp", label: "WhatsApp", sent: wa.sent.length, contacted: wa.contacted.size, replied: wa.replied.size, replyRate: rate(wa.replied.size, wa.contacted.size) },
  ];
}

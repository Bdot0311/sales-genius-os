/**
 * Linking WhatsApp numbers and LinkedIn profiles to leads.
 *
 * Every WhatsApp and LinkedIn event must end up on exactly one lead, so the
 * AI SDR sees the whole conversation and a reply anywhere stops the sequence
 * everywhere (MULTICHANNEL_SPEC.md §2.5). channel_messages.lead_id is NOT
 * NULL, so this module either finds the lead or says to create one; it never
 * returns "unknown".
 *
 * The pure helpers (normalising numbers and profile URLs, choosing among
 * several matching leads) are separate from the database lookup so they can
 * be tested without one.
 */

export type IdentityChannel = "whatsapp" | "linkedin";

/**
 * Country calling codes for the lead countries OutReign sees most, used only
 * to read a national-format number stored on a lead ("(917) 555-0100" with
 * country US). Numbers arriving from WhatsApp are already international.
 */
const CALLING_CODES: Record<string, string> = {
  US: "1", CA: "1", GB: "44", UK: "44", IE: "353", AU: "61", NZ: "64",
  DE: "49", FR: "33", ES: "34", IT: "39", NL: "31", BE: "32", PT: "351",
  CH: "41", AT: "43", SE: "46", NO: "47", DK: "45", FI: "358", PL: "48",
  IN: "91", SG: "65", AE: "971", IL: "972", ZA: "27", BR: "55", MX: "52",
  AR: "54", CO: "57", NG: "234", KE: "254", PH: "63", JP: "81", KR: "82",
};

const COUNTRY_NAMES: Record<string, string> = {
  "united states": "US", "usa": "US", "united states of america": "US",
  "canada": "CA", "united kingdom": "GB", "england": "GB", "scotland": "GB",
  "ireland": "IE", "australia": "AU", "new zealand": "NZ", "germany": "DE",
  "france": "FR", "spain": "ES", "italy": "IT", "netherlands": "NL",
  "india": "IN", "singapore": "SG", "united arab emirates": "AE", "israel": "IL",
  "brazil": "BR", "mexico": "MX",
};

/** ISO alpha-2 from whatever leads.country holds ("US", "United States", null). */
export function countryCode(country: string | null | undefined): string | null {
  if (!country) return null;
  const t = country.trim();
  if (/^[A-Za-z]{2}$/.test(t)) return t.toUpperCase() === "UK" ? "GB" : t.toUpperCase();
  return COUNTRY_NAMES[t.toLowerCase()] ?? null;
}

/**
 * A phone number as WhatsApp's id: international digits, no "+".
 * Returns null when the number can't be read with confidence.
 *
 *   "+1 (917) 555-0100"          -> "19175550100"
 *   "00 44 20 7946 0958"         -> "442079460958"
 *   "(917) 555-0100", "US"       -> "19175550100"
 *   "020 7946 0958", "GB"        -> "442079460958"   (trunk 0 dropped)
 *   "19175550100@s.whatsapp.net" -> "19175550100"
 */
export function normalizePhone(raw: string | null | undefined, country?: string | null): string | null {
  if (!raw) return null;
  let s = String(raw).trim();
  const jid = s.match(/^(\d{6,15})(?::\d+)?@s\.whatsapp\.net$/);
  if (jid) return jid[1];
  s = s.replace(/(?:ext\.?|x|#)\s*\d+$/i, "").trim();
  let international = false;
  if (s.startsWith("+")) international = true;
  let digits = s.replace(/\D/g, "");
  if (!international && digits.startsWith("00")) {
    international = true;
    digits = digits.slice(2);
  }
  if (!international) {
    const cc = CALLING_CODES[countryCode(country) ?? ""];
    if (!cc) return null;
    if (cc === "1" && digits.length === 11 && digits.startsWith("1")) {
      // already has the NANP country code
    } else {
      digits = cc + digits.replace(/^0+/, "");
    }
  }
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

/** The public slug of a LinkedIn profile URL, lower-cased, or null. */
export function linkedinSlug(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = String(url).match(/linkedin\.com\/in\/([^/?#\s]+)/i);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]).toLowerCase();
  } catch {
    return m[1].toLowerCase();
  }
}

export interface CandidateLead {
  id: string;
  last_touch_at: string | null; // most recent outbound on any channel
  created_at: string;
}

/**
 * Several leads share the number or profile: take the one we most recently
 * contacted, then the newest. A person replying is replying to our latest
 * touch, so that lead holds the conversation.
 */
export function pickLead(candidates: CandidateLead[]): CandidateLead | null {
  if (!candidates.length) return null;
  const t = (v: string | null) => (v ? Date.parse(v) || 0 : 0);
  return [...candidates].sort((a, b) =>
    t(b.last_touch_at) - t(a.last_touch_at) || t(b.created_at) - t(a.created_at)
  )[0];
}

export interface InboundSender {
  external_id: string;      // WA digits or LinkedIn member URN / slug
  display_name?: string | null;
  phone_e164?: string | null;
  profile_url?: string | null;
}

/** The lead row ingest inserts when nobody matches (§2.5 step 4). No credit is charged. */
export function autoCreatedLead(channel: IdentityChannel, ownerId: string, sender: InboundSender) {
  // leads.contact_name and company_name are NOT NULL: fall back to what the
  // sender is known by, and leave the company blank for the owner to fill.
  const name = (sender.display_name ?? "").trim().slice(0, 200)
    || (channel === "whatsapp" ? `+${String(sender.phone_e164 ?? sender.external_id).replace(/^\+/, "")}` : "LinkedIn contact");
  return {
    user_id: ownerId,
    contact_name: name,
    company_name: "",
    contact_phone: channel === "whatsapp" ? `+${String(sender.phone_e164 ?? sender.external_id).replace(/^\+/, "")}` : null,
    linkedin_url: channel === "linkedin" ? (sender.profile_url ?? null) : null,
    source: channel === "whatsapp" ? "whatsapp_inbound" : "linkedin_inbound",
    pipeline_stage: "new",
    notes: channel === "whatsapp"
      ? "Started a conversation on WhatsApp"
      : "Started a conversation on LinkedIn",
  };
}

// deno-lint-ignore no-explicit-any
type Admin = any;

export type ResolvedLead = {
  lead_id: string;
  identity_id: string;
  method: "identity" | "outbound_action" | "lead_field" | "auto_created";
};

/**
 * Find the lead an inbound WhatsApp or LinkedIn sender belongs to, creating
 * the identity link (and, if nobody matches, the lead) as it goes.
 *
 * Order: existing identity -> the outbound action this answers -> a lead
 * field match (phone / profile URL) -> a new lead. Everything is scoped to
 * the connection's workspace owner.
 */
export async function resolveLeadForSender(
  admin: Admin,
  ownerId: string,
  channel: IdentityChannel,
  sender: InboundSender,
  opts: { actionId?: string | null; inboundMessage?: boolean; createIfMissing?: boolean } = {},
): Promise<ResolvedLead | null> {
  const externalId = channel === "whatsapp"
    ? (normalizePhone(sender.phone_e164 ?? sender.external_id) ?? sender.external_id)
    : sender.external_id;
  const slug = channel === "linkedin" ? linkedinSlug(sender.profile_url) : null;

  const link = async (leadId: string, method: ResolvedLead["method"]): Promise<ResolvedLead> => {
    const row: Record<string, unknown> = {
      user_id: ownerId,
      lead_id: leadId,
      channel,
      external_id: externalId,
      linkedin_slug: slug,
      match_method: method,
    };
    // Never move an existing link to another lead: if two events race, the
    // first link wins and the second reads it back.
    const { error } = await admin
      .from("lead_channel_identities")
      .upsert(row, { onConflict: "user_id,channel,external_id", ignoreDuplicates: true });
    if (error) throw new Error(`lead_channel_identities: ${error.message}`);
    const { data, error: readError } = await admin
      .from("lead_channel_identities")
      .select("id, lead_id")
      .eq("user_id", ownerId)
      .eq("channel", channel)
      .eq("external_id", externalId)
      .single();
    if (readError) throw new Error(`lead_channel_identities: ${readError.message}`);
    return { lead_id: data.lead_id, identity_id: data.id, method: data.lead_id === leadId ? method : "identity" };
  };

  // 1. Known identity.
  const { data: known } = await admin
    .from("lead_channel_identities")
    .select("id, lead_id")
    .eq("user_id", ownerId)
    .eq("channel", channel)
    .eq("external_id", externalId)
    .maybeSingle();
  if (known) {
    await markInboundConsent(admin, known.id, channel, opts.inboundMessage);
    return { lead_id: known.lead_id, identity_id: known.id, method: "identity" };
  }
  if (slug) {
    const { data: bySlug } = await admin
      .from("lead_channel_identities")
      .select("id, lead_id")
      .eq("user_id", ownerId)
      .eq("channel", "linkedin")
      .eq("linkedin_slug", slug)
      .limit(1)
      .maybeSingle();
    if (bySlug) {
      // Learned the member URN for a profile we only knew by slug: store both.
      return await link(bySlug.lead_id, "identity");
    }
  }

  // 2. The outbound action this event answers.
  if (opts.actionId) {
    const { data: action } = await admin
      .from("channel_actions")
      .select("lead_id")
      .eq("id", opts.actionId)
      .eq("user_id", ownerId)
      .maybeSingle();
    if (action?.lead_id) {
      const r = await link(action.lead_id, "outbound_action");
      await markInboundConsent(admin, r.identity_id, channel, opts.inboundMessage);
      return r;
    }
  }

  // 3. A field on a lead.
  const candidates = await leadFieldCandidates(admin, ownerId, channel, externalId, slug);
  const picked = pickLead(candidates);
  if (picked) {
    const r = await link(picked.id, "lead_field");
    await markInboundConsent(admin, r.identity_id, channel, opts.inboundMessage);
    return r;
  }

  // 4. Nobody: a new lead, unless the caller only wants known people (a
  // message the owner sent from their phone to someone who is not a lead).
  if (opts.createIfMissing === false) return null;
  const { data: created, error } = await admin
    .from("leads")
    .insert(autoCreatedLead(channel, ownerId, { ...sender, external_id: externalId }))
    .select("id")
    .single();
  if (error) throw new Error(`leads: ${error.message}`);
  const r = await link(created.id, "auto_created");
  await markInboundConsent(admin, r.identity_id, channel, opts.inboundMessage);
  return r;
}

/** D1: someone who writes to us on WhatsApp first has started the conversation. */
async function markInboundConsent(admin: Admin, identityId: string, channel: IdentityChannel, inbound?: boolean) {
  if (channel !== "whatsapp" || !inbound) return;
  await admin
    .from("lead_channel_identities")
    .update({ consent_source: "inbound_first", consent_recorded_at: new Date().toISOString() })
    .eq("id", identityId)
    .is("consent_source", null);
}

async function leadFieldCandidates(
  admin: Admin,
  ownerId: string,
  channel: IdentityChannel,
  externalId: string,
  slug: string | null,
): Promise<CandidateLead[]> {
  if (channel === "linkedin") {
    if (!slug) return [];
    const { data } = await admin
      .from("leads")
      .select("id, created_at, last_contacted_at, linkedin_url")
      .eq("user_id", ownerId)
      .ilike("linkedin_url", `%linkedin.com/in/${slug.replace(/[%_]/g, "")}%`)
      .limit(20);
    return (data ?? [])
      .filter((l: { linkedin_url: string | null }) => linkedinSlug(l.linkedin_url) === slug)
      .map((l: { id: string; created_at: string; last_contacted_at: string | null }) => ({
        id: l.id, created_at: l.created_at, last_touch_at: l.last_contacted_at,
      }));
  }
  // WhatsApp: match on the last 7 digits in SQL, then normalise properly here.
  const tail = externalId.slice(-7);
  const { data } = await admin
    .from("leads")
    .select("id, created_at, last_contacted_at, contact_phone, country")
    .eq("user_id", ownerId)
    .not("contact_phone", "is", null)
    .ilike("contact_phone", `%${tail.slice(0, 3)}%${tail.slice(3)}%`)
    .limit(50);
  return (data ?? [])
    .filter((l: { contact_phone: string | null; country: string | null }) =>
      normalizePhone(l.contact_phone, l.country) === externalId)
    .map((l: { id: string; created_at: string; last_contacted_at: string | null }) => ({
      id: l.id, created_at: l.created_at, last_touch_at: l.last_contacted_at,
    }));
}

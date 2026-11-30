export interface BouncedSend { lead_id: string | null; to_email: string | null }

/**
 * A corrected address must never inherit the old address's bounce badge.
 *
 * Saved leads include rows with no address at all. Calling trim on that null
 * threw while the row was rendering, and the app error boundary replaced
 * Saved Leads with a generic retry screen.
 */
export function leadHasBounce(
  lead: { id: string; contact_email: string | null | undefined },
  sends: BouncedSend[],
): boolean {
  const email = (lead.contact_email ?? "").trim().toLowerCase();
  if (!email) return false;
  return sends.some((s) => s.lead_id === lead.id && (s.to_email ?? "").trim().toLowerCase() === email);
}
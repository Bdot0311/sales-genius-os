/**
 * Hand-written templates: the copy is fixed and only the lead's first name is
 * filled in. No AI generation touches these, by design.
 */
export const COST_PER_LEAD_TEMPLATE = "cost_per_lead";

export const COST_PER_LEAD_SUBJECT = "Is your cost per lead below $100?";
export const COST_PER_LEAD_BODY =
  "Hey {first_name}, don't respond if your cost per lead is below $100. But if it's above, let me know and I can show you how we're doing it for ~$70.";

export function isHandwrittenTemplate(value: string | undefined | null): boolean {
  return value === COST_PER_LEAD_TEMPLATE;
}

export function firstNameOf(contactName: string | null | undefined): string {
  const first = String(contactName ?? "").trim().split(/\s+/)[0] ?? "";
  return first || "there";
}

export function fillHandwrittenTemplate(lead: { contact_name?: string | null } | null | undefined) {
  return {
    subject: COST_PER_LEAD_SUBJECT,
    body: COST_PER_LEAD_BODY.replace("{first_name}", firstNameOf(lead?.contact_name)),
  };
}

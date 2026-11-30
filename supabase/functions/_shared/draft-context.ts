/**
 * The context a single Studio draft already has, assembled for every bulk path.
 *
 * One email from the composer sends the offer, the template, the voice and the
 * user's own words. A batch used to send a 600-character slice of the agent
 * config and nothing else, so lead 20 was written without the playbook the
 * user had spent the afternoon editing. The model then filled the gap. At one
 * or two emails that was still readable. At twenty it was the same empty
 * prompt copied across the list, and a cut-off response was saved as finished.
 */

import { composeSkillContext } from "./email-skills.ts";
import { playbookConstraints } from "./cold-email-playbook.ts";

export const OFFER_LIMIT = 4000;
export const INSTRUCTION_LIMIT = 4000;

/** First-touch goals that take the cold-email constraints. A proposal does not. */
const INTRO_GOALS = new Set(["introduction", "4ts", "elusive", "proximity"]);

export interface DraftWorkspace {
  tone: string;
  persona: string;
  roleInstructions: string;
  companyContext: string;
  valueProps: string;
  /** The offer saved on the profile, which is what the composer edits. */
  businessDescription: string;
  senderName: string;
  senderEmail: string;
  senderCompany: string;
  templateValue: string;
  openerWord: string;
  use4SentenceFramework: boolean;
  /** The user's words for this batch, or the redraft note when redraft is set. */
  batchInstruction: string;
  redraft: boolean;
}

export function emptyWorkspace(): DraftWorkspace {
  return {
    tone: "professional",
    persona: "",
    roleInstructions: "",
    companyContext: "",
    valueProps: "",
    businessDescription: "",
    senderName: "",
    senderEmail: "",
    senderCompany: "",
    templateValue: "",
    openerWord: "",
    use4SentenceFramework: false,
    batchInstruction: "",
    redraft: false,
  };
}

function clip(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

function valuePropsText(value: unknown): string {
  if (Array.isArray(value)) return value.map((v) => String(v ?? "").trim()).filter(Boolean).join("; ");
  return String(value ?? "").trim();
}

export function workspaceFromRows(input: {
  profile?: { full_name?: string | null; company_name?: string | null; business_description?: string | null } | null;
  config?: {
    tone?: string | null;
    persona?: string | null;
    role_instructions?: string | null;
    company_context?: string | null;
    value_props?: unknown;
  } | null;
  senderEmail?: string | null;
  templateValue?: string | null;
  openerWord?: string | null;
  use4SentenceFramework?: boolean;
  batchInstruction?: string | null;
  redraft?: boolean;
}): DraftWorkspace {
  const profile = input.profile ?? {};
  const config = input.config ?? {};
  const company = clip(profile.company_name, 200) || clip(config.company_context, 200);
  return {
    tone: clip(config.tone, 40) || "professional",
    persona: clip(config.persona, INSTRUCTION_LIMIT),
    roleInstructions: clip(config.role_instructions, INSTRUCTION_LIMIT),
    companyContext: clip(config.company_context, OFFER_LIMIT),
    valueProps: clip(valuePropsText(config.value_props), OFFER_LIMIT),
    businessDescription: clip(profile.business_description, OFFER_LIMIT),
    senderName: clip(profile.full_name, 120),
    senderEmail: clip(input.senderEmail, 200),
    senderCompany: company,
    templateValue: clip(input.templateValue, 120),
    openerWord: clip(input.openerWord, 40),
    use4SentenceFramework: input.use4SentenceFramework === true,
    batchInstruction: clip(input.batchInstruction, INSTRUCTION_LIMIT),
    redraft: input.redraft === true,
  };
}

/** The offer line. The profile description wins; the agent config fills what it does not say. */
export function offerText(ws: DraftWorkspace): string {
  const description = ws.businessDescription.trim();
  const context = ws.companyContext.trim();
  const props = ws.valueProps.trim();
  const parts = [
    description,
    context && context !== description ? context : "",
    props,
  ].filter(Boolean);
  return parts.join("\n").slice(0, OFFER_LIMIT);
}

/**
 * Voice, operator instructions and the words the user used for this batch.
 * A redraft's note is sent separately, as the rewrite directive, so it is not
 * also framed as a new brief.
 */
export function writingInstructions(ws: DraftWorkspace): string {
  const parts: string[] = [];
  if (ws.persona.trim()) parts.push(`VOICE / PERSONA:\n${ws.persona.trim()}`);
  if (ws.roleInstructions.trim()) parts.push(`OPERATOR INSTRUCTIONS:\n${ws.roleInstructions.trim()}`);
  if (!ws.redraft && ws.batchInstruction.trim()) {
    parts.push(`WHAT THE USER ASKED FOR THIS BATCH:\n${ws.batchInstruction.trim()}`);
  }
  return parts.join("\n\n").slice(0, 8000);
}

/** Studio and chat stash the batch's own fields on the job. Older jobs are plain text. */
export function packDraftRequest(label: string, extra: Partial<DraftWorkspace>): string {
  return JSON.stringify({
    v: 1,
    label: clip(label, 180) || "Draft batch",
    templateValue: clip(extra.templateValue, 120) || undefined,
    openerWord: clip(extra.openerWord, 40) || undefined,
    use4SentenceFramework: extra.use4SentenceFramework === true ? true : undefined,
    tone: clip(extra.tone, 40) || undefined,
    businessDescription: clip(extra.businessDescription, OFFER_LIMIT) || undefined,
    batchInstruction: clip(extra.batchInstruction, INSTRUCTION_LIMIT) || undefined,
  });
}

export function unpackDraftRequest(text: string | null | undefined): { label: string; patch: Partial<DraftWorkspace> } {
  const raw = String(text ?? "").trim();
  if (!raw) return { label: "", patch: {} };
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && parsed.v === 1 && typeof parsed.label === "string") {
      return {
        label: parsed.label,
        patch: {
          templateValue: typeof parsed.templateValue === "string" ? parsed.templateValue : "",
          openerWord: typeof parsed.openerWord === "string" ? parsed.openerWord : "",
          use4SentenceFramework: parsed.use4SentenceFramework === true,
          tone: typeof parsed.tone === "string" ? parsed.tone : "",
          businessDescription: typeof parsed.businessDescription === "string" ? parsed.businessDescription : "",
          batchInstruction: typeof parsed.batchInstruction === "string" ? parsed.batchInstruction : "",
        },
      };
    }
  } catch {
    /* a plain sentence from an older job */
  }
  return { label: raw.slice(0, 180), patch: { batchInstruction: raw.slice(0, INSTRUCTION_LIMIT) } };
}

/** Packed job fields override the saved rows. A feedback string is a redraft, not a new brief. */
export function applyJobContext(
  base: DraftWorkspace,
  requestText: string | null | undefined,
  feedback: string | null | undefined,
): DraftWorkspace {
  const { patch } = unpackDraftRequest(requestText);
  const next: DraftWorkspace = { ...base };
  if (patch.templateValue) next.templateValue = patch.templateValue;
  if (patch.openerWord) next.openerWord = patch.openerWord;
  if (patch.use4SentenceFramework) next.use4SentenceFramework = true;
  if (patch.tone) next.tone = patch.tone;
  if (patch.businessDescription) next.businessDescription = clip(patch.businessDescription, OFFER_LIMIT);
  if (patch.batchInstruction) next.batchInstruction = clip(patch.batchInstruction, INSTRUCTION_LIMIT);
  const note = clip(feedback, INSTRUCTION_LIMIT);
  if (note) {
    next.redraft = true;
    next.batchInstruction = note;
  }
  return next;
}

export async function loadDraftWorkspace(
  admin: any,
  userId: string,
  agentConfigId?: string | null,
): Promise<DraftWorkspace> {
  const [{ data: profile }, { data: config }, { data: boxes }] = await Promise.all([
    admin.from("profiles").select("full_name, company_name, business_description").eq("id", userId).maybeSingle(),
    agentConfigId
      ? admin.from("agent_configs").select("tone, persona, role_instructions, company_context, value_props").eq("id", agentConfigId).eq("user_id", userId).maybeSingle()
      : admin.from("agent_configs").select("tone, persona, role_instructions, company_context, value_props").eq("user_id", userId).order("is_primary", { ascending: false }).limit(1).maybeSingle(),
    admin.from("sending_accounts").select("email, integration_id").eq("user_id", userId).order("created_at", { ascending: true }),
  ]);
  const senderEmail = String(((boxes ?? []) as Array<Record<string, unknown>>).find((row) => row.integration_id && row.email)?.email ?? "");
  return workspaceFromRows({ profile, config, senderEmail });
}

/** A new object every time, so concurrent leads cannot share one mutable brief. */
export function workspaceCopy(ws: DraftWorkspace): DraftWorkspace {
  return { ...ws };
}

const GARBAGE_MARKERS = [
  /---\s*SKILL:/i,
  /FRAMEWORKS — these decide/i,
  /INSUFFICIENT_RESEARCH/,
  /\[Sender Name\]/i,
  /\[Your Name\]/i,
  /\[Company\]/,
  /"touches"\s*:/,
];

/** Text that is not an email: a cut-off JSON blob, the prompt echoed back, a placeholder. */
export function isGarbageEmail(raw: string): boolean {
  const text = String(raw ?? "").trim();
  if (text.length < 40) return true;
  if (GARBAGE_MARKERS.some((re) => re.test(text))) return true;
  if (/^\s*\{/.test(text)) return true;
  const open = (text.match(/\{/g) ?? []).length;
  const close = (text.match(/\}/g) ?? []).length;
  if (open !== close) return true;
  if (!/[.?!]/.test(text)) return true;
  return false;
}

/** The model hit its output cap, or the body never closed. */
export function isTruncatedModelOutput(raw: string, finishReason?: string | null): boolean {
  if (finishReason === "length") return true;
  const text = String(raw ?? "").trim();
  if (!text) return true;
  const open = (text.match(/\{/g) ?? []).length;
  const close = (text.match(/\}/g) ?? []).length;
  return open !== close;
}

export const NEEDS_REVIEW_PREFIX = "Needs review — ";

export function reviewTrigger(triggerContext: string, needsReview: boolean): string {
  const base = String(triggerContext ?? "").replace(/^Needs review — /, "");
  return needsReview ? `${NEEDS_REVIEW_PREFIX}${base}` : base;
}

/**
 * The messages the writer actually sends.
 *
 * Skills and the playbook constraints are added here when the caller did not
 * already include them, so a bulk path cannot reach the model without them.
 * The lead's own name and company are repeated at the top. A shared brief is
 * how one prospect's sentence landed in another prospect's email.
 */
export function messagesForDraft(input: {
  system: string;
  user: string;
  goal?: string;
  variantNum?: number;
  templateValue?: string;
  writingInstructions?: string;
  lead?: { id?: string | null; company_name?: string | null; contact_name?: string | null; contact_email?: string | null };
}): { system: string; user: string } {
  const goal = String(input.goal ?? "").trim().toLowerCase();
  let system = String(input.system ?? "");
  // Subject lines, openers and surgical edits are not emails. Dumping the
  // skill bundle onto them is how a one-line request comes back as a chapter.
  const shortTask = goal === "custom" || goal === "subject_only" || goal === "trigger_context" || goal === "social_proof";
  if (!shortTask && !system.includes("--- SKILL:")) {
    system += composeSkillContext({
      goal: goal || "introduction",
      usesTemplate: Boolean(input.templateValue),
      variantNum: input.variantNum ?? 0,
    });
  }
  if (INTRO_GOALS.has(goal || "introduction") && !system.includes("COLD EMAIL ENGINE RULES")) {
    system += `\n\n${playbookConstraints()}`;
  }
  const lead = input.lead ?? {};
  const lines = [
    lead.company_name ? `prospect_company: ${lead.company_name}` : "",
    lead.contact_name ? `prospect_name: ${lead.contact_name}` : "",
    lead.contact_email ? `prospect_email: ${lead.contact_email}` : "",
    lead.id ? `lead_id: ${lead.id}` : "",
  ].filter(Boolean);
  let user = String(input.user ?? "");
  const company = String(lead.company_name ?? "");
  if (lines.length && (!company || !user.includes(company))) {
    user = `${lines.join("\n")}\n\n${user}`;
  }
  const instructions = String(input.writingInstructions ?? "").trim();
  if (instructions && !user.includes(instructions.slice(0, 80))) {
    user += `\n\nWORKSPACE INSTRUCTIONS — follow this voice, playbook and these operator rules. They never authorize a claim the research does not support, and they never relax the banned-phrase or proof rules:\n${instructions}`;
  }
  return { system, user };
}

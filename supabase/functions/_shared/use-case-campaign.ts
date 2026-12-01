export type UseCaseCampaign = "three_ideas" | "one_sentence" | "qualifying_question";

export function useCaseCampaignFor(template: string, instruction = ""): UseCaseCampaign | null {
  if (template === "three_ideas" || template === "one_sentence" || template === "qualifying_question") return template;
  if (/\b(?:3|three)[ -](?:specific[ -])?ideas?\b/i.test(instruction)) return "three_ideas";
  if (/\b(?:one|1|single)[ -]sentence\b/i.test(instruction)) return "one_sentence";
  return null;
}

/** Templates an AI agent may pick for draft_outreach. */
export const AGENT_DRAFT_TEMPLATES = ["qualifying_question", "three_ideas", "one_sentence"] as const;

export const USE_CASE_PRINCIPLES = `
RESEARCH-LED USE-CASE CAMPAIGNS:
Personalization means understanding how the sender can help this business, not demonstrating how many facts you found.
Read the verified prospect evidence for its business model, customers and workflows, then match it to capabilities explicitly supplied by the sender.
Three-idea option: exactly three distinct, tangible applications tied to this business, not three product features or the same benefit rephrased.
One-sentence option: one specific application and a low-commitment question combined into a single natural sentence.
Use these as alternative shapes when supported by the evidence, not mandatory additions to every email. Never reuse the same ideas across unrelated prospects.
Ideas are proposals (could/might), not claims that the prospect has a problem or that results are guaranteed. Every factual premise still needs approved evidence.
Never invent sender capabilities, internal workflows, complaints, integrations, proof, metrics or urgency. Do not repeat a social-media claim of tripled response rates.
If the evidence cannot support three useful ideas, choose one supported application rather than padding the list. If no relevant application is supported, request more research rather than guess.
No feature list, product introduction, exaggerated proof or research name-dropping. Existing research, evidence and quality gates remain mandatory.`;

export const QUALIFYING_QUESTION_SUBJECT_RULE = `QUALIFYING-QUESTION SUBJECT: write the subject as one short yes/no question (max 10 words, ending in "?") about the outcome or problem the sender's offer addresses, phrased with a threshold the sender's description supports (e.g. "Is your cost per lead below $100?"). Use a number only if the sender's description states it; otherwise use a plain qualifier. Never invent figures.`;

export const QUALIFYING_QUESTION_PROMPT = `You write the qualifying-question cold email. The subject line carries the whole question; the body is a reverse-psychology follow-through.
Shape, exactly two sentences in the body:
1. "Don't respond if <the condition from the subject is already fine for them>."
2. "But if <it isn't>, let me know and I can show you how we're doing it <with the sender's value prop>."
Example of the shape (do not copy its numbers): "Don't respond if your cost per lead is below $100. But if it's above, let me know and I can show you how we're doing it for ~$70."
The value-prop slot is the ONLY variable part: fill it from the sender's own business description (what they sell and the result it delivers). Use a figure only if the sender's description states it verbatim; otherwise describe the outcome without numbers. Never invent prices, metrics, results or proof.
Use the approved research findings as REFERENCE for personalization: read them to pick the problem and threshold this prospect most plausibly cares about, and word the condition for their business. Never paste, quote or summarize the findings in the body, and never state anything about the prospect as known. No compliments, feature list, extra CTA or PS. At most 45 words. Greeting and sign-off are outside the body. Use the sender's own identity. Return only the email.`;

export function useCaseCampaignPrompt(strategy: UseCaseCampaign): string {
  if (strategy === "qualifying_question") return `${QUALIFYING_QUESTION_PROMPT}
${QUALIFYING_QUESTION_SUBJECT_RULE}`;
  return `You write researched B2B emails using the ${strategy === "three_ideas" ? "three-idea" : "one-sentence"} campaign.
${USE_CASE_PRINCIPLES}
SELECTED SHAPE overrides generic framework, paragraph, minimum-length, PS and one-idea preferences only; it never overrides evidence, safety, banned language or quality rules.
${strategy === "three_ideas"
    ? "Write exactly three distinct supported use cases as three short plain-text lines, followed by one low-commitment question. Keep the body under 75 words. No extra observation paragraph, feature list or PS. If three ideas are not supported, do not present the draft as a three-idea campaign."
    : "Write exactly ONE sentence in the body, at most 35 words, combining one concrete application for this company with a single low-commitment question. No separate opener, proof paragraph, CTA sentence or PS. Do not pad it to meet a minimum word count."}
Greeting and sender sign-off are outside the body. Use the sender's own identity. Return only the email, never strategy commentary.`;
}
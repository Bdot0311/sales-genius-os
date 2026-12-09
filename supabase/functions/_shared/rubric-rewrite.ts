import { bodyViolations, specificsGrounded, type EvidenceDecision } from "./evidence-contract.ts";
import { unsupportedClaims } from "./evidence.ts";

/**
 * Evidence findings a rubric rewrite introduces.
 *
 * A suggestion is refused for a line it adds or changes. A sentence already
 * in the draft stays the draft's problem: leaving it untouched is not the
 * suggestion inventing it.
 *
 * Whole-draft messages ("longer than 130 words", "exactly one ask", "needs
 * to be personalized") describe the draft as it already stood. They are not
 * findings about a new line, so a message that was already there cannot
 * hide one.
 *
 * With no approved facts, `bodyViolations` returns only "No approved research
 * is stored for this company." That string is identical before and after, so
 * comparing the two lists accepts every rewrite. A new line is then judged
 * on its own: a number, a name, a URL, an event, or an observation about the
 * prospect is a claim, and a wording change with none of those is not.
 */
export function addedRewriteViolations(input: {
  beforeBody: string;
  beforeSubject: string;
  afterBody: string;
  afterSubject: string;
  decision: EvidenceDecision;
  company?: string;
  senderName?: string;
}): string[] {
  const company = input.company ?? "";
  const senderName = input.senderName ?? "";
  const present = new Set(draftLines(input.beforeBody));
  const beforeSubject = input.beforeSubject.trim();
  if (beforeSubject) present.add(beforeSubject);

  const newLines = draftLines(input.afterBody).filter((line) => !present.has(line));
  const afterSubject = input.afterSubject.trim();
  const subjectIsNew = afterSubject.length > 0 && !present.has(afterSubject);
  const changed = new Set(newLines);
  if (subjectIsNew) changed.add(afterSubject);
  if (!changed.size) return [];

  const facts = input.decision.facts.filter((fact) => fact.role !== "sender_proof");
  if (!facts.length) {
    return [...changed].filter((line) => ungroundedWithoutResearch(line, company, senderName));
  }

  const violations = bodyViolations(
    input.afterBody,
    input.decision,
    senderName,
    input.afterSubject,
    company,
  );
  return violations.filter((violation) => changed.has(violation));
}

function draftLines(body: string): string[] {
  return body.split("\n").map((part) => part.trim()).filter(Boolean);
}

/**
 * The no-research stand-in for a line-level evidence check.
 * `specificsGrounded` with an empty fact list is false exactly when the line
 * carries a quote, a number, an event, or a name. `unsupportedClaims` catches
 * an observation about the prospect that has none of those tokens. A URL is
 * the same refusal `bodyViolations` makes once research exists.
 */
function ungroundedWithoutResearch(line: string, company: string, senderName: string): boolean {
  if (/https?:\/\//i.test(line)) return true;
  if (!specificsGrounded(line, [], [company, senderName])) return true;
  return unsupportedClaims(line, "").length > 0;
}

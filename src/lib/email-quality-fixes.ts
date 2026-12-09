import { BANNED_PHRASES } from "../../supabase/functions/_shared/email-rules";
const SPAM_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bfree\b/gi, "included"],
  [/\bguarantee(?:d)?\b/gi, "aim"],
  [/\bwinner\b/gi, "recipient"],
  [/\bcongratulations\b/gi, "good news"],
  [/\bact now\b/gi, "when useful"],
  [/\blimited time\b/gi, "currently available"],
  [/\bclick here\b/gi, "see details"],
  [/\b(?:earn|make) money\b/gi, "increase revenue"],
  [/\brisk[ -]?free\b/gi, "low commitment"],
  [/\bspecial promotion\b/gi, "current offer"],
];

const BANNED_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bi hope this finds you well[,.]?\s*/gi, ""],
  [/\bjust checking in[,.]?\s*/gi, "Following up, "],
  [/\breaching out because\b/gi, "Writing because"],
  [/\bleverage\b/gi, "use"],
  [/\boptimi[sz]e\b/gi, "improve"],
  [/\bstreamline\b/gi, "simplify"],
  [/\bsynergy\b/gi, "fit"],
  [/\brevolutionary\b/gi, "practical"],
  [/\bcutting-edge\b/gi, "modern"],
  [/\bindustry-leading\b/gi, "established"],
  [/\bbest-in-class\b/gi, "reliable"],
];

/**
 * Plain swaps for banned phrases where another word keeps the meaning.
 *
 * "quick call" used to miss the eleven-phrase table and fall through to the
 * email writer, which refused. A swap is safe in the middle of a sentence.
 * Deleting a phrase that is not the whole sentence is not — see fixBannedPhrases.
 */
const BANNED_SWAPS: Record<string, string> = {
  "quick call": "call",
  "quick question": "question",
  "touching base": "following up",
  "touch base": "follow up",
  "circling back": "following up",
  "just following up": "following up",
  "wanted to follow up": "following up",
  "just checking in": "following up",
  "wanted to check in": "following up",
  "optimize": "improve",
  "seamless": "smooth",
  "supercharge": "speed up",
  "unlock": "open up",
  "empower": "help",
  "game-changing": "useful",
  "next-gen": "new",
  "all-in-one": "single",
};

const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The next word is still grammatically tied to the clause we would remove.
 * "I hope this finds you well, but the timing is off." must stay whole.
 */
const ATTACHED_NEXT = new Set([
  "and", "but", "or", "nor", "so", "yet", "for",
  "because", "if", "when", "while", "although", "though",
  "which", "that", "who", "whose", "whom", "whereas", "unless", "until", "then",
]);

type TextEdit = { start: number; end: number; replacement: string };

type Removal = { edit: TextEdit; capitalizeAt: number | null };

function applyMatchCase(match: string, replacement: string): string {
  const head = /^[A-Z]/.test(match)
    ? replacement.charAt(0).toUpperCase()
    : replacement.charAt(0).toLowerCase();
  return head + replacement.slice(1);
}

/**
 * Word swaps from the older table, plus BANNED_SWAPS.
 *
 * "just checking in" is in both. The older rule rewrote it to "Following up, ",
 * which turned "Just checking in on the pilot" into "Following up, on the pilot".
 * The word swap does not invent that comma. The empty "I hope this finds you well"
 * rule is not a swap — it deleted the words wherever they sat.
 */
const SWAP_RULES: Array<{ pattern: RegExp; replacement: string }> = [
  ...BANNED_REPLACEMENTS
    .filter(([pattern, replacement]) => replacement && !/just checking in/.test(pattern.source))
    .map(([pattern, replacement]) => ({ pattern, replacement })),
  ...Object.entries(BANNED_SWAPS).map(([phrase, replacement]) => ({
    pattern: new RegExp(`\\b${escapeRe(phrase)}\\b`, "gi"),
    replacement,
  })),
];

function phraseHasSwap(phrase: string): boolean {
  return SWAP_RULES.some((rule) => new RegExp(`^(?:${rule.pattern.source})$`, "i").test(phrase));
}

/**
 * Remove the match only when it is the entire sentence or clause.
 *
 * Left edge is a sentence boundary. Right edge may also be a comma, semicolon,
 * or colon, so "I hope this finds you well, the pilot is the issue." can drop
 * the pleasantry. A comma followed by "but" / "and" / "that" stays, because
 * the next clause was written to hang off this one.
 */
function removalEdit(text: string, start: number, end: number): Removal | null {
  let from = start;
  while (from > 0 && !/[.!?\n]/.test(text[from - 1])) from--;

  let clauseEnd = end;
  while (clauseEnd < text.length && !/[.!?\n,;:]/.test(text[clauseEnd])) clauseEnd++;

  const core = text.slice(from, clauseEnd).replace(/\s+/g, " ").trim().replace(/[,;:]+$/g, "").trim();
  if (core.toLowerCase() !== text.slice(start, end).toLowerCase()) return null;

  const boundary = text[clauseEnd];
  if (boundary === "," || boundary === ";" || boundary === ":") {
    const nextWord = text.slice(clauseEnd + 1).match(/^\s*([A-Za-z']+)/)?.[1]?.toLowerCase() ?? "";
    if (nextWord && ATTACHED_NEXT.has(nextWord)) return null;
  }

  let to = clauseEnd;
  if (boundary === ".") {
    while (to < text.length && text[to] === ".") to++;
  } else if (boundary && /[!?,;:]/.test(boundary)) {
    to++;
  }

  let gap = to;
  while (gap < text.length && /[ \t]/.test(text[gap])) gap++;
  const onOwnLine = (from === 0 || text[from - 1] === "\n") && (gap === text.length || text[gap] === "\n");

  if (onOwnLine) {
    let nl = gap;
    while (nl < text.length && text[nl] === "\n") nl++;
    if (text.slice(0, from).trim() === "") from = 0;
    const capitalizeAt = nl < text.length && /[a-z]/.test(text[nl]) ? nl : null;
    return { edit: { start: from, end: nl, replacement: "" }, capitalizeAt };
  }

  const moreOnLine = gap < text.length && text[gap] !== "\n";
  if (!moreOnLine) return { edit: { start: from, end: gap, replacement: "" }, capitalizeAt: null };

  // The gap before this clause and the gap after it are both in the span.
  // Put one space back when another sentence continues on the line.
  const lead = from === 0 || text[from - 1] === "\n" ? "" : " ";
  const capitalizeAt = /[a-z]/.test(text[gap]) ? gap : null;
  return { edit: { start: from, end: gap, replacement: lead }, capitalizeAt };
}

function collectBannedEdits(body: string): TextEdit[] {
  const edits: TextEdit[] = [];
  for (const rule of SWAP_RULES) {
    const re = new RegExp(rule.pattern.source, "gi");
    for (const match of body.matchAll(re)) {
      if (match.index === undefined || match[0].length === 0) continue;
      const replacement = applyMatchCase(match[0], rule.replacement);
      if (body.slice(match.index, match.index + match[0].length) === replacement) continue;
      edits.push({ start: match.index, end: match.index + match[0].length, replacement });
    }
  }
  for (const phrase of BANNED_PHRASES) {
    if (phraseHasSwap(phrase)) continue;
    const re = new RegExp(`\\b${escapeRe(phrase)}\\b`, "gi");
    for (const match of body.matchAll(re)) {
      if (match.index === undefined) continue;
      const removal = removalEdit(body, match.index, match.index + match[0].length);
      if (!removal) continue;
      if (body.slice(removal.edit.start, removal.edit.end) !== removal.edit.replacement) {
        edits.push(removal.edit);
      }
      if (removal.capitalizeAt == null) continue;
      const at = removal.capitalizeAt;
      // A swap that opens the next sentence ("quick call") carries the capital.
      // Capitalizing the letter as its own edit would sit inside that swap.
      const swap = edits.find((edit) => edit.start === at);
      if (swap) {
        swap.replacement = swap.replacement.charAt(0).toUpperCase() + swap.replacement.slice(1);
        continue;
      }
      const letter = body[at];
      if (letter && letter !== letter.toUpperCase()) {
        edits.push({ start: at, end: at + 1, replacement: letter.toUpperCase() });
      }
    }
  }
  return resolveEdits(body, edits);
}

/**
 * Two safe removals share the space between their sentences. That overlap is
 * only the gap, so both edits stay and the later one starts where the earlier
 * one ends. A real overlap (a swap inside a span) keeps the longer edit.
 */
function resolveEdits(body: string, edits: TextEdit[]): TextEdit[] {
  const sorted = [...edits].sort((a, b) => a.start - b.start || b.end - a.end);
  const accepted: TextEdit[] = [];
  for (const edit of sorted) {
    const prev = accepted.find((other) => edit.start < other.end && edit.end > other.start);
    if (!prev) {
      accepted.push(edit);
      continue;
    }
    const overlapStart = Math.max(edit.start, prev.start);
    const overlapEnd = Math.min(edit.end, prev.end);
    const whitespaceOnly = /^[ \t]+$/.test(body.slice(overlapStart, overlapEnd));
    if (whitespaceOnly && prev.end < edit.end && edit.start >= prev.start) {
      // The earlier edit owns the shared gap, including any space it puts back.
      const shrunk = { ...edit, start: prev.end, replacement: "" };
      if (body.slice(shrunk.start, shrunk.end) !== shrunk.replacement) accepted.push(shrunk);
      continue;
    }
    if (edit.end - edit.start > prev.end - prev.start) {
      accepted[accepted.indexOf(prev)] = edit;
    }
  }
  return accepted;
}

/**
 * Fix banned phrases without rewriting the rest of the draft.
 *
 * A swap ("quick call" → "call", "touching base" → "following up") keeps the
 * sentence. A pleasantry, closer, or filler line that is the whole sentence
 * or clause is removed, and the next sentence is recapitalized. Anything else
 * ("solutions that", "teams like yours", "worth exploring", "I noticed") stays.
 * Leaving it is what keeps the banned-phrase score from rising, so the email
 * writer still runs and its refusal is shown.
 *
 * The old tidy ran on every draft, including ones it had not edited: it
 * collapsed "..." and stripped the indent from every line. Edits here replace
 * only their own span, so untouched text stays byte-identical.
 */
function fixBannedPhrases(body: string): string {
  const edits = collectBannedEdits(body);
  if (edits.length === 0) return body;
  // A removed closing paragraph leaves the blank line that separated it.
  const stripTrailing = edits.some((edit) => edit.end === body.length && edit.replacement === "");
  let out = body;
  for (const edit of [...edits].sort((a, b) => b.start - a.start)) {
    out = out.slice(0, edit.start) + edit.replacement + out.slice(edit.end);
  }
  return stripTrailing ? out.replace(/\n+$/, "") : out;
}

const SIGN_OFF = /^(best|regards|thanks|thank you|sincerely|cheers|warmly|all the best)[\s,!.:-]*$/i;

function linesOf(body: string) {
  return body.split("\n").map((line) => line.trim()).filter(Boolean);
}

function singleCta(body: string) {
  const lines = linesOf(body);
  if (lines.length === 0) return body;
  const cleaned = lines
    .map((line) => line.replace(/\?\s*/g, ". ").replace(/\.\s*\./g, ".").trim());
  const signOffIndex = cleaned.findIndex((line, index) => index > 0 && (SIGN_OFF.test(line) || (index === cleaned.length - 1 && line.split(/\s+/).length <= 3)));
  const insertAt = signOffIndex >= 0 ? signOffIndex : cleaned.length;
  cleaned.splice(insertAt, 0, "Worth a quick look?");
  return cleaned.join("\n\n");
}

function moveCtaToEnd(body: string) {
  return singleCta(body);
}

const countWords = (text: string) => (text.trim() ? text.trim().split(/\s+/).length : 0);

/**
 * Trim a body to a word budget while preserving paragraph breaks, the final
 * CTA line and the sign-off block. Content is dropped sentence-by-sentence
 * from the middle paragraphs, never by flattening the whole email.
 */
function trimToWords(body: string, limit: number) {
  const lines = linesOf(body);
  if (lines.length === 0) return body.trim();
  if (countWords(body) <= limit) return body.trim();

  // Detect a trailing sign-off block ("Best,\nSam") and keep it intact.
  let signOffStart = -1;
  for (let i = Math.max(1, lines.length - 3); i < lines.length; i++) {
    if (SIGN_OFF.test(lines[i])) { signOffStart = i; break; }
  }
  const signOff = signOffStart >= 0 ? lines.slice(signOffStart) : [];
  const content = signOffStart >= 0 ? lines.slice(0, signOffStart) : [...lines];
  if (content.length === 0) return lines.join("\n\n");

  // Always keep the closing CTA line (last content line).
  const cta = content.pop() as string;
  const reserved = countWords(cta) + signOff.reduce((sum, l) => sum + countWords(l), 0);
  let budget = Math.max(0, limit - reserved);

  const kept: string[] = [];
  for (const line of content) {
    if (budget <= 0) break;
    if (countWords(line) <= budget) {
      kept.push(line);
      budget -= countWords(line);
      continue;
    }
    // Keep as many whole sentences of this paragraph as fit.
    const sentences = line.match(/[^.!?]+[.!?]*/g) ?? [line];
    const partial: string[] = [];
    for (const sentence of sentences) {
      const words = countWords(sentence);
      if (words > budget) break;
      partial.push(sentence.trim());
      budget -= words;
    }
    if (partial.length) {
      let text = partial.join(" ").trim();
      if (!/[.!?]$/.test(text)) text = `${text.replace(/[,;:]$/, "")}.`;
      kept.push(text);
    }
    break;
  }

  if (kept.length === 0) kept.push(content[0]);
  return [...kept, cta, ...signOff].join("\n\n");
}


function simplify(body: string) {
  return body
    .replace(/\butilize\b/gi, "use")
    .replace(/\bfacilitate\b/gi, "help")
    .replace(/\bimplementation\b/gi, "setup")
    .replace(/\bapproximately\b/gi, "about")
    .replace(/\bin order to\b/gi, "to")
    .replace(/;\s+/g, ". ");
}

/**
 * Checks that no edit to the email body can resolve.
 *
 * Offering "Fix this" on one of these is a button that cannot succeed: at best
 * it does nothing, at worst it mangles the draft to look like it did something.
 *
 * "Sender" is the audit's sender_stand_in rule — the email is signed "[Your
 * Name]" or by nobody. The signature comes from Settings, so no edit to the
 * body resolves it either.
 *
 * "Subject" is here for a different reason: the fix path persists the body
 * only, and it strips a leading "Subject:" line from whatever the editor
 * returns. A subject rewrite would be thrown away and reported as a failed
 * fix. The subject field is directly editable in the studio.
 */
export const CANNOT_AUTOFIX = new Set(["Signature", "Sender", "Subject"]);

export function applyEmailQualityFix(body: string, label: string): string {
  let fixed = body.trim();
  switch (label) {
    case "Spam Risk":
      SPAM_REPLACEMENTS.forEach(([pattern, replacement]) => { fixed = fixed.replace(pattern, replacement); });
      break;
    case "Banned Phrases":
      // The original body, not the trimmed copy. Trim and the old whole-draft
      // tidy rewrote indentation and ellipses the edit never touched.
      return fixBannedPhrases(body);
    case "CTA":
      fixed = singleCta(fixed);
      break;
    case "CTA position":
      fixed = moveCtaToEnd(fixed);
      break;
    case "Links":
      fixed = fixed.replace(/<a\b[^>]*>(.*?)<\/a>/gis, "$1").replace(/https?:\/\/[^\s<]+/gi, "");
      break;
    case "Images":
      fixed = fixed.replace(/<img\b[^>]*>/gi, "");
      break;
    // "Signature" deliberately has no local fix.
    //
    // It used to strip every HTML tag from the whole email — .replace(/<[^>]+>/g, "")
    // — which changed not one word and flattened the formatting of the entire
    // draft. That is the "some just edit the format of the email, not the
    // words" complaint, exactly.
    //
    // The check is that the signature is long relative to the body. No edit to
    // the body can fix that; the signature lives in Settings. So there is
    // nothing to do here and the button is not offered — see CANNOT_AUTOFIX.
    case "Credibility":
      fixed = fixed
        .replace(/\b\d+(?:\.\d+)?%\b/g, "measurably")
        .replace(/\b[3-9]x\b/gi, "noticeably")
        .replace(/\b(?:increased pipeline|cut ramp time)\b/gi, "improved results");
      break;
    case "Naturalness":
      BANNED_REPLACEMENTS.forEach(([pattern, replacement]) => { fixed = fixed.replace(pattern, replacement); });
      fixed = fixed.replace(/\b(?:I noticed|I wanted to reach out|I came across)\b[,.]?\s*/i, "");
      break;
    case "You-focus":
      fixed = fixed
        .replace(/(^|[.!?]\s+|\n+)I help\s+/gi, "$1Your team can ")
        .replace(/(^|[.!?]\s+|\n+)We help\s+/gi, "$1Your team can ")
        .replace(/(^|[.!?]\s+|\n+)Our platform\s+/gi, "$1Your workflow ");
      break;
    case "Readability":
      fixed = simplify(fixed);
      break;
    case "Length":
      fixed = trimToWords(fixed, 70);
      break;
    default:
      break;
  }
  return fixed.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/ {2,}/g, " ").trim();
}
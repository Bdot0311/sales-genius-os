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
 * Plain swaps for banned phrases the list above does not cover.
 *
 * The scorer bans every phrase in BANNED_PHRASES, but this fixer only knew
 * eleven of them, so "quick call" fell through to the email writer, which
 * refused, and the user saw "The rewrite was empty". Every banned phrase is
 * now handled here: swapped where a plain word keeps the sentence, removed
 * otherwise.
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

function removeBannedPhrases(body: string): string {
  let out = body;
  for (const phrase of BANNED_PHRASES) {
    const re = new RegExp(`\\b${escapeRe(phrase)}\\b`, "gi");
    if (!re.test(out)) continue;
    const swap = BANNED_SWAPS[phrase.toLowerCase()];
    out = out.replace(re, (match) => {
      if (swap === undefined) return "";
      // Keep a capital where the phrase opened a sentence.
      return /^[A-Z]/.test(match) ? swap.charAt(0).toUpperCase() + swap.slice(1) : swap;
    });
  }
  // Tidy what a removal leaves behind: doubled spaces, a space before
  // punctuation, an empty sentence.
  return out
    .replace(/ +([,.!?])/g, "$1")
    .replace(/([,.!?])[,.]+/g, "$1")
    .replace(/^[ ,.]+/gm, "")
    .replace(/ {2,}/g, " ");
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
      BANNED_REPLACEMENTS.forEach(([pattern, replacement]) => { fixed = fixed.replace(pattern, replacement); });
      fixed = removeBannedPhrases(fixed);
      break;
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
/**
 * Text clean-up for generated emails and for the research they quote.
 *
 * Every rule here came from a real send (auto follow-ups, Dec 11):
 *   - "&rsquo;" reached a prospect because research text was quoted before
 *     its HTML entities were decoded.
 *   - Site navigation, a photo caption ("pictured above") and a list line
 *     ("The list at a glance 1 ...") were quoted as if they were sentences.
 *   - "Worth a look?" closed emails that offered nothing to look at.
 *   - The sentence after a quote started lowercase.
 */

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“",
  sbquo: "‚", bdquo: "„", prime: "′", Prime: "″",
  mdash: "—", ndash: "–", hellip: "…", middot: "·",
  bull: "•", copy: "©", reg: "®", trade: "™",
  eacute: "é", egrave: "è", aacute: "á", agrave: "à",
  ouml: "ö", uuml: "ü", auml: "ä", ccedil: "ç",
  ntilde: "ñ", euro: "€", pound: "£", deg: "°",
  times: "×", laquo: "«", raquo: "»", shy: "",
  zwj: "", zwnj: "", thinsp: " ", ensp: " ", emsp: " ",
};

/** Decode HTML entities, named and numeric. Unknown names are left as they are. */
export function decodeEntities(text: string): string {
  // Twice, for text that was escaped twice ("&amp;rsquo;").
  let out = String(text ?? "");
  for (let i = 0; i < 2; i++) {
    out = out.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]*);/gi, (whole, code: string) => {
      if (code[0] === "#") {
        const n = code[1] === "x" || code[1] === "X" ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
      }
      if (code in NAMED_ENTITIES) return NAMED_ENTITIES[code];
      const lower = code.toLowerCase();
      return lower in NAMED_ENTITIES ? NAMED_ENTITIES[lower] : whole;
    });
  }
  return out;
}

const NAV_WORDS = new Set([
  "home", "about", "pricing", "blog", "careers", "contact", "login", "log", "sign", "signin",
  "signup", "docs", "documentation", "features", "product", "products", "solutions", "resources",
  "company", "team", "support", "faq", "faqs", "menu", "search", "privacy", "terms", "cookies",
  "demo", "book", "get", "started", "customers", "partners", "integrations", "changelog",
  "press", "news", "events", "jobs", "help", "account", "dashboard", "platform", "use", "cases",
  "skip", "content", "main", "navigation", "toggle", "close", "open", "back", "top",
]);

/**
 * A scraped snippet that is page furniture rather than a sentence a person
 * wrote: navigation, an image caption, or a fragment of a numbered list.
 * Such a snippet must never be quoted to a prospect.
 */
export function junkSnippet(raw: string): boolean {
  const text = decodeEntities(String(raw ?? "")).replace(/\s+/g, " ").trim();
  if (!text) return true;

  // Image captions and photo credits.
  if (/\b(?:pictured|photographed)\b|\((?:left|right|center|centre|above|below|top|bottom)\b|\bphoto(?:\s+credit)?\s*:|\bimage\s*:|\bcredit\s*:|\bcourtesy of\b|\bseen here\b/i.test(text)) return true;

  // A list's own furniture: "at a glance", "table of contents", or a number
  // glued in front of an entry ("The list at a glance 1 Freebuff: ...").
  if (/\b(?:at a glance|table of contents|in this (?:list|article)|jump to|read more|learn more|click here|see all|view all)\b/i.test(text)) return true;
  if (/(?:^|[a-z]\s)\d{1,2}\s+[A-Z][\w.-]*\s*:/.test(text)) return true;
  if (/^\s*(?:\d{1,2}[.)]|[-•·▪])\s/.test(text)) return true;

  // Navigation: a run of menu words, or many short capitalised tokens with
  // no verb-ish lowercase words between them.
  const words = text.split(/\s+/);
  const bare = words.map((w) => w.replace(/[^A-Za-z]/g, "").toLowerCase()).filter(Boolean);
  const navHits = bare.filter((w) => NAV_WORDS.has(w)).length;
  if (bare.length >= 4 && navHits / bare.length >= 0.5) return true;
  if (navHits >= 6) return true;
  if (/\bskip to (?:main )?content\b|\btoggle (?:menu|navigation)\b/i.test(text)) return true;
  const titleTokens = words.filter((w) => /^[A-Z][a-zA-Z&'-]*$/.test(w)).length;
  if (words.length >= 5 && titleTokens / words.length >= 0.8 && !/[.!?]$/.test(text)) return true;
  if (/(?:\s[|›»/]\s.*){2,}/.test(text)) return true;

  return false;
}

const ABBREVIATION_BEFORE = /\b(?:e\.g|i\.e|etc|vs|mr|mrs|ms|dr|inc|co|ltd|st|no|approx)\.$/i;

/**
 * Capitalise the first letter of every sentence: at the start of each
 * paragraph or line, after . ! ? (with an optional closing quote), and after
 * a closing quote that ends a quoted sentence. Text inside quotes is left
 * alone, as is anything that is not a plain lowercase letter (URLs, "iPhone").
 */
export function capitalizeSentences(body: string): string {
  const lines = String(body ?? "").split("\n");
  return lines.map((line) => {
    let out = line.replace(/^(\s*)([a-z])(?=[a-z' ,])/, (_m, sp: string, ch: string) => sp + ch.toUpperCase());
    out = out.replace(/([.!?])(["”'’]?)(\s+)([a-z])(?=[a-z' ,])/g, (whole, end: string, quote: string, sp: string, ch: string, offset: number, all: string) => {
      const before = all.slice(Math.max(0, offset - 6), offset + 1);
      if (end === "." && ABBREVIATION_BEFORE.test(before)) return whole;
      return `${end}${quote}${sp}${ch.toUpperCase()}`;
    });
    return out;
  }).join("\n");
}

/** Whether a body actually offers the reader something to look at. */
export function offersSomething(body: string): boolean {
  return /\b(?:link|video|loom|demo|sample|example|attached|attachment|screenshot|write-?up|case study|deck|one-pager|walkthrough|recording|mock-?up|draft|list of|a few (?:leads|names|accounts)|show you|send (?:you|over)|share (?:it|a|the)|here'?s)\b/i.test(body);
}

const EMPTY_LOOK = /^\s*(?:worth a (?:quick )?look(?: for your team)?\??|worth seeing\??)\s*$/i;

/**
 * "Worth a look?" with nothing offered asks the reader to look at nothing.
 * Replace that closer with a plain question unless the email offers
 * something. Another question already in the body is kept as the ask.
 */
export function fixEmptyCloser(body: string, replacement = "Open to a quick chat about it?"): string {
  const lines = String(body ?? "").split("\n");
  const at = lines.findIndex((line) => EMPTY_LOOK.test(line));
  if (at < 0) return body;
  if (offersSomething(lines.filter((_, i) => i !== at).join("\n"))) return body;
  const otherQuestion = lines.some((line, i) => i !== at && /\?\s*$/.test(line.trim()));
  if (otherQuestion) {
    lines.splice(at, 1);
    // Drop the blank line the removed closer leaves behind.
    if (at < lines.length && lines[at]?.trim() === "" && at > 0 && lines[at - 1]?.trim() === "") lines.splice(at, 1);
    return lines.join("\n");
  }
  lines[at] = replacement;
  return lines.join("\n");
}

/** The last clean-up before a generated email leaves generate-email. */
export function polishGeneratedEmail(email: string): string {
  const text = decodeEntities(String(email ?? ""));
  const subject = text.match(/^(Subject:\s*.+\n+)/i)?.[1] ?? "";
  const body = text.slice(subject.length);
  return subject + capitalizeSentences(fixEmptyCloser(body));
}

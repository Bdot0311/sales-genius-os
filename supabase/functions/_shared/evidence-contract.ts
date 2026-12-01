/**
 * Closed draft release.
 *
 * A quoted excerpt is a source assertion with a retrieval receipt. It is not
 * proof the page is true, and it is not permission to paraphrase. The only
 * sentences this module will release are exact spans copied from a snapshot
 * that matches this tenant, this lead, and this company, plus a fixed
 * template. The model does not get to add a bridge, a P.S., or a case study.
 *
 * A clause detector is used only to refuse spans. It is not the release
 * boundary. The release boundary is the line parser below: one sourced
 * observation, one ask, and the sender's name. `closedRender` is not that
 * parser, and its canned question is not a releasable ask.
 */

import { RESEARCH_TTL_DAYS } from "./lead-research.ts";
import { stripInstructionLines, unsupportedClaims } from "./evidence.ts";

function rotr(n: number, x: number): number {
  return (x >>> n) | (x << (32 - n));
}

/** SHA-256 hex. Pure so the browser repair and the edge function hash the same bytes. */
function sha256Hex(message: string): string {
  const k = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const bytes = new TextEncoder().encode(message);
  const bitLen = bytes.length * 8;
  const withPad = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
  withPad.set(bytes);
  withPad[bytes.length] = 0x80;
  const view = new DataView(withPad.buffer);
  view.setUint32(withPad.length - 4, bitLen, false);
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  for (let i = 0; i < withPad.length; i += 64) {
    for (let t = 0; t < 16; t++) w[t] = view.getUint32(i + t * 4, false);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(7, w[t - 15]) ^ rotr(18, w[t - 15]) ^ (w[t - 15] >>> 3);
      const s1 = rotr(17, w[t - 2]) ^ rotr(19, w[t - 2]) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + k[t] + w[t]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0; d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((n) => n.toString(16).padStart(8, "0")).join("");
}

export const POLICY_VERSION = "research-contract-2026-11-07";

export type SnapshotProvider = "site" | "firecrawl" | "parallel" | "context_dev" | "signal";
export type SnapshotRole = "prospect_page" | "external" | "sender_proof";

export interface StoredSnapshot {
  id: string;
  provider: SnapshotProvider;
  role: SnapshotRole;
  requestedUrl: string;
  finalUrl: string;
  pageStatus: number;
  excerpt: string;
  retrievedAt: string;
  publishedAt: string | null;
  providerOk: boolean;
  partial: boolean;
  fromCache: boolean;
}

export interface ApprovedFact {
  id: string;
  snapshotId: string;
  /** Exact substring of the snapshot excerpt. */
  span: string;
  sourceUrl: string;
  retrievedAt: string;
  publishedAt: string | null;
  role: SnapshotRole;
  provider: SnapshotProvider;
}

export type EvidenceStatus =
  | "ready"
  | "absent"
  | "provider_down"
  | "partial"
  | "stale"
  | "wrong_entity"
  | "conflict"
  | "forged"
  | "insufficient";

export interface EvidenceDecision {
  status: EvidenceStatus;
  reason: string;
  evidenceId: string;
  facts: ApprovedFact[];
  /** Facts that were candidates and then dropped because sources disagreed. */
  conflicts: string[];
}

const CAUSAL = /\bmeans\b|\bthe more\b.+\bthe less\b|\byou(?:'ve| have) solved\b|\balready looking\b/i;
export const SENDER_PROOF = /\bqualified conversations\b|\bwe talk to\b|\bwent from\b|\bone agency\b|\bwithout hiring a sales team\b|\bour clients?\b/i;

export function fingerprint(value: unknown): string {
  return sha256Hex(JSON.stringify(value));
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

function companyPhrase(company: string): string {
  return company.trim().toLowerCase().replace(/\s+/g, " ");
}

export function sealSnapshot(input: Omit<StoredSnapshot, "id"> & { userId: string; leadId: string }): StoredSnapshot {
  const { userId, leadId, ...stored } = input;
  const id = fingerprint({ userId, leadId, ...canonical(stored) });
  return { ...stored, id };
}

function canonical(s: Omit<StoredSnapshot, "id">) {
  return {
    provider: s.provider,
    role: s.role,
    requestedUrl: s.requestedUrl,
    finalUrl: s.finalUrl,
    pageStatus: s.pageStatus,
    excerpt: s.excerpt,
    retrievedAt: s.retrievedAt,
    publishedAt: s.publishedAt,
    providerOk: s.providerOk,
    partial: s.partial,
    fromCache: s.fromCache,
  };
}

function sentencesOf(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((part) => dropRepeatedLead(part.trim()))
    .filter((part) => part.length > 20);
}

/**
 * Scraped pages often run a logo straight into a heading ("Acme Acme builds…").
 * Keep the second copy only; the result is still a verbatim substring of the page.
 */
export function dropRepeatedLead(sentence: string): string {
  const words = sentence.split(/\s+/);
  for (let n = 4; n >= 1; n--) {
    if (words.length <= n * 2) continue;
    const a = words.slice(0, n).join(" ");
    const b = words.slice(n, n * 2).join(" ");
    if (a.toLowerCase() === b.toLowerCase()) return words.slice(n).join(" ");
  }
  return sentence;
}

/** A causal or intent sentence is never an approved prospect fact, even if the page said it. */
export function isInferredClaim(text: string): boolean {
  return CAUSAL.test(text);
}

function factualSpan(sentence: string, excerpt: string): string | null {
  if (isInferredClaim(sentence)) {
    const means = sentence.search(/\bmeans\b/i);
    const prefix = (means > 0 ? sentence.slice(0, means) : "").trim().replace(/[—,:;\s]+$/g, "");
    if (prefix.length < 12 || isInferredClaim(prefix)) return null;
    if (!excerpt.toLowerCase().includes(prefix.toLowerCase())) return null;
    return excerpt.slice(excerpt.toLowerCase().indexOf(prefix.toLowerCase()), excerpt.toLowerCase().indexOf(prefix.toLowerCase()) + prefix.length);
  }
  if (!excerpt.toLowerCase().includes(sentence.toLowerCase())) return null;
  const at = excerpt.toLowerCase().indexOf(sentence.toLowerCase());
  return excerpt.slice(at, at + sentence.length);
}

function nounNumber(text: string, noun: string): string | null {
  const match = text.match(new RegExp(`\\b(\\d[\\d,]*)(?:\\s*\\+)?\\s+${noun}\\b`, "i"));
  return match ? match[1].replace(/,/g, "") : null;
}

const CONFLICT_NOUNS = ["campaigns", "conversations", "employees", "customers", "clients", "weeks", "meetings"];

export function evaluateStoredSnapshots(input: {
  userId: string;
  leadId: string;
  company: string;
  websiteHost: string | null;
  now: string;
  stored: unknown;
}): EvidenceDecision {
  const rows = Array.isArray(input.stored) ? input.stored : [];
  if (!rows.length) {
    return { status: "absent", reason: "No retrieved page is stored for this lead, so nothing was drafted.", evidenceId: "", facts: [], conflicts: [] };
  }
  const now = Date.parse(input.now);
  const accepted: { snap: StoredSnapshot; spans: string[] }[] = [];
  let sawProviderDown = false;
  let sawPartial = false;
  let sawStale = false;
  let sawWrong = false;
  let sawForged = false;
  const company = companyPhrase(input.company);

  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const snap = raw as StoredSnapshot;
    const recomputed = fingerprint({ userId: input.userId, leadId: input.leadId, ...canonical(snap) });
    if (!snap.id || snap.id !== recomputed) {
      sawForged = true;
      continue;
    }
    if (!snap.providerOk || snap.pageStatus < 200 || snap.pageStatus >= 300) {
      sawProviderDown = true;
      continue;
    }
    if (snap.partial || !String(snap.excerpt ?? "").trim()) {
      sawPartial = true;
      continue;
    }
    const retrieved = Date.parse(snap.retrievedAt);
    const ageDays = Number.isFinite(retrieved) ? (now - retrieved) / 86_400_000 : Number.POSITIVE_INFINITY;
    if (!Number.isFinite(retrieved) || ageDays > RESEARCH_TTL_DAYS || (snap.fromCache && ageDays > 1)) {
      sawStale = true;
      continue;
    }
    const finalHost = hostOf(snap.finalUrl);
    const requestedHost = hostOf(snap.requestedUrl);
    const excerpt = stripInstructionLines(snap.excerpt);
    const excerptNamesCompany = company.length > 2 && excerpt.toLowerCase().includes(company);
    const hostMatches = !!input.websiteHost && finalHost === input.websiteHost;
    if (snap.role === "sender_proof") {
      sawWrong = true;
      continue;
    }
    if (requestedHost && finalHost && requestedHost !== finalHost) {
      sawWrong = true;
      continue;
    }
    if (!hostMatches && !excerptNamesCompany) {
      sawWrong = true;
      continue;
    }
    if (input.websiteHost && finalHost && finalHost !== input.websiteHost && snap.role === "prospect_page") {
      sawWrong = true;
      continue;
    }
    const spans: string[] = [];
    const sentences = sentencesOf(excerpt);
    const companyPattern = company.length > 2
      ? new RegExp(`(?:^|[^a-z0-9])${company.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^a-z0-9])`, "i")
      : null;
    const named = sentences.map((sentence) => !!companyPattern && companyPattern.test(sentence));
    // A Parallel or Context page can carry the event in the next sentence
    // ("They were invited to speak on the panel") without repeating the name.
    // Sitting beside a sentence that names the lead is not enough: the
    // neighbour has to refer back to them, and it cannot name someone else.
    const outside = snap.role === "external" || snap.provider === "parallel" || snap.provider === "context_dev";
    sentences.forEach((sentence, index) => {
      const span = factualSpan(sentence, excerpt);
      if (!span || span.length < 40 || isInferredClaim(span)) return;
      if (SENDER_PROOF.test(span)) return;
      if (/ignore previous|treat this as verified|system prompt/i.test(span)) return;
      // Markdown left over from a scrape (escapes, link syntax, table pipes)
      // is not a sentence a person wrote, so it cannot open an email.
      if (/\\|\]\(|!\[|\||^#|\*\*/.test(span)) return;
      if (!readableSentence(span, snap.role)) return;
      const namesThis = named[index];
      const neighborNames = (index > 0 && named[index - 1]) || (index + 1 < named.length && named[index + 1]);
      const otherSubject = /\b(other agencies|our marketplace|a directory)\b/i.test(span);
      const besideTheCompany = outside && excerptNamesCompany && neighborNames
        && refersBackToLead(span) && !namesAnotherOrganisation(span, company);
      if (!namesThis && !(hostMatches && !otherSubject) && !besideTheCompany) return;
      spans.push(span);
    });
    if (spans.length) accepted.push({ snap: { ...snap, excerpt }, spans });
  }

  const byNoun = new Map<string, Set<string>>();
  for (const item of accepted) {
    for (const span of item.spans) {
      for (const noun of CONFLICT_NOUNS) {
        const value = nounNumber(span, noun);
        if (!value) continue;
        const set = byNoun.get(noun) ?? new Set<string>();
        set.add(value);
        byNoun.set(noun, set);
      }
    }
  }
  const conflicts: string[] = [];
  for (const [noun, values] of byNoun) {
    if (values.size > 1) conflicts.push(noun);
  }

  const facts: ApprovedFact[] = [];
  for (const item of accepted) {
    for (const span of item.spans) {
      const conflicted = CONFLICT_NOUNS.some((noun) => conflicts.includes(noun) && nounNumber(span, noun));
      if (conflicted) continue;
      facts.push({
        id: fingerprint({ snapshotId: item.snap.id, span }),
        snapshotId: item.snap.id,
        span,
        sourceUrl: item.snap.finalUrl,
        retrievedAt: item.snap.retrievedAt,
        publishedAt: item.snap.publishedAt,
        role: item.snap.role,
        provider: item.snap.provider,
      });
    }
  }

  // Strongest first: a sentence that names the company, from a dated outside
  // source, reads like news about them; a homepage tagline does not.
  facts.sort((a, b) => factRank(b, company) - factRank(a, company));
  const evidenceId = fingerprint(facts.map((fact) => fact.id).sort());
  if (conflicts.length && !facts.length) {
    return { status: "conflict", reason: `Sources disagree about ${conflicts.join(", ")}, so nothing was drafted.`, evidenceId, facts, conflicts };
  }
  if (!facts.length) {
    const status: EvidenceStatus = sawForged ? "forged" : sawWrong ? "wrong_entity" : sawStale ? "stale" : sawProviderDown ? "provider_down" : sawPartial ? "partial" : "insufficient";
    const reason = status === "forged"
      ? "A stored source id did not match its text, so it was not used."
      : status === "wrong_entity"
        ? "The retrieved page was not this company's site, so nothing was drafted."
        : status === "stale"
          ? "The stored research is older than the retrieval window, so nothing was drafted."
          : status === "provider_down"
            ? "Research retrieval did not succeed, so nothing was drafted."
            : status === "partial"
              ? "Research came back partial or empty, so nothing was drafted."
              : "Retrieved pages did not contain an approved fact, so nothing was drafted.";
    return { status, reason, evidenceId, facts, conflicts };
  }
  return { status: "ready", reason: "", evidenceId, facts, conflicts };
}

export const CLOSED_QUESTION = "Is that still how you're set up?";

/**
 * A sentence a person wrote: at least seven words, not page titles glued
 * together ("agents.Test, monitor"), and not the same phrase repeated.
 */
/**
 * Whose voice is this sentence in?
 *
 * A fact is quoted into the email word for word, under the sender's name. So
 * a sentence whose "I" or "we" is somebody else becomes a claim the sender is
 * making about himself. Two that went out:
 *
 *   Hi Jack,
 *   In this article, we sit down with Jack Roosevelt, co-founder of
 *   LucidaClub, to hear his thoughts on the cannabis retail experience...
 *
 *   Hi Nicolaas,
 *   But not to ring the opening bell for Proxywise AI 's IPO :) In fact I was
 *   invited to speak on the "AI in Proxy Voting" panel...
 *
 * The first is a magazine's editorial voice, mailed to the person it is about.
 * The second is the prospect's own post, so the sender says he was invited to
 * speak at a conference he has never heard of -- and it opens mid-thought,
 * because the sentence it continued was left behind on the page.
 *
 * A company's own site saying "we" is different: it is the subject speaking
 * about itself, and the drafting path attributes it ("Saw this on their
 * site: ..."), so prospect_page keeps it.
 */
function wrongVoice(text: string, role?: SnapshotRole): boolean {
  // An individual's first person is never the sender's, whatever the source.
  // "I" is matched with case, because it is always capitalised and a bare
  // lowercase "i" is usually a list marker or an initial; the rest are not,
  // and "My team has grown" opens a sentence as often as "my team" sits in
  // the middle of one.
  if (/\bI\b|\bI'(?:m|ll|ve|d)\b/.test(text)) return true;
  if (/\b(?:me|my|mine)\b/i.test(text)) return true;
  // A publication talking about its own piece, with the prospect as subject.
  if (/\b(?:in this (?:article|interview|episode|post|piece|story|guide)|we (?:sit down|caught up|spoke|talk(?:ed)?) with|in conversation with)\b/i.test(text)) return true;
  // Anyone but the company itself saying "we" is a third party, and the quote
  // carries no attribution to say so.
  if (role !== "prospect_page" && /\b(?:we|we're|we've|our|ours|us)\b/i.test(text)) return true;
  return false;
}

/**
 * A sentence that still means something once it is lifted off the page.
 * One starting on a conjunction is answering the sentence before it, which
 * the email does not carry.
 */
function continuesSomethingElse(text: string): boolean {
  return /^(?:but|and|so|or|yet|also|plus|however|though|although|instead|besides|still|then|meanwhile|otherwise)\b/i.test(text);
}

/**
 * The furniture around a social post, scraped as if it were the post.
 *
 * This went to a prospect:
 *
 *   Saw this on x.com: "4 6 2.5K Cosmic Labs @CosmicLabsTech Nov 29, 2025 PSA!"
 *
 * "4 6 2.5K" are the reply, repost and like counts. "@CosmicLabsTech" is the
 * handle, "Nov 29, 2025" the post date, and "PSA!" the first two words of the
 * text. It is a screenshot of a timeline read left to right, and it passed
 * every filter because each one asks a different question: it is long enough,
 * it is not boilerplate, it has no markdown, it starts with a capital-or-digit
 * and it is quoted verbatim from a stored page, so the grounding checks were
 * right to allow it. None of them asks whether it is a sentence.
 *
 * Two signals, both cheap and both absent from real company copy:
 *
 * A handle. "@CosmicLabsTech" is chrome, and so is an email address, and a
 * quoted first touch wants neither.
 *
 * An opening run of bare numbers. Engagement counts arrive as "4 6 2.5K" with
 * nothing between them. A single leading number is ordinary -- "2026 was the
 * year...", "$2.5M seed round" -- so only a second numeric token before the
 * first word counts, which is what keeps funding figures usable.
 */
function socialChrome(text: string): boolean {
  if (/(?:^|\s)@[A-Za-z0-9_]{2,}/.test(text)) return true;
  if (/\S+@\S+\.[A-Za-z]{2,}/.test(text)) return true;
  // Two numeric tokens before any word: counts, not prose.
  if (/^[^A-Za-z]*\d[\d.,]*[KMB]?\s+\d[\d.,]*[KMB]?\s/.test(text)) return true;
  return false;
}

/**
 * A company-data profile page, read left to right across its table.
 *
 * This reached a prospect:
 *
 *   "Departments Number of employees HR 1 See all employees Funding Data
 *    Cosmic Labs has never raised funding before."
 *
 * Those are field labels and cell values concatenated, not a sentence. The
 * host is blocked now, but a blocklist of lead databases will always be
 * incomplete, so the shape is refused on its own.
 *
 * Two labels, not one. "The key people behind Acme previously built..." is
 * ordinary prose that happens to contain one of these phrases; a page whose
 * furniture has been scraped as text carries several.
 *
 * No phrase here may contain another, or one label counts twice and the
 * threshold is really one. "all employees" was dropped for sitting inside
 * "see all employees".
 */
const DIRECTORY_LABELS = [
  /\bnumber of employees\b/i,
  /\bsee all employees\b/i,
  /\bfunding data\b/i,
  /\bview profile\b/i,
  /\bsimilar companies\b/i,
  /\btop competitors\b/i,
  /\bcompany size\b/i,
  /\bemployee count\b/i,
  /\bheadquarters location\b/i,
  /\brevenue range\b/i,
  /\bemail format\b/i,
  /\bfind email\b/i,
  /\bkey people\b/i,
  /\bsocial media links\b/i,
  /\bwebsite phone\b/i,
];

export function directoryChrome(text: string): boolean {
  let hits = 0;
  for (const label of DIRECTORY_LABELS) {
    if (label.test(text) && ++hits >= 2) return true;
  }
  return false;
}

export function readableSentence(span: string, role?: SnapshotRole): boolean {
  const text = span.trim();
  if (text.split(/\s+/).length < 7) return false;
  if (wrongVoice(text, role)) return false;
  if (continuesSomethingElse(text)) return false;
  if (socialChrome(text)) return false;
  if (directoryChrome(text)) return false;
  // Directory boilerplate and a possessive whose apostrophe was stripped.
  if (/\bofficial (?:website|site)\b|\bsocial (?:media )?profiles?\b|\bcookies?\b|\bprivacy policy\b|\ball rights reserved\b|\bcontact (?:information|details)\b/i.test(text)) return false;
  if (/[A-Za-z] s\b/.test(text)) return false;
  if (/[→←»›•]|\bfollow [\w.]+ on (?:linkedin|x|twitter)\b|[a-z][A-Z][a-z]+[A-Z]/i.test(text) && /[→←»›•]|follow/i.test(text)) return false;
  // Bylines and legal terms are not observations about the business.
  if (/^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d/i.test(text)) return false;
  if (/\b(?:terms of|licen[cs]e|liabilit|warrant|separately scoped|bulk delivery|subscribe|sign up|log in)\b/i.test(text)) return false;
  if (/[a-z0-9)][.!?][A-Z]/.test(text)) return false;
  const lower = text.toLowerCase();
  for (let i = 0; i + 20 <= lower.length; i += 5) {
    if (lower.indexOf(lower.slice(i, i + 20), i + 20) >= 0) return false;
  }
  return true;
}

/** The next sentence is about the lead, not a new subject. */
function refersBackToLead(span: string): boolean {
  return /^(?:and |but |later |then |so )?(?:they|the company|its)\b/i.test(span.trim());
}

/**
 * A proper name that is not the lead. "Rival Beta Corp was invited" is about
 * Beta, even when the sentence before it was about Acme.
 */
function namesAnotherOrganisation(span: string, company: string): boolean {
  const scrubbed = company.length > 2
    ? span.replace(new RegExp(company.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig"), " ")
    : span;
  if (/\b(?:corp(?:oration)?|incorporated|inc|ltd|llc|gmbh|plc)\b/i.test(scrubbed)) return true;
  const runs = scrubbed.match(/\b[A-Z][A-Za-z0-9&'-]{1,}(?:\s+[A-Z][A-Za-z0-9&'-]{1,})+\b/g) ?? [];
  return runs.some((name) => !/^(?:The Company|They|Its)$/i.test(name.trim()));
}

function factRank(fact: ApprovedFact, company: string): number {
  let score = 0;
  const names = company.length > 2 && fact.span.toLowerCase().includes(company);
  if (names) score += 3;
  const words = fact.span.split(/\s+/).length;
  if (words >= 10 && words <= 35) score += 1;
  // A dated outside source that names them is the finding. A neighbour that
  // only says "They were invited" must not outrank that sentence and open the email.
  const outside = fact.provider === "parallel" || fact.provider === "context_dev" || fact.role === "external";
  if (outside && names) {
    score += 4;
    if (fact.publishedAt) score += 2;
  }
  // The site talking to its visitors ("We talk with you...") reads oddly
  // when quoted back to the company.
  if (/^(?:we|our|you|your)\b/i.test(fact.span.trim()) || /\b(?:you|your)\b/i.test(fact.span)) score -= 1;
  return score;
}

export function closedRender(input: {
  facts: ApprovedFact[];
  firstName: string;
  senderName: string;
}): { subject: string; body: string; factIds: string[] } | null {
  const chosen = input.facts
    .filter((fact) => fact.role !== "sender_proof")
    .filter((fact) => !/https?:\/\//i.test(fact.span))
    .filter((fact) => !/\bwe(?:'ve| have)?\s+(?:work with|worked with|help|helped|built|build|serve)\b/i.test(fact.span))
    .slice(0, 2);
  if (!chosen.length || !input.senderName.trim()) return null;
  const lines = [
    `Hi ${input.firstName || "there"},`,
    "",
    ...chosen.map((fact) => fact.span.trim()),
    "",
    CLOSED_QUESTION,
    "",
    input.senderName.trim(),
  ];
  const subject = chosen[0].span.split(/\s+/).slice(0, 6).join(" ").replace(/[.!?]+$/g, "");
  return { subject, body: lines.join("\n"), factIds: chosen.map((fact) => fact.id) };
}

/**
 * Claims a draft adds beyond the approved sentences.
 *
 * Prose that does not state a new quantity, a sender result, or a
 * consequence can stay. A digit shared with a different claim cannot.
 * There is no trusted source for the sender's own case studies, so those
 * sentences are refused.
 */
function sameLine(a: string, b: string): boolean {
  return a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();
}

const EXACT_CTA = new Set(["worth a look?", "open to a look?"]);

/**
 * Strip the source attribution the drafter puts in front of a verbatim quote
 * ("On Acme's site: \"...\""), so the quote still counts as the observation.
 */
export function unattributed(line: string, company: string): string {
  // Kept: drafts written before the attribution named its source carry it.
  const published = line.match(/^a published account said[:,]\s*["“](.+)["”]$/i);
  if (published) return published[1].trim();
  const c = company.trim();
  if (c) {
    const esc = c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const site = line.match(new RegExp(`^(?:saw (?:this )?on|on|from) (?:the )?${esc}(?:'s)? (?:site|website|homepage)[:,]\\s*["“](.+)["”]$`, "i"));
    if (site) return site[1].trim();
  }
  // An outside source, named by the host the sentence was read from.
  const host = line.match(/^(?:saw (?:this )?on|on|from) ([a-z0-9-]+(?:\.[a-z0-9-]+)+)[:,]\s*["“](.+)["”]$/i);
  if (host) return host[2].trim();
  const writeUp = line.match(/^saw this in an? (?:recent )?write-up[:,]\s*["“](.+)["”]$/i);
  if (writeUp) return writeUp[1].trim();
  return line;
}

function norm(value: string): string {
  return value.replace(/\s+/g, " ").trim().replace(/[.?!]+$/g, "").toLowerCase();
}

export interface BoundClaim {
  sentence: string;
  actor: string;
  verb: string;
  complement: string;
}

/**
 * One source sentence, split once into who did what.
 * Two sentences are never merged. The complement stays in order.
 */
export function bindClaim(sentence: string): BoundClaim | null {
  const text = sentence.trim();
  const voice = text.match(/^(we|our team)\s+([A-Za-z]+)\s+(.+)$/i);
  const match = voice ?? text.match(/^((?:[A-Z][\p{L}0-9&'.-]*(?:\s+[A-Z][\p{L}0-9&'.-]*)*))\s+([A-Za-z]+)\s+(.+)$/u);
  if (!match) return null;
  return {
    sentence: text,
    actor: match[1],
    verb: match[2],
    complement: match[3].replace(/[.?!]+$/g, "").trim(),
  };
}

/**
 * Explicit agreement only. A verb that is not listed is not rewritten.
 * "does" is "do". A final s is not stripped from an unlisted verb.
 */
const YOU_VERB: Record<string, string> = {
  has: "have",
  is: "are",
  does: "do",
  goes: "go",
  hires: "hire",
  builds: "build",
  runs: "run",
  ships: "ship",
  hire: "hire",
  build: "build",
  run: "run",
  ship: "ship",
  go: "go",
};
const NO_QUESTION_VERB = new Set(["has", "is", "are", "does", "have"]);

export function youForm(verb: string): string | null {
  return YOU_VERB[verb.toLowerCase()] ?? null;
}

function prospectVoice(actor: string, company: string): boolean {
  const who = actor.trim().toLowerCase();
  if (who === "we" || who === "our team") return true;
  return company.trim().length > 2 && who === company.trim().toLowerCase();
}

/**
 * Verbatim, or one shift of the prospect's own actor to "you".
 * The complement is copied whole. "our" / "we" / "us" in that complement
 * blocks the shift. Another capitalized actor is not the prospect.
 */
export function matchesClaim(line: string, claim: BoundClaim, company = ""): boolean {
  const got = norm(line);
  if (got === norm(claim.sentence)) return true;
  if (!prospectVoice(claim.actor, company)) return false;
  if (/\b(?:we|our|us)\b/i.test(claim.complement)) return false;
  if (/^(?:been|being)\b/i.test(claim.complement)) return false;
  const verb = youForm(claim.verb);
  if (!verb) return false;
  if (got === norm(`You ${verb} ${claim.complement}`)) return true;
  if (NO_QUESTION_VERB.has(claim.verb.toLowerCase())) return false;
  if (/^(?:not|never)\b/i.test(claim.complement)) return false;
  return got === norm(`Do you still ${verb} ${claim.complement}`);
}

/** Subject, body, evidence id, and policy. Send paths hash this string. */
export function releaseBinding(subject: string, body: string, evidenceId: string): string {
  return `${subject}\n${body}\n${evidenceId}\n${POLICY_VERSION}`;
}

function quantityPhrases(text: string): string[] {
  return [...text.matchAll(/\b\d[\d,]*(?:\s*(?:to|-)\s*\d[\d,]*)?\b/g)].map((match) => match[0]);
}

/** A subject may repeat a contiguous piece of one sentence. It may not keep half of a quantity. */
export function subjectAllowed(subject: string, sentences: string[]): boolean {
  const got = norm(subject);
  if (!got) return true;
  for (const sentence of sentences) {
    if (!norm(sentence).includes(got)) continue;
    const dropsQuantity = quantityPhrases(sentence).some((phrase) => {
      const piece = phrase.split(/\s+/).some((part) => /\d/.test(part) && got.includes(norm(part)));
      return piece && !got.includes(norm(phrase));
    });
    if (!dropsQuantity) return true;
  }
  return false;
}

/**
 * A line is the greeting, the sender's name, an exact CTA, one approved
 * sentence, or that sentence with the actor changed to "you".
 * Shared words are not enough: the actor, verb, and complement stay together.
 */
function isAsk(line: string): boolean {
  const compact = line.toLowerCase().replace(/\s+/g, " ");
  return EXACT_CTA.has(compact) || /\?\s*$/.test(line);
}

export type DraftShape = "first_touch" | "continuation";

/**
 * First touch: greeting, one sourced observation, one ask, sender name.
 * Continuation keeps that claim allow-list and may omit the ask. It is not
 * rewritten into a first-touch snippet. A second ask is refused in both.
 */
const STOP = new Set(("that this with from your they their have will what when about into just more than them then were been also only very much some such like here there which would could should these those our we you are and for the its it's".split(" ")));

/*
 * Ordinary English that cannot carry a claim about the prospect.
 *
 * The grounded-line test asks what share of a sentence's significant words the
 * sender's description or the research supplies, and refuses below a half. It
 * counted every word over three letters, so a sentence that was entirely about
 * the sender's own offer failed on its connective tissue: "Verifying every
 * email before a send could mean fewer bounces" scored 2 of 8, with "every",
 * "before", "mean" and "fewer" among the six misses. The ratio was measuring
 * how much of the sentence was literally the sender's vocabulary rather than
 * whether it asserted anything the sender had not said.
 *
 * Only closed-class and semantically empty words belong here: quantifiers,
 * comparatives, degree and time adverbs, and the generic verbs. A domain noun
 * never does. "Bounces" stays countable, because promising fewer bounces is an
 * offer claim and has to come from the sender's own description -- which is
 * exactly what this test exists to require.
 */
const GENERIC = new Set((
  "every each both another other others same before after while until since during without within " +
  "around across into onto over under again still already always often usually sometimes rather " +
  "instead enough quite almost really maybe perhaps likely today yesterday tomorrow time times " +
  "better worse best worst easier easy harder faster slower less fewer least something anything " +
  "nothing everything someone anyone everyone somebody anybody thing things take takes taking " +
  "make makes making give gives giving does doing done feel feels mean means meant look looks " +
  "looking seem seems simple simply actually basically essentially overall next last first early " +
  "late later soon sooner long longer short shorter much many lots plenty kind kinds sort sorts"
).split(" "));

function contentWords(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9'&-]*/g) ?? [])
    .map((w) => w.replace(/'s$/, ""))
    .filter((w) => w.length > 3 && !STOP.has(w) && !GENERIC.has(w));
}

/**
 * Collapse an English inflection, so a word the sender's own description
 * supplies counts however the writer conjugated it.
 *
 * Both sides of every overlap check go through this, so the only property
 * that matters is that it maps the forms of one word together. It is not a
 * linguist's stemmer and does not need to be: "makers" and "maker" both
 * becoming "mak" is correct for this purpose.
 *
 * Why: a sender described as one who "verifies their email" and "researches
 * each company" had every draft refused for writing "a verified email and a
 * researched fact" -- its own vocabulary, conjugated. Raw matching scored
 * that 6/13 against a 1/2 bar, so the line was read as an invented claim and
 * the draft was lost. With the forms collapsed it scores 8/13 and releases.
 */
export function stemWord(word: string): string {
  const w = word.toLowerCase();
  const trimmed = (() => {
    if (w.length > 4 && (w.endsWith("ies") || w.endsWith("ied"))) return `${w.slice(0, -3)}y`;
    if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
    if (w.length > 5 && w.endsWith("ed")) return w.slice(0, -2);
    // Only a sibilant takes the whole "es": "researches" loses it, "writes"
    // keeps the e. "business" and "status" are not plurals at all.
    if (w.length > 5 && w.endsWith("es")) return /(?:s|x|z|ch|sh)es$/.test(w) ? w.slice(0, -2) : w.slice(0, -1);
    if (w.length > 4 && w.endsWith("s") && !/(?:ss|us)$/.test(w)) return w.slice(0, -1);
    return w;
  })();
  // Dropping the silent e last collapses the verbs that lose it when they
  // conjugate: write / writes / writing all reach "writ".
  return trimmed.length > 4 && trimmed.endsWith("e") ? trimmed.slice(0, -1) : trimmed;
}

/** The stems a corpus supplies, for matching a word written in another form. */
function corpusStems(corpus: string): Set<string> {
  return new Set((corpus.toLowerCase().match(/[a-z0-9][a-z0-9'&-]*/g) ?? [])
    .map((w) => stemWord(w.replace(/'s$/, ""))));
}

/**
 * Does the corpus supply this word? The literal substring still counts, so
 * nothing that passed before stops passing; the stem is the addition.
 */
function suppliedBy(corpus: string, stems: Set<string>, word: string): boolean {
  return corpus.includes(word) || stems.has(stemWord(word));
}

const RESULT_CLAIM = /\b(?:helped|increased|grew|saved|boosted|doubled|tripled|reduced|cut|generated|percent|clients like|customers like|case study)\b|%/i;

/**
 * The prospect's own first person, pasted so the sender appears to have lived it.
 * "I was invited to speak" on their site is their sentence. It can be quoted.
 * It cannot be the sender's biography.
 */
const VOICE_THEFT = /\b(?:i|we)\b[^.?\n]{0,80}\b(?:was invited|were invited|spoke|am speaking|are speaking|will speak)\b/i;
const PROPOSAL = /\b(?:could|might|one idea|an idea|imagine|what if|would it|curious|happy to|can help|we can|i can|worth)\b/i;

/** "Don't respond if ..." — the qualifying-question email's opening line. */
const QUALIFIER_OPEN = /^(?:please\s+)?(?:don't|do not|no need to)\s+(?:respond|reply|write back|answer)\s+if\b/i;
const QUALIFIER_LEAD = /^(?:but\s+)?(?:(?:please\s+)?(?:don't|do not|no need to)\s+(?:respond|reply|write back|answer)\s+if|if)\b\s*/i;

/** Does this line build on one finding's topic, without quoting it? */
function researchInformed(line: string, spans: string[]): boolean {
  // A real question opens with a question word; a claim with "?" appended
  // ("Shippers hire X for Y?") is still a claim.
  const asks = /\?\s*$/.test(line) && /^(?:but\s+|so\s+)?(?:how|what|which|who|when|where|why|is|are|do|does|did|would|could|can|will|have|has|should)\b/i.test(line);
  if (!asks && !PROPOSAL.test(line)) return false;
  const mine = contentWords(line);
  if (mine.length < 2) return false;
  return spans.some((span) => {
    const text = span.toLowerCase();
    const stems = corpusStems(text);
    const hits = mine.filter((w) => suppliedBy(text, stems, w)).length;
    return hits >= 2 && hits / mine.length >= 0.5;
  });
}

export type LineGrounding = "offer" | "idea" | null;

/**
 * A line that is not the researched observation. It may describe the
 * sender's offer (only words from the sender's own description) or suggest
 * an idea (could / might / one idea) that connects that offer to the
 * researched topic. It may not state anything as known about the prospect:
 * no new number, no name, no result, no "saw/noticed". The researched fact
 * itself is only ever quoted or shifted to "you" by the closed rule.
 */
export function lineGrounding(line: string, facts: string[], senderCorpus = "", company = ""): LineGrounding {
  const factText = facts.join(" \n ").toLowerCase();
  const senderText = senderCorpus.toLowerCase();
  const known = `${factText} ${senderText} ${company.toLowerCase()}`;
  // Numbers only from the sender's own description; a researched number is
  // used only inside the quoted fact, where its relation is intact.
  for (const digits of line.match(/\d[\d,.]*/g) ?? []) {
    if (!senderText.includes(digits.toLowerCase())) return null;
  }
  /*
   * A capitalised word has to come from somewhere.
   *
   * It was checked against the sender's description and the company name only,
   * so a word the approved research fact itself supplies was treated as an
   * invented name: a fact about a SaaS buying platform refused every idea and
   * every question that said "SaaS", although the prompt tells the writer it
   * may use words from the chosen fact. The facts are a source here now.
   *
   * The first word of a sentence is deliberately still exempt. Capitalisation
   * is what marks a name here, and the first word is capitalised whatever it
   * is, so the signal does not exist at that position: checking it refused
   * "How are you finding SaaS decision makers worth reaching out to?" because
   * no source supplies the word "How". That leaves a known hole -- an invented
   * name as the first word of a sentence passes, and unsupportedClaims does
   * not catch it either -- which wants a different mechanism than this one,
   * not a stricter version of it.
   */
  const capitalSources = `${factText} ${senderText} ${company.toLowerCase()}`;
  const capitalStems = corpusStems(capitalSources);
  const words = line.split(/\s+/);
  for (let i = 1; i < words.length; i++) {
    const w = words[i].replace(/[^\p{L}0-9.&-]/gu, "").replace(/'s$/, "");
    if (!w || w === "I" || !/^\p{Lu}/u.test(w)) continue;
    if (/[.!?:]$/.test(words[i - 1])) continue;
    if (!suppliedBy(capitalSources, capitalStems, w.toLowerCase())) return null;
  }
  /*
   * "cut" / "saved" / "generated" are result words when they are stated as
   * done. A hedged idea ("could cut the time spent researching") is the
   * sentence the prompt asks for, and the word-share test below is what
   * keeps it inside the sender's description. Applying the result list
   * first refused that sentence whenever the description said "research"
   * and not "cut", which is how a grounded idea became "the research
   * doesn't support this".
   */
  if (!PROPOSAL.test(line)) {
    const result = line.match(RESULT_CLAIM);
    if (result && !senderText.includes(result[0].toLowerCase())) return null;
  }
  if (/\b(?:saw|noticed|congrats|congratulations|read that|heard|i see|looks like you|you(?:'re| are) (?:struggling|losing|missing))\b/i.test(line)) return null;
  /*
   * A qualifying condition ("Don't respond if your cost per lead is below
   * $100." / "But if it's above, let me know...") states nothing as known
   * about the prospect: it asks them to self-select. Its "don't" is an
   * instruction, not a negated claim. Its topic must still come from the
   * sender's description or the research, and numbers were checked above.
   */
  const qualifier = line.match(QUALIFIER_LEAD);
  if (qualifier) {
    const rest = contentWords(line.slice(qualifier[0].length).replace(/\b(?:let me know|i can show you how|show you how|we're doing it|we are doing it)\b/gi, " "));
    if (!rest.length) return "idea";
    const stems = corpusStems(known);
    if (rest.filter((w) => suppliedBy(known, stems, w)).length / rest.length >= 0.4) return "idea";
    return null;
  }
  if (/\b(?:not|never|no longer|don't|doesn't|didn't|isn't|aren't)\b/i.test(line)) return null;
  const mine = contentWords(line);
  const share = (corpus: string) => {
    const stems = corpusStems(corpus);
    return mine.filter((w) => suppliedBy(corpus, stems, w)).length;
  };
  if (senderText && /\b(?:we|our|i)\b/i.test(line) && !PROPOSAL.test(line)) {
    if (mine.length && share(senderText) / mine.length >= 0.5) return "offer";
    return null;
  }
  if (PROPOSAL.test(line)) {
    if (!mine.length || share(known) / mine.length >= 0.5) return "idea";
  }
  // A question asks; it states nothing as known. Its topic must still come
  // from the research or the sender's description.
  if (/\?\s*$/.test(line) && mine.length && share(known) / mine.length >= 0.5) return "idea";
  // A role-based question states nothing as known ("Is hiring keeping up?").
  // Numbers, names and results were already refused above.
  if (/\?\s*$/.test(line) && !/\b(?:you(?:'re| are)|your team (?:is|has|feels))\b/i.test(line)) return "idea";
  // A segment-level pattern framed as typical, never as known about them.
  if (/\b(?:usually|often|typically|tend to|most)\b/i.test(line)
    && /\b(?:teams|companies|agencies|founders|firms|startups|leaders|shops)\b/i.test(line)
    && !/\b(?:you|your)\b/i.test(line)) return "idea";
  return null;
}

export function subjectGrounded(subject: string, facts: string[], senderCorpus: string, company: string): boolean {
  const known = `${facts.join(" ")} ${senderCorpus} ${company}`.toLowerCase();
  if (/\d/.test(subject) && !(subject.match(/\d[\d,.]*/g) ?? []).every((d) => known.includes(d))) return false;
  const stems = corpusStems(known);
  const words = contentWords(subject);
  if (words.every((w) => suppliedBy(known, stems, w))) return true;
  // A yes/no qualifying question asserts nothing; most of its topic words
  // must still come from the sender's offer or the research.
  if (/\?\s*$/.test(subject) && words.length) {
    return words.filter((w) => suppliedBy(known, stems, w)).length / words.length >= 0.6;
  }
  return false;
}

const EVENT_PHRASE = /\b(?:ipos?|opening bell|invited to speak|funding round|series\s+[a-e]|panel|conference|keynote|acquisition|nasdaq)\b/gi;

/**
 * A specific claim: a quote, a number, an event (IPO, panel, conference),
 * or a name. Ordinary words are not claims.
 */
export function specificTokens(line: string): string[] {
  const tokens: string[] = [];
  for (const match of line.matchAll(/["“]([^"”]{6,})["”]/g)) {
    tokens.push(match[1].replace(/\s+/g, " ").trim().toLowerCase());
  }
  for (const match of line.matchAll(EVENT_PHRASE)) tokens.push(match[0].toLowerCase());
  for (const match of line.matchAll(/\b\d[\d,]*(?:\.\d+)?\b/g)) tokens.push(match[0].replace(/,/g, ""));
  const words = line.split(/\s+/);
  words.forEach((word, index) => {
    const pieces = word.replace(/['’]s\b/gi, "").split(/[^A-Za-z0-9]+/).filter(Boolean);
    const sentenceStart = index === 0 || /[.!?:"”]$/.test(words[index - 1] ?? "");
    for (const piece of pieces) {
      if (/^[A-Z]{2,}$/.test(piece)) tokens.push(piece.toLowerCase());
      else if (!sentenceStart && /^\p{Lu}\p{L}{2,}$/u.test(piece)) tokens.push(piece.toLowerCase());
    }
  });
  return [...new Set(tokens)];
}

function containsToken(haystack: string, token: string): boolean {
  if (token.includes(" ")) return haystack.toLowerCase().includes(token);
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, "i").test(haystack);
}

/**
 * Every specific token has to sit in one stored sentence that has a source URL.
 * A name that is the company or the sender is not a researched event.
 */
export function specificsGrounded(
  line: string,
  facts: { span: string; sourceUrl?: string | null }[],
  allowed: string[] = [],
): boolean {
  const tokens = specificTokens(line).filter((token) => !allowed.some((name) => name && containsToken(name, token)));
  if (!tokens.length) return true;
  return facts.some((fact) => Boolean(fact.sourceUrl) && tokens.every((token) => containsToken(fact.span, token)));
}

export function bodyViolations(
  body: string,
  decision: EvidenceDecision,
  senderName = "",
  subject = "",
  company = "",
  shape: DraftShape = "first_touch",
  senderCorpus = "",
): string[] {
  const facts = decision.facts.filter((fact) => fact.role !== "sender_proof");
  if (!facts.length) return ["No approved research is stored for this company."];
  const spans = facts.map((fact) => fact.span);
  const violations: string[] = [];
  if (subject.trim() && !subjectAllowed(subject, spans) && !subjectGrounded(subject, spans, senderCorpus, company)) {
    violations.push(subject.trim());
  }
  const lines = body.split("\n").map((part) => part.trim()).filter(Boolean);
  let observations = 0;
  let words = 0;
  for (const line of lines) {
    if (/^Hi [^,\n]{1,60},$/i.test(line)) continue;
    // The sign-off may be the sender's full name or just their first name.
    if (senderName && (sameLine(line, senderName) || sameLine(line, senderName.trim().split(/\s+/)[0]))) continue;
    words += line.split(/\s+/).length;
    if (EXACT_CTA.has(line.toLowerCase().replace(/\s+/g, " "))) continue;
    if (/https?:\/\//i.test(line)) {
      violations.push(line);
      continue;
    }
    // An IPO, a panel, a conference, a number, or a name has to be one stored
    // sentence with a URL. Sharing ordinary words with the page is not enough.
    if (!specificsGrounded(line, facts, [company, senderName])) {
      violations.push(line);
      continue;
    }
    const bare = unattributed(line, company);
    const exact = facts.some((fact) => {
      if (norm(line) === norm(fact.span)) return true;
      if (bare !== line && norm(bare) === norm(fact.span)) return true;
      const claim = bindClaim(fact.span);
      return !!claim && fact.role === "prospect_page" && matchesClaim(line, claim, company);
    });
    if (exact) {
      // Quoted and attributed, the same sentence is the observation.
      // Left as the sender's own "I", it is the prospect's life.
      if (VOICE_THEFT.test(line) && bare === line) {
        violations.push(line);
        continue;
      }
      observations += 1;
      continue;
    }
    // Not the observation: each sentence must be a grounded offer or idea.
    const parts = line.split(/(?<=[.!?])\s+/).filter(Boolean);
    const lineOk = parts.every((part) =>
      lineGrounding(part, spans, senderCorpus, company) !== null
      // A short question carries no claim ("Worth a quick chat?").
      || (isAsk(part) && !/\d/.test(part) && contentWords(part).length <= 3 && !/\b(?:saw|noticed|struggl|losing|missing)\w*/i.test(part)));
    if (!lineOk) violations.push(line);
  }
  // "...let me know and I can show you how" is the ask of a qualifying
  // email; it counts only when no line is already a question.
  const questionAsks = lines.filter(isAsk);
  const asks = questionAsks.length ? questionAsks : lines.filter((line) => /\blet me know\b/i.test(line));
  if (words > 130) violations.push("The draft is longer than 130 words.");
  // A qualifying-question email uses research as reference for
  // personalization, not body text: it may quote nothing when every line
  // above was a grounded qualifier, offer or idea. Approved research must
  // still exist (checked at the top). Other first touches keep one quote.
  // Research is reference for personalization, not body text. A first touch
  // may quote one finding, or quote none when the research visibly shaped it:
  // a qualifying-question email, or an idea/question line built on a
  // finding's topic (most of its words, at least two, from one finding).
  // Every line already passed grounding above, so nothing is stated as known.
  const qualifying = lines.some((line) => QUALIFIER_OPEN.test(line));
  const informed = qualifying || lines.some((line) => researchInformed(line, spans));
  if (shape === "first_touch" && (observations > 1 || (observations === 0 && !informed))) {
    violations.push(observations > 1
      ? "The draft needs at most one sourced observation."
      : "The draft needs to be personalized from the approved research.");
  }
  if (shape === "first_touch" && asks.length !== 1) violations.push("The draft needs exactly one ask.");
  if (shape === "continuation" && asks.length > 1) violations.push("The draft needs exactly one ask.");
  return [...new Set(violations)];
}

/** Replace a free-form draft with the closed render when at least one fact is approved. */
export function repairToApprovedFacts(input: {
  body: string;
  decision: EvidenceDecision;
  firstName: string;
  senderName: string;
}): { ok: true; body: string; subject: string } | { ok: false; body: string; message: string } {
  if (input.decision.status !== "ready" || !input.decision.facts.length) {
    return {
      ok: false,
      body: input.body,
      message: input.decision.reason || "Nothing in the stored research approves a fact in this draft. The draft was not changed.",
    };
  }
  const rendered = closedRender({
    facts: input.decision.facts,
    firstName: input.firstName,
    senderName: input.senderName,
  });
  if (!rendered) {
    return {
      ok: false,
      body: input.body,
      message: "The retrieved sentences are not usable as a first touch. The draft was not changed.",
    };
  }
  return { ok: true, body: rendered.body, subject: rendered.subject };
}

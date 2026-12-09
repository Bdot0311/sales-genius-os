import { useCallback, useEffect, useRef, useState } from "react";

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

/**
 * One pass, so the replacement is not scanned again. `&amp;lt;` is the entity
 * `&amp;` plus the text `lt;`, which must stay `&lt;` rather than become `<`.
 * Invalid numeric references are left in place: `fromCodePoint` throws on
 * anything outside 0..0x10FFFF, and lone surrogates are not characters.
 */
function decodeHtmlEntity(body: string): string | null {
  if (body.startsWith("#")) {
    const hex = body[1] === "x" || body[1] === "X";
    const digits = body.slice(hex ? 2 : 1);
    if (!digits) return null;
    if (hex ? !/^[0-9a-fA-F]+$/.test(digits) : !/^\d+$/.test(digits)) return null;
    const code = Number.parseInt(digits, hex ? 16 : 10);
    if (!Number.isSafeInteger(code) || code < 0 || code > 0x10ffff) return null;
    if (code >= 0xd800 && code <= 0xdfff) return null;
    return String.fromCodePoint(code);
  }
  const named = NAMED_ENTITIES[body.toLowerCase()];
  return named === undefined ? null : named;
}

export function stripHtmlToText(html: string): string {
  // Gmail and most signature builders lay lines out with div, table rows and
  // cells, not just <br> and <p>. Dropping those tags without a break ran the
  // name, title, email and site together ("Brandon YakubovFounder and CEO").
  return html
    .replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|table|ul|ol)>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#(?:x[0-9a-fA-F]+|\d+)|[a-zA-Z]+);/gi, (entity, body: string) => decodeHtmlEntity(body) ?? entity)
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type FirstTouchDecision = {
  leadId: string;
  isFirstTouch: boolean;
  /** The user flipped the switch for this lead. A lookup that arrives later must not undo it. */
  manual: boolean;
};

export type ReplyLookup = "replied" | "cold" | "unavailable";

/** First touch until a reply is confirmed. A missing lead is the same default. */
export function beginLeadFirstTouch(leadId: string): FirstTouchDecision {
  return { leadId, isFirstTouch: true, manual: false };
}

/** Any error, throw, or unexpected payload is unavailable, which stays first-touch. */
export function classifyReplyLookup(result: unknown): ReplyLookup {
  if (!result || typeof result !== "object") return "unavailable";
  const record = result as { data?: unknown; error?: unknown };
  if (record.error) return "unavailable";
  if (!Array.isArray(record.data)) return "unavailable";
  return record.data.length > 0 ? "replied" : "cold";
}

/**
 * Apply a sent_emails lookup for `lookupLeadId`. A result for a lead that is
 * no longer selected, or one that arrives after a manual toggle, is ignored.
 * Only a confirmed reply leaves first-touch mode.
 */
export function applyReplyLookup(decision: FirstTouchDecision, lookupLeadId: string, status: ReplyLookup): FirstTouchDecision {
  if (decision.leadId !== lookupLeadId || decision.manual) return decision;
  if (status === "replied") return { ...decision, isFirstTouch: false };
  return { ...decision, isFirstTouch: true };
}

export function applyManualFirstTouch(decision: FirstTouchDecision, leadId: string, isFirstTouch: boolean): FirstTouchDecision {
  const base = decision.leadId === leadId ? decision : beginLeadFirstTouch(leadId);
  return { ...base, isFirstTouch, manual: true };
}

/**
 * Composer mode for the lead on screen.
 *
 * Switching leads drops the previous choice immediately (a replied lead is
 * warm; everyone else, including a lookup that fails, is a first touch).
 * The query is per lead, and its answer is thrown away when the lead changed
 * or the user already moved the switch.
 */
export function useLeadFirstTouch(
  leadId: string,
  lookup: (leadId: string) => PromiseLike<unknown>,
): [boolean, (isFirstTouch: boolean) => void] {
  const [decision, setDecision] = useState(() => beginLeadFirstTouch(leadId));
  if (decision.leadId !== leadId) {
    setDecision(beginLeadFirstTouch(leadId));
  }

  const lookupRef = useRef(lookup);
  lookupRef.current = lookup;

  useEffect(() => {
    if (!leadId) return;
    let cancelled = false;
    void Promise.resolve()
      .then(() => lookupRef.current(leadId))
      .then(
        (result) => {
          if (cancelled) return;
          setDecision((current) => applyReplyLookup(current, leadId, classifyReplyLookup(result)));
        },
        () => {
          if (cancelled) return;
          setDecision((current) => applyReplyLookup(current, leadId, "unavailable"));
        },
      );
    return () => {
      cancelled = true;
    };
  }, [leadId]);

  const setManually = useCallback((isFirstTouch: boolean) => {
    setDecision((current) => applyManualFirstTouch(current, leadId, isFirstTouch));
  }, [leadId]);

  const isFirstTouch = decision.leadId === leadId ? decision.isFirstTouch : true;
  return [isFirstTouch, setManually];
}

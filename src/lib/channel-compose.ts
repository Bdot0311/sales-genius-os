/**
 * Outreach Studio's LinkedIn and WhatsApp compose: which message kind each
 * choice writes, the length it must fit, and which drafts can be sent.
 */
import type { ManualSendKind } from "@/lib/channels";

export type ComposeChannel = "linkedin" | "whatsapp";
export type LinkedInComposeKind = "linkedin_connect" | "linkedin_dm";
export type ComposeGoal = "introduction" | "follow_up" | "meeting" | "after_accept";

export const COMPOSE_GOAL_LABEL: Record<ComposeGoal, string> = {
  introduction: "First message",
  follow_up: "Follow-up",
  meeting: "Ask for a meeting",
  after_accept: "After they accept",
};

export function composeKind(channel: ComposeChannel, linkedInKind: LinkedInComposeKind): ManualSendKind {
  return channel === "whatsapp" ? "whatsapp_message" : linkedInKind;
}

export function composeLimit(kind: ManualSendKind): number {
  return kind === "linkedin_connect" ? 300 : 4000;
}

export interface ComposeDraft {
  text: string;
  state: "writing" | "ready" | "held" | "failed" | "sending" | "queued";
  note?: string;
  actionId?: string;
  /** Same key for retries of one send, so a double click queues it once. */
  key?: string;
}

/** A draft that can be queued: written, within its limit, not already queued. */
export function canSendDraft(draft: ComposeDraft | undefined, kind: ManualSendKind): boolean {
  if (!draft) return false;
  if (draft.state === "writing" || draft.state === "sending" || draft.state === "queued") return false;
  const text = draft.text.trim();
  if (kind !== "linkedin_connect" && !text) return false;
  return text.length <= composeLimit(kind);
}

/** Runs fn over items, at most `limit` at a time, in order of start. */
export async function inBatches<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await fn(item);
    }
  });
  await Promise.all(workers);
}

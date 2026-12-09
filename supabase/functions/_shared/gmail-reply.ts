/**
 * Headers that put a Gmail send into an existing thread.
 *
 * `messages.send` with `threadId` is not enough. Gmail also requires
 * In-Reply-To and References (RFC 5322) and a Subject that matches the
 * thread. Recipient clients thread on those headers even when Gmail does.
 */

export interface ReplyParent {
  messageId: string;
  references: string;
  subject: string;
}

export interface ReplyThreading {
  subject: string;
  headers: string[];
}

const METADATA_HEADERS = ["Message-ID", "References", "Subject"] as const;

export function gmailThreadMetadataUrl(threadId: string): string {
  const query = [
    "format=metadata",
    ...METADATA_HEADERS.map((name) => `metadataHeaders=${encodeURIComponent(name)}`),
  ].join("&");
  return `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?${query}`;
}

/**
 * The last message in a `threads.get?format=metadata` body.
 * Gmail returns messages oldest-first, so the last one is the message a
 * reply answers. No Message-ID means the caller sends without reply headers.
 */
export function parseThreadReplyParent(payload: unknown): ReplyParent | null {
  if (!payload || typeof payload !== "object") return null;
  const messages = (payload as { messages?: unknown }).messages;
  if (!Array.isArray(messages) || messages.length === 0) return null;
  const last = messages[messages.length - 1];
  if (!last || typeof last !== "object") return null;
  const headers = (last as { payload?: { headers?: unknown } }).payload?.headers;
  if (!Array.isArray(headers)) return null;

  const find = (name: string): string => {
    for (const header of headers) {
      if (!header || typeof header !== "object") continue;
      const headerName = String((header as { name?: unknown }).name ?? "");
      if (headerName.toLowerCase() !== name.toLowerCase()) continue;
      return oneLine(String((header as { value?: unknown }).value ?? ""));
    }
    return "";
  };

  const messageId = messageIdToken(find("Message-ID"));
  if (!messageId) return null;
  return {
    messageId,
    references: find("References"),
    subject: find("Subject"),
  };
}

/**
 * Subject, In-Reply-To, and References for one reply.
 * A missing parent leaves the caller's subject and adds no headers, which
 * is the send that already existed.
 */
export function threadingFromParent(givenSubject: string, parent: ReplyParent | null): ReplyThreading {
  const given = oneLine(givenSubject);
  if (!parent) return { subject: given, headers: [] };
  const references = referenceList(parent.references, parent.messageId);
  return {
    subject: replySubject(given, parent.subject),
    headers: [
      `In-Reply-To: ${parent.messageId}`,
      `References: ${references}`,
    ],
  };
}

/**
 * Keep the caller's subject when it is the thread subject, ignoring a
 * leading Re:/Fw:/Fwd: prefix. Otherwise send the thread subject, prefixed
 * once with "Re: ".
 */
export function replySubject(givenSubject: string, threadSubject: string): string {
  const given = oneLine(givenSubject);
  const thread = oneLine(threadSubject);
  if (!thread) return given;
  const givenBare = bareSubject(given);
  const threadBare = bareSubject(thread);
  if (givenBare && threadBare && givenBare.toLowerCase() === threadBare.toLowerCase()) return given;
  return threadBare ? `Re: ${threadBare}` : given;
}

function referenceList(references: string, messageId: string): string {
  const ids: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string) => {
    const id = messageIdToken(raw);
    if (!id) return;
    const key = id.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    ids.push(id);
  };
  for (const part of references.split(/\s+/)) push(part);
  push(messageId);
  return ids.join(" ");
}

function messageIdToken(value: string): string {
  const clean = oneLine(value);
  if (!clean) return "";
  const token = clean.split(/\s+/).find((part) => part.includes("@") || part.startsWith("<")) ?? "";
  const bare = token.replace(/^<|>$/g, "").trim();
  if (!bare || /[\s<>]/.test(bare)) return "";
  return `<${bare}>`;
}

function bareSubject(subject: string): string {
  return subject.replace(/^(?:(?:re|fw|fwd)\s*:\s*)+/i, "").trim();
}

function oneLine(value: string): string {
  return String(value ?? "").replace(/[\r\n]+/g, " ").replace(/[ \t]+/g, " ").trim();
}

/**
 * A thread metadata read that never returns must not hold the send.
 * Ten to fifteen seconds is long enough for Gmail and short enough that a
 * stuck socket falls through to a new email, which is what this path did
 * before threading existed.
 */
export const GMAIL_THREAD_LOOKUP_TIMEOUT_MS = 12_000;

/**
 * Last message's Message-ID, References, and Subject.
 * A non-2xx response is an unreadable thread and returns null.
 * A timeout or a network error throws, so the caller can send a new email.
 */
export async function fetchThreadReplyParent(
  threadId: string,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = GMAIL_THREAD_LOOKUP_TIMEOUT_MS,
): Promise<ReplyParent | null> {
  const res = await fetchImpl(gmailThreadMetadataUrl(threadId), {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    await res.text().catch(() => "");
    return null;
  }
  return parseThreadReplyParent(await res.json());
}

/**
 * Parent headers for an in-thread send, or null so the caller sends a new email.
 * Timeout, network failure, and an unreadable thread all take the null path.
 */
export async function threadParentForSend(
  threadId: string,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = GMAIL_THREAD_LOOKUP_TIMEOUT_MS,
): Promise<ReplyParent | null> {
  try {
    return await fetchThreadReplyParent(threadId, accessToken, fetchImpl, timeoutMs);
  } catch {
    return null;
  }
}

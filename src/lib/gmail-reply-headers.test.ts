import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  GMAIL_THREAD_LOOKUP_TIMEOUT_MS,
  fetchThreadReplyParent,
  gmailThreadMetadataUrl,
  parseThreadReplyParent,
  replySubject,
  threadParentForSend,
  threadingFromParent,
} from "../../supabase/functions/_shared/gmail-reply";

const PARENT = "<parent@mail.gmail.com>";
const ROOT = "<root@mail.gmail.com>";

function thread(messages: { id: string; references?: string; subject?: string }[]) {
  return {
    id: "thread-1",
    messages: messages.map((message) => ({
      id: message.id,
      payload: {
        headers: [
          { name: "Message-ID", value: message.id },
          { name: "References", value: message.references ?? "" },
          { name: "Subject", value: message.subject ?? "" },
        ],
      },
    })),
  };
}

describe("reply headers that make a Gmail thread stick", () => {
  it("reads Message-ID, References, and Subject from the last message", () => {
    const url = gmailThreadMetadataUrl("thread/1");
    expect(url).toContain("/threads/thread%2F1?");
    expect(url).toContain("format=metadata");
    expect(url).toContain("metadataHeaders=Message-ID");
    expect(url).toContain("metadataHeaders=References");
    expect(url).toContain("metadataHeaders=Subject");

    const parent = parseThreadReplyParent(thread([
      { id: "<older@mail.gmail.com>", subject: "first" },
      { id: PARENT, references: ROOT, subject: "outbound stack at acme" },
    ]));
    expect(parent).toEqual({
      messageId: PARENT,
      references: ROOT,
      subject: "outbound stack at acme",
    });
  });

  it("sets In-Reply-To and References and prefixes a subject that does not match", () => {
    const parent = parseThreadReplyParent(thread([
      { id: PARENT, references: `${ROOT} <mid@mail.gmail.com>`, subject: "outbound stack at acme" },
    ]));
    expect(threadingFromParent("quick question", parent)).toEqual({
      subject: "Re: outbound stack at acme",
      headers: [
        `In-Reply-To: ${PARENT}`,
        `References: ${ROOT} <mid@mail.gmail.com> ${PARENT}`,
      ],
    });
  });

  it("keeps a subject that already matches and does not prefix Re: twice", () => {
    expect(replySubject("Re: outbound stack at acme", "outbound stack at acme"))
      .toBe("Re: outbound stack at acme");
    expect(replySubject("RE: Outbound Stack at Acme", "outbound stack at acme"))
      .toBe("RE: Outbound Stack at Acme");
    expect(replySubject("a different angle", "Re: Re: outbound stack at acme"))
      .toBe("Re: outbound stack at acme");
    expect(replySubject("a different angle", "Fwd: outbound stack at acme"))
      .toBe("Re: outbound stack at acme");
    expect(replySubject("Reply to the last note", "something else"))
      .toBe("Re: something else");
  });

  it("does not repeat a Message-ID that is already in References", () => {
    const parent = parseThreadReplyParent(thread([
      { id: PARENT, references: `${ROOT} ${PARENT}`, subject: "Hello" },
    ]));
    expect(threadingFromParent("Hello", parent).headers).toEqual([
      `In-Reply-To: ${PARENT}`,
      `References: ${ROOT} ${PARENT}`,
    ]);
  });

  it("sends as today when the lookup produces no parent", () => {
    expect(parseThreadReplyParent({ messages: [] })).toBeNull();
    expect(parseThreadReplyParent(thread([{ id: "", subject: "Hello" }]))).toBeNull();
    expect(threadingFromParent("quick question", null)).toEqual({
      subject: "quick question",
      headers: [],
    });
  });

  it("keeps a folded header on one line", () => {
    const parent = parseThreadReplyParent({
      messages: [{
        payload: {
          headers: [
            { name: "Message-Id", value: "<parent@mail.gmail.com>\r\n" },
            { name: "Subject", value: "Hello\r\nBcc: injected@example.com" },
          ],
        },
      }],
    });
    const threading = threadingFromParent("other", parent);
    expect(threading.subject).toBe("Re: Hello Bcc: injected@example.com");
    expect(threading.headers.every((line) => !/[\r\n]/.test(line))).toBe(true);
    expect(threading.headers[0]).toBe("In-Reply-To: <parent@mail.gmail.com>");
  });
});

describe("a thread lookup that does not return falls back to a new email", () => {
  const scheduled = readFileSync("supabase/functions/process-scheduled-emails/index.ts", "utf8");

  function hangingFetch(): typeof fetch {
    return ((_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) {
          reject(new Error("thread lookup was started with no timeout"));
          return;
        }
        const abort = () => reject(signal.reason ?? new Error("aborted"));
        if (signal.aborted) abort();
        else signal.addEventListener("abort", abort, { once: true });
      })) as typeof fetch;
  }

  it("bounds the metadata read to 10–15 seconds", () => {
    expect(GMAIL_THREAD_LOOKUP_TIMEOUT_MS).toBeGreaterThanOrEqual(10_000);
    expect(GMAIL_THREAD_LOOKUP_TIMEOUT_MS).toBeLessThanOrEqual(15_000);
    const lookup = readFileSync("supabase/functions/_shared/gmail-reply.ts", "utf8");
    expect(lookup).toContain("signal: AbortSignal.timeout(timeoutMs)");
    expect(lookup).toContain("timeoutMs = GMAIL_THREAD_LOOKUP_TIMEOUT_MS");
  });

  it("returns no parent when the lookup times out, so the send stays a new email", async () => {
    const outcome = await Promise.race([
      threadParentForSend("thread-1", "token", hangingFetch(), 30).then((parent) => ({ parent, hung: false as const })),
      new Promise<{ parent: null; hung: true }>((resolve) => setTimeout(() => resolve({ parent: null, hung: true }), 500)),
    ]);
    expect(outcome.hung).toBe(false);
    expect(outcome.parent).toBeNull();
    expect(threadingFromParent("quick question", outcome.parent)).toEqual({
      subject: "quick question",
      headers: [],
    });
  });

  it("returns no parent when the thread cannot be read", async () => {
    const fetchImpl = (async () => new Response("missing", { status: 404 })) as typeof fetch;
    expect(await threadParentForSend("thread-1", "token", fetchImpl, 1_000)).toBeNull();
    await expect(fetchThreadReplyParent("thread-1", "token", hangingFetch(), 30)).rejects.toBeTruthy();
  });

  it("still reads the parent when Gmail answers", async () => {
    const body = thread([{ id: PARENT, references: ROOT, subject: "outbound stack at acme" }]);
    const fetchImpl = (async () => new Response(JSON.stringify(body), { status: 200 })) as typeof fetch;
    const parent = await threadParentForSend("thread-1", "token", fetchImpl, 1_000);
    expect(parent?.messageId).toBe(PARENT);
    expect(threadingFromParent("quick question", parent).headers[0]).toBe(`In-Reply-To: ${PARENT}`);
  });

  it("the scheduled sender treats a missing parent as a new email", () => {
    const block = scheduled.slice(scheduled.indexOf("const replyToThread"), scheduled.indexOf("const emailContent"));
    expect(block).toContain("threadParentForSend(replyToThread, accessToken)");
    const matched = block.slice(block.indexOf("if (parent)"));
    const missed = matched.slice(matched.indexOf("} else {"));
    expect(matched).toContain("sendThreadId = replyToThread");
    expect(missed).toContain("sending as a new email");
    expect(missed).not.toContain("sendThreadId");
    expect(missed).not.toContain("replyHeaderLines = threading.headers");
  });
});

describe("send-email applies those headers only for a thread", () => {
  const SEND = readFileSync("supabase/functions/send-email/index.ts", "utf8");

  it("builds them into the MIME and treats a lookup failure as the old send", () => {
    const mime = SEND.slice(SEND.indexOf("let mimeSubject"), SEND.indexOf("const encodedEmail"));
    expect(mime).toContain("threadingFromParent(mimeSubject, parent)");
    expect(mime).toContain("lookupGmailReplyParent(accessToken, threadId)");
    expect(mime).toContain("...replyHeaderLines");
    expect(mime).toContain("mimeEncodeSubject(mimeSubject)");
    expect(mime).toContain("reply header lookup failed");
    expect(SEND).toContain("gmailThreadMetadataUrl(threadId)");
  });
});
